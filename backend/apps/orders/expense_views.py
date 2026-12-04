from datetime import date, datetime, time, timedelta
from typing import Any

from django.db.models import Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.core.context import get_current_tenant
from apps.orders.models import (
    DailyExpense,
    DailyExpenseCategory,
    Order,
    OrderPaymentStatus,
    PaymentMethod,
)
from apps.rbac.constants import Permission
from apps.rbac.permissions import HasTenantPermission
from apps.tenants.models import Branch


def _resolve_branch(request: Request, tenant: Any) -> Branch | None:
    branch_id = (
        request.query_params.get("branch_id")
        or request.data.get("branch_id")
        or request.headers.get("X-Branch-ID")
    )
    if branch_id:
        branch = Branch.objects.filter(tenant=tenant, id=branch_id).first()
        if branch:
            return branch
    return Branch.objects.filter(tenant=tenant, is_active=True).first()


def _serialize_expense(exp: DailyExpense) -> dict[str, Any]:
    return {
        "id": str(exp.id),
        "branch_id": str(exp.branch_id),
        "expense_date": exp.expense_date.isoformat(),
        "category": exp.category,
        "category_label": exp.get_category_display(),
        "title": exp.title,
        "amount_paise": exp.amount_paise,
        "payment_method": exp.payment_method,
        "note": exp.note,
        "recorded_by_name": (
            (exp.recorded_by.full_name or exp.recorded_by.email)
            if exp.recorded_by
            else ""
        ),
        "created_at": exp.created_at.isoformat(),
    }


class DailyExpenseListCreateView(APIView):
    """List or record daily petty-cash & vendor expenses with daily net profit summary."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.BILLING_MANAGE)]

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_date = str(request.query_params.get("date") or "").strip()
        try:
            target_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
        except ValueError:
            target_date = timezone.localdate()

        branch = _resolve_branch(request, tenant)
        qs = DailyExpense.objects.filter(tenant=tenant, expense_date=target_date).select_related(
            "recorded_by"
        )
        if branch:
            qs = qs.filter(branch=branch)

        items = [_serialize_expense(exp) for exp in qs]
        total_paise = sum(exp.amount_paise for exp in qs)
        cash_paise = sum(exp.amount_paise for exp in qs if exp.payment_method == PaymentMethod.CASH)
        upi_paise = sum(exp.amount_paise for exp in qs if exp.payment_method == PaymentMethod.UPI)
        card_paise = sum(exp.amount_paise for exp in qs if exp.payment_method == PaymentMethod.CARD)

        tz = timezone.get_current_timezone()
        day_start = timezone.make_aware(datetime.combine(target_date, time.min), tz)
        day_end = day_start + timedelta(days=1)

        order_qs = Order.objects.filter(
            tenant=tenant,
            payment_status=OrderPaymentStatus.PAID,
            placed_at__gte=day_start,
            placed_at__lt=day_end,
        )
        if branch:
            order_qs = order_qs.filter(branch=branch)
        sales_paise = int(order_qs.aggregate(total=Sum("total_paise"))["total"] or 0)

        return Response(
            {
                "date": target_date.isoformat(),
                "results": items,
                "summary": {
                    "total_paise": total_paise,
                    "cash_paise": cash_paise,
                    "upi_paise": upi_paise,
                    "card_paise": card_paise,
                    "sales_paise": sales_paise,
                    "net_profit_paise": sales_paise - total_paise,
                },
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        branch = _resolve_branch(request, tenant)
        if not branch:
            return Response(
                {"error": {"code": "NO_BRANCH", "message": "No active branch found."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        title = str(request.data.get("title") or "").strip()[:140]
        if not title:
            return Response(
                {"error": {"code": "VALIDATION_ERROR", "message": "Expense title is required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            amount_paise = int(request.data.get("amount_paise") or 0)
        except (TypeError, ValueError):
            amount_paise = 0
        if amount_paise <= 0:
            return Response(
                {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "Expense amount must be greater than zero.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        category = str(request.data.get("category") or DailyExpenseCategory.OTHER)
        if category not in DailyExpenseCategory.values:
            category = DailyExpenseCategory.OTHER

        payment_method = str(request.data.get("payment_method") or PaymentMethod.CASH)
        if payment_method not in PaymentMethod.values:
            payment_method = PaymentMethod.CASH

        raw_date = str(request.data.get("expense_date") or "").strip()
        try:
            expense_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
        except ValueError:
            expense_date = timezone.localdate()

        note = str(request.data.get("note") or "").strip()[:240]
        actor = request.user if isinstance(request.user, User) else None

        exp = DailyExpense.objects.create(
            tenant=tenant,
            branch=branch,
            expense_date=expense_date,
            category=category,
            title=title,
            amount_paise=amount_paise,
            payment_method=payment_method,
            note=note,
            recorded_by=actor,
        )
        return Response(_serialize_expense(exp), status=status.HTTP_201_CREATED)


class DailyExpenseDetailView(APIView):
    """Delete a daily expense entry."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.BILLING_MANAGE)]

    def delete(self, request: Request, pk: str) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        exp = DailyExpense.objects.filter(tenant=tenant, id=pk).first()
        if not exp:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Expense not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        exp.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
