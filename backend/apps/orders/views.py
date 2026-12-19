import json
import uuid
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from django.db.models import Exists, OuterRef, Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import filters, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Membership
from apps.audit.services import log_audit_event
from apps.core.exceptions import BusinessRuleError
from apps.orders.models import (
    BillInvoice,
    BranchNotificationEvent,
    CashierShiftCloseout,
    CourseType,
    Customer,
    NextVisitCoupon,
    NextVisitCouponStatus,
    Order,
    OrderFeedback,
    OrderStatus,
    OrderWorkflow,
    PaymentMethod,
    ServiceRequest,
    ServiceRequestStatus,
    ServiceRequestType,
)
from apps.orders.public_views import _generate_unique_coupon_code, _resolve_next_visit_offer
from apps.orders.serializers import (
    BillInvoiceSerializer,
    CashierShiftCloseoutSerializer,
    CashMovementSerializer,
    CloseShiftInputSerializer,
    CreateCashMovementSerializer,
    CreateInvoiceRefundSerializer,
    CreateOrderSerializer,
    CustomerSerializer,
    InvoiceRefundSerializer,
    KDSTicketSerializer,
    OrderFeedbackSerializer,
    OrderSerializer,
    ServiceRequestSerializer,
    SettleBillSerializer,
)
from apps.orders.services import (
    DEFAULT_BRANCH_SOUND_SETTINGS,
    approve_qr_order,
    calculate_bill,
    call_order_token,
    close_shift,
    create_invoice_refund,
    create_order,
    get_exceptions_report,
    get_or_open_shift,
    get_orders_delay_report,
    get_outlets_report,
    get_range_report,
    get_staff_report,
    get_today_report,
    merge_table_sessions,
    move_session_items,
    preview_split_bill,
    record_branch_notification_event,
    record_cash_movement,
    reject_qr_order,
    settle_bill,
    settle_order_bill,
    transition_order_status,
)
from apps.rbac.constants import Permission
from apps.rbac.permissions import ActionPermission, HasTenantPermission
from apps.tenants.models import Branch
from apps.venues.models import BranchCapabilities, DiningTable, TableSession


class WSTicketView(APIView):
    """Issues a short-lived, single-use opaque ticket for WebSocket stream authentication."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        from apps.orders.consumers import WS_TICKET_TTL_SECONDS, issue_ws_ticket

        tenant = getattr(request, "tenant", None)
        branch_id = str(request.data.get("branch_id") or "").strip()
        if not branch_id:
            raise ValidationError({"branch_id": "branch_id is required."})

        membership = (
            Membership.objects.filter(tenant=tenant, user_id=request.user.pk, is_active=True)
            .select_related("tenant")
            .first()
        )
        if membership is None:
            return Response(
                {"detail": "Active tenant membership required."},
                status=status.HTTP_403_FORBIDDEN,
            )

        branch = Branch.objects.filter(tenant=tenant, id=branch_id, is_active=True).first()
        if branch is None:
            return Response(
                {"detail": "Branch not found in active tenant."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if (
            membership.role != "OWNER"
            and membership.branches.exists()
            and not membership.branches.filter(id=branch.id).exists()
        ):
            return Response(
                {"detail": "Not authorized for this branch."},
                status=status.HTTP_403_FORBIDDEN,
            )

        ticket = issue_ws_ticket(
            user_id=request.user.pk,
            tenant_id=branch.tenant_id,
            branch_id=branch.id,
            role=membership.role,
        )
        return Response(
            {"ticket": ticket, "expires_in": WS_TICKET_TTL_SECONDS},
            status=status.HTTP_201_CREATED,
        )


class OrderViewSet(viewsets.ModelViewSet):
    """Production ViewSet for placing, tracking, serving, and cancelling orders."""

    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated, ActionPermission]
    required_permissions = {
        "list": Permission.MENU_VIEW,
        "retrieve": Permission.MENU_VIEW,
        "create": Permission.ORDER_CREATE,
        "cancel": Permission.ORDER_CANCEL,
        "serve": Permission.ORDER_CREATE,
        "fire_mains": Permission.ORDER_CREATE,
        "approve": Permission.ORDER_CREATE,
        "reject": Permission.ORDER_CREATE,
        "transition": Permission.ORDER_CREATE,
        "call": Permission.MENU_VIEW,
    }

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return Order.objects.none()
        qs = (
            Order.objects.filter(tenant=tenant)
            .select_related("table_session__table", "branch", "placed_by__user")
            .prefetch_related("items", "events__user__user")
        )

        branch_id = self.request.query_params.get("branch_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        status_param = self.request.query_params.get("status")
        if status_param:
            qs = qs.filter(status=status_param)

        workflow = self.request.query_params.get("workflow") or self.request.query_params.get(
            "order_workflow"
        )
        if workflow:
            qs = qs.filter(order_workflow=workflow)

        session_id = self.request.query_params.get("session_id")
        if session_id:
            qs = qs.filter(table_session_id=session_id)

        branch_id = self.request.query_params.get("branch_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        date_param = self.request.query_params.get("date")
        if date_param:
            qs = qs.filter(placed_at__date=date_param)

        q = self.request.query_params.get("q")
        if q:
            qs = qs.filter(
                Q(order_number__icontains=q)
                | Q(table_session__table__label__icontains=q)
                | Q(token_number__icontains=q)
            )

        return qs

    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = CreateOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        tenant = getattr(request, "tenant", None)
        branch_id = data.get("branch_id") or request.headers.get("X-Branch-ID")
        branch = None
        if branch_id:
            branch = Branch.objects.filter(tenant=tenant, id=branch_id).first()
        if not branch:
            branch = Branch.objects.filter(tenant=tenant, is_active=True).first()
        if not branch:
            raise ValidationError({"branch": "No active branch found for tenant."})

        # Find table session if given
        table_session = None
        session_id = data.get("table_session_id")
        if session_id:
            table_session = TableSession.objects.filter(
                tenant=tenant, id=session_id, status="OPEN"
            ).first()
            if not table_session:
                raise ValidationError({"table_session_id": "Active open table session not found."})

        membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()

        idem_key = (
            request.headers.get("Idempotency-Key") or data.get("idempotency_key") or ""
        ).strip()[:128]
        if idem_key:
            existing_order = Order.objects.filter(
                tenant=tenant, branch=branch, idempotency_key=idem_key
            ).first()
            if existing_order is not None:
                return Response(OrderSerializer(existing_order).data, status=status.HTTP_200_OK)

        order = create_order(
            branch=branch,
            items_data=data["items"],
            user_membership=membership,
            table_session=table_session,
            token_number=data.get("token_number"),
            order_workflow=data.get("order_workflow", OrderWorkflow.TABLE_SERVICE),
            notes=data.get("notes", ""),
            idempotency_key=idem_key,
        )

        out_serializer = OrderSerializer(order)
        return Response(out_serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request: Request, pk: str | None = None) -> Response:
        membership = getattr(request, "membership", None)
        role = getattr(membership, "role", "")
        if role not in ["OWNER", "BRANCH_MANAGER"] and not getattr(
            request.user, "is_platform_admin", False
        ):
            raise PermissionDenied("Only an Owner or Branch Manager can cancel an order.")

        reason = str(request.data.get("reason", "")).strip()
        if not reason:
            raise ValidationError({"reason": "A cancellation reason is required."})

        order = self.get_object()
        transition_order_status(
            order, OrderStatus.CANCELLED, user_membership=membership, reason=reason
        )
        return Response({"status": "CANCELLED", "order_id": str(order.id)})

    @action(detail=True, methods=["post"], url_path="serve")
    def serve(self, request: Request, pk: str | None = None) -> Response:
        membership = getattr(request, "membership", None)
        order = self.get_object()
        transition_order_status(order, OrderStatus.SERVED, user_membership=membership)
        return Response({"status": "SERVED", "order_id": str(order.id)})

    @extend_schema(responses={200: OrderSerializer})
    @action(detail=True, methods=["post"], url_path="call")
    def call(self, request: Request, pk: str | None = None) -> Response:
        if getattr(request.user, "is_platform_admin", False):
            raise PermissionDenied("Platform admins cannot operate restaurant orders.")
        membership = getattr(request, "membership", None)
        role = getattr(membership, "role", "")
        if role not in {"OWNER", "BRANCH_MANAGER", "CASHIER", "WAITER", "KITCHEN"}:
            raise PermissionDenied("You do not have permission to call order tokens.")

        order = self.get_object()
        if (
            membership
            and role != "OWNER"
            and membership.branches.exists()
            and not membership.branches.filter(id=order.branch_id).exists()
        ):
            raise NotFound("Order not found.")

        updated = call_order_token(order, user_membership=membership)
        return Response(OrderSerializer(updated).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="fire-mains")
    def fire_mains(self, request: Request, pk: str | None = None) -> Response:
        order = self.get_object()
        updated_count = order.items.filter(course=CourseType.MAIN, is_fired=False).update(
            is_fired=True, status="COOKING"
        )
        return Response({"fired_count": updated_count, "order_id": str(order.id)})

    def _check_qr_review_access(self, request: Request, order: Order) -> Any:
        membership = getattr(request, "membership", None)
        role = getattr(membership, "role", "")
        if role not in {"OWNER", "BRANCH_MANAGER", "CASHIER", "WAITER"} and not getattr(
            request.user, "is_platform_admin", False
        ):
            raise PermissionDenied(
                "Only Owner, Branch Manager, Cashier, or Waiter can approve or reject QR orders."
            )
        if (
            membership
            and role != "OWNER"
            and membership.branches.exists()
            and not membership.branches.filter(id=order.branch_id).exists()
        ):
            raise PermissionDenied("You do not have access to this branch's orders.")
        return membership

    @action(detail=True, methods=["post"], url_path="approve")
    def approve(self, request: Request, pk: str | None = None) -> Response:
        order = self.get_object()
        membership = self._check_qr_review_access(request, order)
        updated = approve_qr_order(order, user_membership=membership, request=request)
        return Response(OrderSerializer(updated).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="reject")
    def reject(self, request: Request, pk: str | None = None) -> Response:
        order = self.get_object()
        membership = self._check_qr_review_access(request, order)
        reason = str(request.data.get("reason", "")).strip()
        updated = reject_qr_order(order, reason=reason, user_membership=membership, request=request)
        return Response(OrderSerializer(updated).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="transition")
    def transition(self, request: Request, pk: str | None = None) -> Response:
        order = self.get_object()
        membership = getattr(request, "membership", None)
        next_status = str(
            request.data.get("status") or request.data.get("next_status") or ""
        ).strip()
        reason = str(request.data.get("reason", "")).strip()
        if not next_status:
            return Response(
                {
                    "error": {
                        "code": "MISSING_STATUS",
                        "message": "Target status is required.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if order.status == OrderStatus.READY and next_status == OrderStatus.COMPLETED:
            transition_order_status(order, OrderStatus.SERVED, user_membership=membership)
        updated = transition_order_status(
            order,
            next_status,
            user_membership=membership,
            reason=reason,
        )
        return Response(OrderSerializer(updated).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="send-ready-whatsapp")
    def send_ready_whatsapp(self, request: Request, pk: str | None = None) -> Response:
        """Send Order Ready WhatsApp notification to the guest."""
        from apps.orders.whatsapp_service import send_whatsapp_order_ready
        from apps.tenants.models import BusinessSettings

        order = self.get_object()
        phone = str(
            request.data.get("phone")
            or getattr(order, "guest_phone", "")
            or getattr(order, "customer_phone", "")
            or ""
        ).strip()
        if not phone:
            raise ValidationError({"phone": "Guest mobile number is required."})

        biz = BusinessSettings.objects.filter(tenant=order.tenant).first()
        restaurant_name = (
            (getattr(biz, "display_name", "") or "").strip()
            or (getattr(biz, "legal_name", "") or "").strip()
            or order.tenant.name
        )
        guest_name = (
            (getattr(order, "guest_label", "") or "").strip()
            or (getattr(order, "customer_name", "") or "").strip()
            or "Guest"
        )
        result = send_whatsapp_order_ready(
            phone=phone,
            guest_name=guest_name,
            order_number=order.order_number,
            restaurant_name=restaurant_name,
        )
        return Response(result, status=status.HTTP_200_OK)

    @action(detail=True, methods=["get"], url_path="upi-qr")
    def upi_qr(self, request: Request, pk: str | None = None) -> Response:
        """Build server-authoritative UPI payment URI for a single counter/parcel order."""
        from apps.orders.upi_utils import build_upi_payment_uri

        order = self.get_object()
        amount_paise = int(order.total_paise or 0)
        label = (
            f"Token #{order.token_number}"
            if order.token_number
            else (order.order_number or "Counter Order")
        )
        effective_upi = (
            (order.branch.upi_id or "").strip()
            if getattr(order.branch, "upi_enabled", True)
            else ""
        )
        upi_uri = (
            build_upi_payment_uri(
                upi_id=effective_upi,
                payee_name=order.branch.name,
                amount_paise=amount_paise,
                transaction_ref=order.order_number or label,
            )
            if effective_upi
            else ""
        )
        return Response(
            {
                "order_id": str(order.id),
                "upi_enabled": bool(effective_upi),
                "upi_vpa": effective_upi,
                "upi_uri": upi_uri,
                "amount_paise": amount_paise,
                "label": label,
                "merchant_name": order.branch.name,
                "customer_phone": str(getattr(order, "guest_phone", "") or "").strip(),
                "require_upi_reference": bool(
                    getattr(order.branch, "require_upi_reference", False)
                ),
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["get"], url_path="delivery-riders")
    def delivery_riders(self, request: Request) -> Response:
        """List active staff members eligible for delivery assignment (DELIVERY role first)."""
        tenant = getattr(request, "tenant", None)
        members = (
            Membership.objects.filter(tenant=tenant, is_active=True)
            .select_related("user")
            .order_by("role", "user__full_name")
        )
        delivery_first = [m for m in members if m.role == "DELIVERY"]
        pool = delivery_first if delivery_first else list(members)
        return Response(
            [
                {
                    "id": str(m.id),
                    "name": (m.user.full_name or m.user.email) if m.user else str(m.id),
                    "role": m.role,
                    "phone": getattr(m.user, "phone", "") if m.user else "",
                }
                for m in pool
            ]
        )

    @action(detail=False, methods=["get"], url_path="delivery-queue")
    def delivery_queue(self, request: Request) -> Response:
        """Return active delivery orders and today's completed summary for rider or manager."""
        from apps.orders.models import DeliveryStatus, OrderWorkflow

        tenant = getattr(request, "tenant", None)
        membership = getattr(request, "membership", None)
        today = timezone.localdate()

        base_qs = (
            Order.objects.filter(tenant=tenant)
            .filter(
                Q(order_workflow=OrderWorkflow.DELIVERY) | ~Q(delivery_status=DeliveryStatus.NONE)
            )
            .select_related("assigned_rider__user", "table_session__table")
            .prefetch_related("items__menu_item")
        )
        if membership and membership.role == "DELIVERY":
            base_qs = base_qs.filter(
                Q(assigned_rider=membership) | Q(delivery_status=DeliveryStatus.PENDING_ASSIGN)
            )

        active_qs = (
            base_qs.exclude(delivery_status=DeliveryStatus.DELIVERED)
            .exclude(status=OrderStatus.CANCELLED)
            .order_by("-placed_at")[:50]
        )

        completed_qs = base_qs.filter(
            delivery_status=DeliveryStatus.DELIVERED,
            delivered_at__date=today,
        ).order_by("-delivered_at")[:50]

        cod_total = sum(int(o.cod_collected_paise or 0) for o in completed_qs)
        return Response(
            {
                "active": OrderSerializer(active_qs, many=True).data,
                "completed_today": OrderSerializer(completed_qs, many=True).data,
                "summary": {
                    "delivered_count": len(completed_qs),
                    "cod_collected_paise": cod_total,
                },
            }
        )

    @action(detail=True, methods=["post"], url_path="assign-rider")
    def assign_rider(self, request: Request, pk: str | None = None) -> Response:
        """Assign a delivery boy to an order and generate a 4-digit delivery OTP."""
        import random

        from apps.orders.models import DeliveryStatus, OrderWorkflow

        order = self.get_object()
        rider_id = request.data.get("rider_id")
        if not rider_id:
            raise ValidationError({"rider_id": "Delivery rider is required."})
        rider = Membership.objects.filter(tenant=order.tenant, id=rider_id, is_active=True).first()
        if not rider:
            raise ValidationError({"rider_id": "Active staff member not found."})

        order.assigned_rider = rider
        if order.order_workflow != OrderWorkflow.DELIVERY:
            order.order_workflow = OrderWorkflow.DELIVERY
        order.delivery_status = DeliveryStatus.ASSIGNED
        if not order.delivery_otp:
            order.delivery_otp = f"{random.randint(1000, 9999)}"
        if request.data.get("delivery_address"):
            order.delivery_address = str(request.data["delivery_address"]).strip()
        order.save(
            update_fields=[
                "assigned_rider",
                "order_workflow",
                "delivery_status",
                "delivery_otp",
                "delivery_address",
                "updated_at",
            ]
        )
        return Response(OrderSerializer(order).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="start-delivery")
    def start_delivery(self, request: Request, pk: str | None = None) -> Response:
        """Mark order Out for Delivery and send WhatsApp notification if configured."""
        from apps.orders.models import DeliveryStatus
        from apps.orders.whatsapp_service import (
            is_whatsapp_configured,
            send_whatsapp_out_for_delivery,
        )
        from apps.tenants.models import BusinessSettings

        order = self.get_object()
        membership = getattr(request, "membership", None)
        if not order.assigned_rider_id and membership:
            order.assigned_rider = membership
        order.delivery_status = DeliveryStatus.OUT_FOR_DELIVERY
        order.out_for_delivery_at = timezone.now()
        order.save(
            update_fields=[
                "assigned_rider",
                "delivery_status",
                "out_for_delivery_at",
                "updated_at",
            ]
        )

        phone = (getattr(order, "guest_phone", "") or "").strip()
        if phone and is_whatsapp_configured():
            biz = BusinessSettings.objects.filter(tenant=order.tenant).first()
            restaurant_name = (
                (getattr(biz, "display_name", "") or "").strip()
                or (getattr(biz, "legal_name", "") or "").strip()
                or order.tenant.name
            )
            rider_name = (
                (order.assigned_rider.user.full_name or order.assigned_rider.user.email)
                if order.assigned_rider and order.assigned_rider.user
                else "Our delivery partner"
            )
            try:
                send_whatsapp_out_for_delivery(
                    phone=phone,
                    order_number=order.order_number,
                    restaurant_name=restaurant_name,
                    rider_name=rider_name,
                )
            except Exception:
                pass

        return Response(OrderSerializer(order).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="complete-delivery")
    def complete_delivery(self, request: Request, pk: str | None = None) -> Response:
        """Complete delivery with optional OTP check and COD cash amount."""
        from apps.orders.models import DeliveryStatus

        order = self.get_object()
        supplied_otp = str(request.data.get("otp") or "").strip()
        if order.delivery_otp and supplied_otp and supplied_otp != order.delivery_otp:
            raise ValidationError({"otp": "Invalid 4-digit delivery OTP."})

        raw_cod = request.data.get("cod_collected_paise")
        if raw_cod is not None:
            try:
                order.cod_collected_paise = max(0, int(raw_cod))
            except (TypeError, ValueError):
                raise ValidationError({"cod_collected_paise": "Must be a valid integer."}) from None

        order.delivery_status = DeliveryStatus.DELIVERED
        order.delivered_at = timezone.now()
        order.save(
            update_fields=["delivery_status", "delivered_at", "cod_collected_paise", "updated_at"]
        )

        membership = getattr(request, "membership", None)
        if order.status == OrderStatus.READY:
            transition_order_status(order, OrderStatus.SERVED, user_membership=membership)
        if order.status in (OrderStatus.PLACED, OrderStatus.PREPARING, OrderStatus.SERVED):
            if order.status in (OrderStatus.PLACED, OrderStatus.PREPARING):
                transition_order_status(order, OrderStatus.READY, user_membership=membership)
                transition_order_status(order, OrderStatus.SERVED, user_membership=membership)
            order = transition_order_status(
                order, OrderStatus.COMPLETED, user_membership=membership
            )

        return Response(OrderSerializer(order).data, status=status.HTTP_200_OK)


class KDSViewSet(viewsets.ReadOnlyModelViewSet):
    """Kitchen Display System real-time ticket queue."""

    serializer_class = KDSTicketSerializer
    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.MENU_VIEW)]

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return Order.objects.none()
        qs = (
            Order.objects.filter(
                tenant=tenant,
                status__in=[OrderStatus.PLACED, OrderStatus.PREPARING, OrderStatus.READY],
            )
            .select_related("table_session__table", "branch")
            .prefetch_related("items")
            .order_by("placed_at")
        )

        branch_id = self.request.query_params.get("branch_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        station = self.request.query_params.get("station")
        if station and station != "ALL":
            qs = qs.filter(items__station=station).distinct()

        return qs

    @action(detail=True, methods=["post"], url_path="bump")
    def bump(self, request: Request, pk: str | None = None) -> Response:
        order = self.get_object()
        membership = getattr(request, "membership", None)

        if order.status == OrderStatus.PLACED:
            next_status = OrderStatus.PREPARING
        elif order.status == OrderStatus.PREPARING:
            next_status = OrderStatus.READY
        elif order.status == OrderStatus.READY:
            next_status = OrderStatus.SERVED
        else:
            next_status = OrderStatus.COMPLETED

        transition_order_status(order, next_status, user_membership=membership)
        return Response({"order_id": str(order.id), "status": order.status})


class BillingViewSet(viewsets.ViewSet):
    """Cashier billing and table session checkout."""

    serializer_class = BillInvoiceSerializer
    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.BILLING_MANAGE)]

    def get_permissions(self) -> list[Any]:
        if getattr(self, "action", None) in ("session_bill", "settle"):
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.BILLING_MANAGE)()]

    @action(detail=False, methods=["get"], url_path="session/(?P<session_id>[^/.]+)")
    def session_bill(self, request: Request, session_id: str | None = None) -> Response:
        tenant = getattr(request, "tenant", None)
        session = (
            TableSession.objects.filter(tenant=tenant, id=session_id)
            .select_related("table", "branch")
            .first()
        )
        if not session:
            raise NotFound("Active table session not found.")
        by_seat = request.query_params.get("by") == "seat"
        apply_ac_charge = str(request.query_params.get("ac_charge", "")).lower() in (
            "1",
            "true",
            "yes",
        )
        bill = calculate_bill(session, by_seat=by_seat, apply_ac_charge=apply_ac_charge)
        return Response(bill)

    @action(detail=False, methods=["post"], url_path="session/(?P<session_id>[^/.]+)/settle")
    def settle(self, request: Request, session_id: str | None = None) -> Response:
        tenant = getattr(request, "tenant", None)
        session = (
            TableSession.objects.filter(tenant=tenant, id=session_id)
            .select_related("table", "branch")
            .first()
        )
        if not session:
            raise NotFound("Table session not found.")

        serializer = SettleBillSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        payment_method = str(data.get("payment_method", PaymentMethod.CASH)).upper()
        if payment_method != PaymentMethod.UPI and not HasTenantPermission(Permission.BILLING_MANAGE)().has_permission(request, self):
            raise PermissionDenied("Only a Cashier or Manager can settle non-UPI payments.")

        membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()

        invoice = settle_bill(
            table_session=session,
            payment_method=data.get("payment_method", PaymentMethod.CASH),
            amount_tendered_paise=data.get("amount_tendered_paise"),
            user_membership=membership,
            discount_paise=data.get("discount_paise", 0),
            notes=data.get("notes", ""),
            customer_id=data.get("customer_id"),
            redeem_loyalty_points=data.get("redeem_loyalty_points", 0),
            payment_reference=data.get("payment_reference", ""),
            apply_ac_charge=data.get("apply_ac_charge", False),
            ac_charge_paise=data.get("ac_charge_paise"),
        )
        if invoice.payment_method == PaymentMethod.UPI:
            log_audit_event(
                action="upi_manual_confirmed",
                entity_type="BillInvoice",
                entity_id=str(invoice.id),
                actor=request.user,
                tenant=tenant,
                after_state={
                    "invoice_number": invoice.invoice_number,
                    "amount_paise": invoice.total_paise,
                    "payment_reference": invoice.payment_reference,
                },
                request=request,
            )

        out_serializer = BillInvoiceSerializer(invoice)
        return Response(out_serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["get"], url_path="upi-manual-report")
    def upi_manual_report(self, request: Request) -> Any:
        """Daily 'UPI confirmed by hand' report + manager alert (>10/hr without reference) + safe CSV."""
        import csv
        from datetime import timedelta
        from io import StringIO

        from django.http import HttpResponse

        from apps.orders.upi_utils import neutralize_csv_cell

        tenant = getattr(request, "tenant", None)
        date_str = request.query_params.get("date")
        now = timezone.now()
        target_date = now.date()
        if date_str:
            try:
                from datetime import date as _date

                target_date = _date.fromisoformat(date_str)
            except ValueError:
                raise ValidationError({"date": "Use YYYY-MM-DD format."}) from None

        qs = (
            BillInvoice.objects.filter(
                tenant=tenant,
                is_settled=True,
                payment_method=PaymentMethod.UPI,
                settled_at__date=target_date,
            )
            .select_related("settled_by__user", "branch")
            .order_by("settled_at")
        )
        rows = []
        total_paise = 0
        one_hour_ago = now - timedelta(hours=1)
        no_ref_last_hour: dict[str, int] = {}

        for inv in qs:
            cashier_label = (
                inv.settled_by.user.email if inv.settled_by and inv.settled_by.user else "unknown"
            )
            total_paise += int(inv.total_paise)
            if (
                not (inv.payment_reference or "").strip()
                and inv.settled_at
                and inv.settled_at >= one_hour_ago
            ):
                no_ref_last_hour[cashier_label] = no_ref_last_hour.get(cashier_label, 0) + 1
            rows.append(
                {
                    "time": inv.settled_at.isoformat() if inv.settled_at else "",
                    "invoice_number": inv.invoice_number,
                    "cashier": cashier_label,
                    "amount_paise": int(inv.total_paise),
                    "reference": inv.payment_reference or "",
                }
            )

        alerts = [
            {
                "cashier": cashier,
                "unreferenced_count_last_hour": count,
                "message": (
                    f"{cashier} confirmed {count} UPI payments in the last hour without references."
                ),
            }
            for cashier, count in no_ref_last_hour.items()
            if count > 10
        ]

        if request.query_params.get("export") == "csv":
            buf = StringIO()
            writer = csv.writer(buf)
            writer.writerow(["Time", "Invoice", "Cashier", "Amount (paise)", "Reference"])
            for r in rows:
                writer.writerow(
                    [
                        neutralize_csv_cell(r["time"]),
                        neutralize_csv_cell(r["invoice_number"]),
                        neutralize_csv_cell(r["cashier"]),
                        neutralize_csv_cell(r["amount_paise"]),
                        neutralize_csv_cell(r["reference"]),
                    ]
                )
            resp = HttpResponse(buf.getvalue(), content_type="text/csv; charset=utf-8")
            resp["Content-Disposition"] = f'attachment; filename="upi-manual-{target_date}.csv"'
            return resp

        return Response(
            {
                "title": "UPI confirmed by hand",
                "date": target_date.isoformat(),
                "count": len(rows),
                "total_paise": total_paise,
                "items": rows,
                "manager_alerts": alerts,
            }
        )

    @action(detail=False, methods=["post"], url_path="order/(?P<order_id>[^/.]+)/settle")
    def settle_order(self, request: Request, order_id: str | None = None) -> Response:
        tenant = getattr(request, "tenant", None)
        order = Order.objects.filter(tenant=tenant, id=order_id).first()
        if not order:
            raise NotFound("Order not found.")

        serializer = SettleBillSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        payment_method = str(data.get("payment_method", PaymentMethod.CASH)).upper()
        if payment_method != PaymentMethod.UPI and not HasTenantPermission(Permission.BILLING_MANAGE)().has_permission(request, self):
            raise PermissionDenied("Only a Cashier or Manager can settle non-UPI payments.")

        membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()

        invoice = settle_order_bill(
            order=order,
            payment_method=data.get("payment_method", PaymentMethod.CASH),
            amount_tendered_paise=data.get("amount_tendered_paise"),
            user_membership=membership,
            discount_paise=data.get("discount_paise", 0),
            notes=data.get("notes", ""),
            payment_reference=data.get("payment_reference", ""),
            apply_ac_charge=data.get("apply_ac_charge", False),
            ac_charge_paise=data.get("ac_charge_paise"),
            customer_id=data.get("customer_id"),
            customer_phone=data.get("customer_phone", ""),
            keep_kitchen_open=data.get("keep_kitchen_open", False),
        )

        out_serializer = BillInvoiceSerializer(invoice)
        return Response(out_serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["get"], url_path="invoices")
    def list_invoices(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        qs = (
            BillInvoice.objects.filter(tenant=tenant)
            .select_related("table_session__table", "branch")
            .prefetch_related("refunds__processed_by__user", "refunds__approved_by__user")
            .order_by("-created_at")[:50]
        )
        serializer = BillInvoiceSerializer(qs, many=True)
        return Response(serializer.data)

    @action(
        detail=False,
        methods=["post"],
        url_path="session/(?P<session_id>[^/.]+)/split-preview",
    )
    def split_preview(self, request: Request, session_id: str | None = None) -> Response:
        tenant = getattr(request, "tenant", None)
        session = (
            TableSession.objects.filter(tenant=tenant, id=session_id)
            .select_related("table", "branch")
            .first()
        )
        if not session:
            raise NotFound("Table session not found.")
        mode = str(request.data.get("mode", "EQUAL"))
        shares = int(request.data.get("shares", 2))
        item_ids = request.data.get("item_ids") or []
        result = preview_split_bill(
            table_session=session,
            mode=mode,
            shares=shares,
            item_ids=[str(x) for x in item_ids],
        )
        return Response(result)

    @action(
        detail=False,
        methods=["post"],
        url_path="session/(?P<session_id>[^/.]+)/move-items",
    )
    def move_items(self, request: Request, session_id: str | None = None) -> Response:
        tenant = getattr(request, "tenant", None)
        source_session = (
            TableSession.objects.filter(tenant=tenant, id=session_id)
            .select_related("table", "branch")
            .first()
        )
        if not source_session:
            raise NotFound("Source table session not found.")
        target_id = request.data.get("target_session_id")
        target_session = (
            TableSession.objects.filter(tenant=tenant, id=target_id)
            .select_related("table", "branch")
            .first()
        )
        if not target_session:
            raise NotFound("Target table session not found.")
        item_ids = [str(x) for x in (request.data.get("item_ids") or [])]
        membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()
        result = move_session_items(
            source_session=source_session,
            target_session=target_session,
            item_ids=item_ids,
            user_membership=membership,
            request=request,
        )
        return Response(result)

    @action(
        detail=False,
        methods=["post"],
        url_path="session/(?P<session_id>[^/.]+)/merge",
    )
    def merge_sessions(self, request: Request, session_id: str | None = None) -> Response:
        tenant = getattr(request, "tenant", None)
        source_session = (
            TableSession.objects.filter(tenant=tenant, id=session_id)
            .select_related("table", "branch")
            .first()
        )
        if not source_session:
            raise NotFound("Source table session not found.")
        target_id = request.data.get("target_session_id")
        target_session = (
            TableSession.objects.filter(tenant=tenant, id=target_id)
            .select_related("table", "branch")
            .first()
        )
        if not target_session:
            raise NotFound("Target table session not found.")
        membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()
        merged = merge_table_sessions(
            source_session=source_session,
            target_session=target_session,
            user_membership=membership,
            request=request,
        )
        return Response(
            {
                "source_session_id": str(source_session.id),
                "target_session_id": str(merged.id),
                "status": "MERGED",
            }
        )


class InvoiceViewSet(viewsets.ReadOnlyModelViewSet):
    """Authoritative Invoices directory, detail, and append-only refund endpoints."""

    serializer_class = BillInvoiceSerializer
    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.BILLING_MANAGE)]

    def get_permissions(self) -> list[Any]:
        if self.action in ("last_for_table", "send_whatsapp"):
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.BILLING_MANAGE)()]

    @action(detail=False, methods=["get"], url_path="last-for-table")
    def last_for_table(self, request: Request) -> Response:
        """Read-only current running bill & last finalized bill for a table."""
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(None, status=status.HTTP_200_OK)
        table_id = request.query_params.get("table_id")
        if not table_id:
            raise ValidationError({"table_id": "table_id query parameter is required."})

        open_session = (
            TableSession.objects.filter(tenant=tenant, table_id=table_id, status="OPEN")
            .select_related("table", "branch")
            .first()
        )
        current_bill = calculate_bill(open_session) if open_session else None

        inv = (
            BillInvoice.objects.filter(tenant=tenant, table_session__table_id=table_id)
            .select_related("table_session__table", "branch", "settled_by__user")
            .prefetch_related("refunds__processed_by__user", "refunds__approved_by__user")
            .order_by("-created_at")
            .first()
        )
        last_bill = BillInvoiceSerializer(inv).data if inv else None
        if not inv and not current_bill:
            return Response(
                {"found": False, "current_bill": None, "last_bill": None},
                status=status.HTTP_200_OK,
            )
        data = dict(last_bill) if last_bill else {}
        data["found"] = bool(inv)
        data["current_bill"] = current_bill
        data["last_bill"] = last_bill
        return Response(data, status=status.HTTP_200_OK)

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return BillInvoice.objects.none()

        qs = (
            BillInvoice.objects.filter(tenant=tenant)
            .select_related("table_session__table", "branch", "settled_by__user")
            .prefetch_related("refunds__processed_by__user", "refunds__approved_by__user")
            .order_by("-created_at")
        )

        branch_id = self.request.query_params.get("branch_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        date_param = self.request.query_params.get("date")
        if date_param:
            qs = qs.filter(settled_at__date=date_param)

        method = self.request.query_params.get("payment_method")
        if method:
            qs = qs.filter(payment_method=method)

        q = self.request.query_params.get("q")
        if q:
            qs = qs.filter(
                Q(invoice_number__icontains=q)
                | Q(table_session__table__label__icontains=q)
                | Q(notes__icontains=q)
            )

        return qs

    @action(detail=True, methods=["get"], url_path="receipt-pdf")
    def receipt_pdf(self, request: Request, pk: str | None = None) -> HttpResponse:
        """Download the 80mm thermal receipt PDF for an invoice."""
        from apps.orders.receipt_pdf import generate_80mm_invoice_pdf
        from apps.tenants.models import BusinessSettings

        invoice = self.get_object()
        biz = BusinessSettings.objects.filter(tenant=invoice.tenant).first()
        restaurant_name = (
            (getattr(biz, "display_name", "") or "").strip()
            or (getattr(biz, "legal_name", "") or "").strip()
            or invoice.tenant.name
        )
        branch = getattr(invoice, "branch", None)
        branch_name = getattr(branch, "name", "") or ""
        branch_address = (getattr(branch, "address", "") or "").strip() if branch else ""
        branch_phone = (getattr(branch, "phone", "") or "").strip() if branch else ""
        address = (
            branch_address
            or getattr(biz, "registered_address", "")
            or getattr(biz, "address", "")
            or ""
        ).strip()
        if branch_phone and address:
            address = f"{address} · Ph: {branch_phone}"
        elif branch_phone:
            address = f"Ph: {branch_phone}"
        gstin = (getattr(biz, "gstin", "") or "").strip()

        pdf_bytes = generate_80mm_invoice_pdf(
            invoice,
            restaurant_name=restaurant_name,
            branch_name=branch_name,
            address=address,
            gstin=gstin,
        )
        resp = HttpResponse(pdf_bytes, content_type="application/pdf")
        resp["Content-Disposition"] = f'inline; filename="{invoice.invoice_number}.pdf"'
        return resp

    @action(detail=True, methods=["post"], url_path="send-whatsapp")
    def send_whatsapp(self, request: Request, pk: str | None = None) -> Response:
        """Send paid bill receipt + 80mm PDF via ServeMyFood Central WhatsApp Cloud API."""
        from apps.orders.whatsapp_service import is_whatsapp_configured, send_whatsapp_bill_receipt
        from apps.tenants.models import BusinessSettings

        invoice = self.get_object()
        phone = str(request.data.get("phone") or "").strip()
        if not phone:
            raise ValidationError({"phone": "Customer mobile number is required."})

        if not is_whatsapp_configured():
            return Response(
                {
                    "sent": False,
                    "configured": False,
                    "detail": "WhatsApp Cloud API is not configured on this server.",
                },
                status=status.HTTP_200_OK,
            )

        biz = BusinessSettings.objects.filter(tenant=invoice.tenant).first()
        restaurant_name = (
            (getattr(biz, "display_name", "") or "").strip()
            or (getattr(biz, "legal_name", "") or "").strip()
            or invoice.tenant.name
        )
        branch = getattr(invoice, "branch", None)
        branch_name = getattr(branch, "name", "") or ""
        branch_address = (getattr(branch, "address", "") or "").strip() if branch else ""
        branch_phone = (getattr(branch, "phone", "") or "").strip() if branch else ""
        address = (
            branch_address
            or getattr(biz, "registered_address", "")
            or getattr(biz, "address", "")
            or ""
        ).strip()
        if branch_phone and address:
            address = f"{address} · Ph: {branch_phone}"
        elif branch_phone:
            address = f"Ph: {branch_phone}"
        gstin = (getattr(biz, "gstin", "") or "").strip()
        logo_url = (getattr(biz, "logo_url", "") or "").strip()
        review_qr_url = (getattr(biz, "review_qr_url", "") or "").strip()
        review_qr_label = (getattr(biz, "review_qr_label", "") or "").strip()
        receipt_footer_text = (getattr(biz, "receipt_footer_text", "") or "").strip()

        settled_by = getattr(invoice, "settled_by", None)
        cashier_name = ""
        if settled_by and getattr(settled_by, "user", None):
            cashier_name = settled_by.user.full_name or settled_by.user.email or ""

        token_number = None
        if not invoice.table_session_id and invoice.created_at is not None:
            try:
                import datetime

                rel_ord = (
                    Order.objects.filter(
                        tenant=invoice.tenant,
                        branch=invoice.branch,
                        table_session__isnull=True,
                        token_number__isnull=False,
                        placed_at__gte=invoice.created_at - datetime.timedelta(minutes=15),
                        placed_at__lte=invoice.created_at + datetime.timedelta(minutes=1),
                    )
                    .order_by("-placed_at")
                    .first()
                )
                if rel_ord:
                    token_number = rel_ord.token_number
            except Exception:
                token_number = None

        loyalty_summary = ""
        try:
            from apps.orders.models import Customer, CustomerStampCard, StampProgram

            digits = "".join(ch for ch in phone if ch.isdigit())[-10:]
            cust = (
                Customer.objects.filter(tenant=invoice.tenant, phone__endswith=digits).first()
                if digits
                else None
            )
            parts: list[str] = []
            if cust and getattr(cust, "loyalty_points", 0) > 0:
                parts.append(f"Loyalty Points: {cust.loyalty_points}")
            stamp_card = (
                CustomerStampCard.objects.filter(
                    tenant=invoice.tenant, customer=cust
                ).first()
                if cust
                else None
            )
            if stamp_card:
                prog = StampProgram.objects.filter(tenant=invoice.tenant, is_enabled=True).first()
                target_n = prog.total_stamps if prog else 10
                parts.append(f"Stamps: {stamp_card.stamps_count}/{target_n}")
            if parts:
                loyalty_summary = " | ".join(parts)
        except Exception:
            loyalty_summary = ""

        amount_rupees = f"{invoice.total_paise / 100:.2f}"
        pdf_bytes: bytes | None = None
        try:
            from apps.orders.receipt_pdf import generate_80mm_invoice_pdf

            pdf_bytes = generate_80mm_invoice_pdf(
                invoice,
                restaurant_name=restaurant_name,
                branch_name=branch_name,
                address=address,
                gstin=gstin,
                logo_url=logo_url,
                cashier_name=cashier_name,
                token_number=token_number,
                payment_reference=getattr(invoice, "payment_reference", "") or "",
                loyalty_summary=loyalty_summary,
                review_qr_url=review_qr_url,
                review_qr_label=review_qr_label,
                receipt_footer_text=receipt_footer_text,
            )
        except Exception:
            pdf_bytes = None
        lines = list(invoice.snapshot_lines or [])
        item_lines = []
        for row in lines[:8]:
            qty = int(row.get("quantity") or 1)
            name = str(row.get("item_name") or "Item")
            amt = int(row.get("subtotal_paise") or 0) / 100
            item_lines.append(f"• {qty} × {name} — ₹{amt:.2f}")
        if len(lines) > 8:
            item_lines.append(f"• ...and {len(lines) - 8} more item(s)")
        pay_method = (invoice.payment_method or "CASH").title()
        pay_status = "Paid" if invoice.is_settled else "Unpaid"
        local_dt = timezone.localtime(invoice.created_at or timezone.now())
        display_venue = (
            f"{restaurant_name} · {branch_name}"
            if branch_name and branch_name.lower() not in restaurant_name.lower()
            else restaurant_name
        )
        place_line = (
            f"*Token #:* {token_number}\n"
            if token_number
            else (
                f"*Table:* {invoice.table_session.table.label}\n"
                if invoice.table_session and invoice.table_session.table
                else ""
            )
        )
        loyalty_line = f"*Loyalty:* {loyalty_summary}\n" if loyalty_summary else ""
        review_line = f"\n⭐ Review us: {review_qr_url}" if review_qr_url else ""
        pdf_caption = (
            f"🧾 *Thank you for visiting {display_venue}!*\n\n"
            f"*Bill #:* {invoice.invoice_number}\n"
            + place_line
            + f"*Date:* {local_dt.strftime('%d %b %Y, %I:%M %p')}\n\n"
            + ("*Items:*\n" + "\n".join(item_lines) + "\n\n" if item_lines else "")
            + f"*Total {pay_status}:* ₹{amount_rupees} ({pay_method})\n"
            + loyalty_line
            + "\nYour bill PDF is attached above. Visit again! 🙏"
            + review_line
        )

        from django.conf import settings as django_settings

        base_front = (getattr(django_settings, "FRONTEND_URL", "") or "").strip().rstrip("/")
        ebill_url = (
            f"{base_front}/ebill/{invoice.id}"
            if base_front and "localhost" not in base_front
            else request.build_absolute_uri(f"/ebill/{invoice.id}")
        )
        result = send_whatsapp_bill_receipt(
            phone=phone,
            restaurant_name=display_venue,
            invoice_number=invoice.invoice_number,
            amount_rupees=amount_rupees,
            pdf_bytes=pdf_bytes,
            pdf_caption=pdf_caption,
            review_url=review_qr_url,
            ebill_url=ebill_url,
            date_str=local_dt.strftime("%d/%m/%Y %H:%M"),
        )
        result["ebill_url"] = ebill_url
        return Response(result, status=status.HTTP_200_OK)

    @action(detail=True, methods=["get"], url_path="upi-qr")
    def upi_qr(self, request: Request, pk: str | None = None) -> Response:
        """Build server-authoritative UPI payment URI for a single counter/parcel order."""
        from apps.orders.upi_utils import build_upi_payment_uri

        order = self.get_object()
        amount_paise = int(order.total_paise or 0)
        label = (
            f"Token #{order.token_number}"
            if order.token_number
            else (order.order_number or "Counter Order")
        )
        effective_upi = (
            (order.branch.upi_id or "").strip()
            if getattr(order.branch, "upi_enabled", True)
            else ""
        )
        upi_uri = (
            build_upi_payment_uri(
                upi_id=effective_upi,
                payee_name=order.branch.name,
                amount_paise=amount_paise,
                transaction_ref=order.order_number or label,
            )
            if effective_upi
            else ""
        )
        return Response(
            {
                "order_id": str(order.id),
                "upi_enabled": bool(effective_upi),
                "upi_vpa": effective_upi,
                "upi_uri": upi_uri,
                "amount_paise": amount_paise,
                "label": label,
                "merchant_name": order.branch.name,
                "customer_phone": str(getattr(order, "guest_phone", "") or "").strip(),
                "require_upi_reference": bool(
                    getattr(order.branch, "require_upi_reference", False)
                ),
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["get", "post"], url_path="refunds")
    def refunds(self, request: Request, pk: str | None = None) -> Response:
        invoice = self.get_object()
        if request.method == "GET":
            qs = invoice.refunds.select_related("processed_by__user", "approved_by__user").all()
            return Response(InvoiceRefundSerializer(qs, many=True).data)

        membership = Membership.objects.filter(
            tenant=invoice.tenant, user_id=request.user.pk, is_active=True
        ).first()
        role = getattr(membership, "role", "")
        if role not in ("OWNER", "BRANCH_MANAGER", "CASHIER"):
            raise PermissionDenied(
                "Only Owner, Branch Manager, or Cashier can process invoice refunds."
            )

        serializer = CreateInvoiceRefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        refund = create_invoice_refund(
            invoice=invoice,
            amount_paise=data["amount_paise"],
            reason_code=data["reason_code"],
            refund_method=data.get("refund_method"),
            restock_action=data.get("restock_action", "NONE"),
            refunded_lines=data.get("refunded_lines", []),
            notes=data.get("notes", ""),
            actor_membership=membership,
            request=request,
        )
        return Response(InvoiceRefundSerializer(refund).data, status=status.HTTP_201_CREATED)


class ShiftCloseoutViewSet(viewsets.ReadOnlyModelViewSet):
    """Blind cash drawer handover, mid-shift cash movements, and Z-Report closeout."""

    serializer_class = CashierShiftCloseoutSerializer
    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.BILLING_MANAGE)]

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return CashierShiftCloseout.objects.none()
        qs = (
            CashierShiftCloseout.objects.filter(tenant=tenant)
            .select_related("cashier__user", "branch")
            .prefetch_related("cash_movements__recorded_by__user")
            .order_by("-opened_at")
        )
        branch_id = self.request.query_params.get("branch_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        return qs

    def _resolve_branch_and_membership(self, request: Request) -> tuple[Branch, Membership]:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            raise ValidationError({"tenant": "Active tenant context required."})
        branch_id = (
            request.query_params.get("branch_id")
            or request.data.get("branch_id")
            or request.headers.get("X-Branch-ID")
        )
        branch = None
        if branch_id:
            branch = Branch.objects.filter(tenant=tenant, id=branch_id).first()
        if not branch:
            branch = Branch.objects.filter(tenant=tenant, is_active=True).first()
        if not branch:
            raise ValidationError({"branch": "No active branch found for tenant."})
        membership = Membership.objects.filter(
            tenant=tenant, user_id=request.user.pk, is_active=True
        ).first()
        if not membership:
            raise PermissionDenied("Active tenant membership required.")
        return branch, membership

    @action(detail=False, methods=["get", "post"], url_path="current")
    def current(self, request: Request) -> Response:
        branch, membership = self._resolve_branch_and_membership(request)
        opening_paise = int(request.data.get("opening_cash_paise", 200000))
        shift = get_or_open_shift(
            branch=branch,
            cashier=membership,
            opening_cash_paise=opening_paise,
        )
        return Response(CashierShiftCloseoutSerializer(shift).data)

    @action(detail=True, methods=["post"], url_path="cash-movements")
    def cash_movements(self, request: Request, pk: str | None = None) -> Response:
        shift = self.get_object()
        _branch, membership = self._resolve_branch_and_membership(request)
        serializer = CreateCashMovementSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        mv = record_cash_movement(
            shift=shift,
            movement_type=data["movement_type"],
            amount_paise=data["amount_paise"],
            reason=data["reason"],
            actor=membership,
            request=request,
        )
        return Response(CashMovementSerializer(mv).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="close")
    def close(self, request: Request, pk: str | None = None) -> Response:
        shift = self.get_object()
        _branch, membership = self._resolve_branch_and_membership(request)
        serializer = CloseShiftInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        closed = close_shift(
            shift=shift,
            actual_cash_paise=data["actual_cash_paise"],
            opening_cash_paise=data.get("opening_cash_paise"),
            denominations_snapshot=data.get("denominations_snapshot", {}),
            variance_reason_code=data.get("variance_reason_code", ""),
            notes=data.get("notes", ""),
            actor=membership,
            request=request,
        )
        try:
            branch = closed.branch
            if getattr(branch, "owner_report_mode", "OFF") in (
                Branch.DailyReportMode.SHIFT_CLOSE,
                Branch.DailyReportMode.BOTH,
            ):
                from apps.orders.whatsapp_service import send_branch_daily_closing_report

                send_branch_daily_closing_report(branch, shift=closed)
        except Exception:
            pass
        return Response(CashierShiftCloseoutSerializer(closed).data)

    @action(detail=False, methods=["post"], url_path="send-daily-report")
    def send_daily_report(self, request: Request) -> Response:
        branch, _membership = self._resolve_branch_and_membership(request)
        phone_override = (request.data.get("phone") or "").strip()
        from apps.orders.whatsapp_service import send_branch_daily_closing_report

        result = send_branch_daily_closing_report(
            branch,
            force=True,
            override_phones=[phone_override] if phone_override else None,
        )
        return Response(result, status=status.HTTP_200_OK)


class TodayReportView(APIView):
    """GET /api/v1/reports/today/ returning sales, orders, and payment totals."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.REPORT_VIEW)]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response({"error": "Tenant context required."}, status=400)

        membership = getattr(request, "membership", None)
        branch = None
        branch_id = request.query_params.get("branch_id")
        if branch_id:
            branch = Branch.objects.filter(tenant=tenant, id=branch_id).first()
        elif membership and membership.branches.exists():
            branch = membership.branches.first()

        report = get_today_report(tenant, branch=branch)
        return Response(report)


def _parse_report_dates_and_branch(
    request: Request,
) -> tuple[Any, Any, Branch | None, Response | None]:
    import datetime
    import zoneinfo

    tenant = getattr(request, "tenant", None)
    if not tenant:
        return (
            datetime.date.today(),
            datetime.date.today(),
            None,
            Response({"error": "Tenant context required."}, status=400),
        )

    tz_name = getattr(tenant, "timezone", None) or "Asia/Kolkata"
    try:
        tz = zoneinfo.ZoneInfo(tz_name)
    except Exception:
        tz = zoneinfo.ZoneInfo("Asia/Kolkata")

    today = timezone.now().astimezone(tz).date()

    start_date_str = request.query_params.get("start_date")
    end_date_str = request.query_params.get("end_date")

    if not start_date_str:
        start_date = today - datetime.timedelta(days=6)
    else:
        try:
            start_date = datetime.date.fromisoformat(start_date_str)
        except ValueError:
            return (
                today,
                today,
                None,
                Response({"error": "Invalid start_date format (YYYY-MM-DD required)."}, status=400),
            )

    if not end_date_str:
        end_date = today
    else:
        try:
            end_date = datetime.date.fromisoformat(end_date_str)
        except ValueError:
            return (
                today,
                today,
                None,
                Response({"error": "Invalid end_date format (YYYY-MM-DD required)."}, status=400),
            )

    if start_date > end_date:
        return (
            today,
            today,
            None,
            Response({"error": "start_date cannot be greater than end_date."}, status=400),
        )

    membership = getattr(request, "membership", None)
    branch = None
    branch_id = request.query_params.get("branch_id")
    if branch_id:
        branch = Branch.objects.filter(tenant=tenant, id=branch_id).first()
    elif membership and membership.branches.exists():
        branch = membership.branches.first()

    return start_date, end_date, branch, None


class RangeReportView(APIView):
    """GET /api/v1/reports/range/ returning sales, orders, and payment totals for a date range."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.REPORT_VIEW)]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        start_date, end_date, branch, err_response = _parse_report_dates_and_branch(request)
        if err_response:
            return err_response
        report = get_range_report(
            request.tenant, start_date=start_date, end_date=end_date, branch=branch
        )
        return Response(report)


class ExceptionsReportView(APIView):
    """GET /api/v1/reports/exceptions/ returning discounts, voids, and reprint audit trails (H-01)."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.REPORT_VIEW)]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        start_date, end_date, branch, err_response = _parse_report_dates_and_branch(request)
        if err_response:
            return err_response
        report = get_exceptions_report(
            request.tenant, start_date=start_date, end_date=end_date, branch=branch
        )
        return Response(report)


class StaffReportView(APIView):
    """GET /api/v1/reports/staff/ returning staff sales and efficiency metrics (H-22)."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.REPORT_VIEW)]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        start_date, end_date, branch, err_response = _parse_report_dates_and_branch(request)
        if err_response:
            return err_response
        report = get_staff_report(
            request.tenant, start_date=start_date, end_date=end_date, branch=branch
        )
        return Response(report)


class OutletComparisonReportView(APIView):
    """GET /api/v1/reports/outlets/ comparing performance across branches/outlets (H-21)."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.REPORT_VIEW)]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        start_date, end_date, _branch, err_response = _parse_report_dates_and_branch(request)
        if err_response:
            return err_response
        report = get_outlets_report(request.tenant, start_date=start_date, end_date=end_date)
        return Response(report)


class OrdersDelayReportView(APIView):
    """GET /api/v1/reports/orders-delay/ analyzing prep times and delays (H-06)."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.REPORT_VIEW)]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        start_date, end_date, branch, err_response = _parse_report_dates_and_branch(request)
        if err_response:
            return err_response
        report = get_orders_delay_report(
            request.tenant, start_date=start_date, end_date=end_date, branch=branch
        )
        return Response(report)


class ServiceRequestViewSet(viewsets.ModelViewSet):
    """Staff Call Bell and service requests (authenticated staff only; public QR uses PublicQRServiceRequestView)."""

    serializer_class = ServiceRequestSerializer
    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.TABLE_VIEW)]

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return ServiceRequest.objects.none()
        qs = ServiceRequest.objects.filter(tenant=tenant).select_related("table", "table_session")
        branch_id = self.request.query_params.get("branch_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        status_param = self.request.query_params.get("status")
        if status_param:
            qs = qs.filter(status=status_param)
        return qs

    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        tenant = getattr(request, "tenant", None)
        table_id = request.data.get("table_id")
        table = DiningTable.objects.filter(id=table_id, tenant=tenant).first()
        if not table:
            raise ValidationError({"table_id": "Table not found."})

        session = TableSession.objects.filter(table=table, status="OPEN").first()

        srv_req = ServiceRequest.objects.create(
            tenant=table.tenant,
            branch=table.branch,
            table=table,
            table_session=session,
            request_type=request.data.get("request_type", ServiceRequestType.CALL_WAITER),
            status=ServiceRequestStatus.PENDING,
        )
        req_type = str(srv_req.request_type or ServiceRequestType.CALL_WAITER)
        record_branch_notification_event(
            branch=table.branch,
            event_type=(
                "guest_request_bill"
                if req_type == ServiceRequestType.BILL
                else "guest_request_service"
            ),
            service_request=srv_req,
            target_label=table.label,
            request_type=req_type,
        )

        out_serializer = ServiceRequestSerializer(srv_req)
        return Response(out_serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="acknowledge")
    def acknowledge(self, request: Request, pk: str | None = None) -> Response:
        srv_req = self.get_object()
        srv_req.status = ServiceRequestStatus.ACKNOWLEDGED
        srv_req.acknowledged_at = timezone.now()
        srv_req.save(update_fields=["status", "acknowledged_at"])
        return Response({"id": str(srv_req.id), "status": srv_req.status})

    @action(detail=True, methods=["post"], url_path="resolve")
    def resolve(self, request: Request, pk: str | None = None) -> Response:
        srv_req = self.get_object()
        srv_req.status = ServiceRequestStatus.RESOLVED
        if not srv_req.acknowledged_at:
            srv_req.acknowledged_at = timezone.now()
        srv_req.save(update_fields=["status", "acknowledged_at"])
        return Response({"id": str(srv_req.id), "status": srv_req.status})


class CustomerViewSet(viewsets.ModelViewSet):
    """Customer CRM directory for guest preferences, visit counts, and consent (H-24)."""

    serializer_class = CustomerSerializer
    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.ORDER_CREATE)]
    filter_backends = [filters.SearchFilter]
    search_fields = ["name", "phone", "email"]

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return Customer.objects.none()
        qs = Customer.objects.filter(tenant=tenant)
        phone = self.request.query_params.get("phone")
        if phone:
            qs = qs.filter(phone=phone)
        return qs

    def perform_create(self, serializer: serializers.BaseSerializer[Customer]) -> None:
        tenant = getattr(self.request, "tenant", None)
        serializer.save(tenant=tenant)

    @action(detail=False, methods=["post"], url_path="send-whatsapp-offer")
    def send_whatsapp_offer(self, request: Request) -> Response:
        """Send Festival / Special Offer WhatsApp message to one phone or selected guests."""
        from apps.orders.whatsapp_service import send_whatsapp_special_offer
        from apps.tenants.models import BusinessSettings

        tenant = getattr(request, "tenant", None)
        offer_text = str(request.data.get("offer_text") or "").strip()
        if not offer_text:
            raise ValidationError({"offer_text": "Offer message is required."})

        phones: list[str] = []
        raw_phone = str(request.data.get("phone") or "").strip()
        if raw_phone:
            phones.append(raw_phone)
        raw_ids = request.data.get("customer_ids") or []
        if isinstance(raw_ids, str):
            try:
                raw_ids = json.loads(raw_ids)
            except Exception:
                raw_ids = [s.strip() for s in raw_ids.split(",") if s.strip()]
        if isinstance(raw_ids, list) and raw_ids:
            for c in Customer.objects.filter(tenant=tenant, id__in=raw_ids):
                if c.phone:
                    phones.append(c.phone)

        # Deduplicate while preserving order
        seen: set[str] = set()
        unique_phones: list[str] = []
        for p in phones:
            if p not in seen:
                seen.add(p)
                unique_phones.append(p)
        if not unique_phones:
            raise ValidationError({"phone": "Provide a guest mobile number or select guests."})

        image_file = request.FILES.get("image")
        image_bytes: bytes | None = None
        image_filename = "offer.png"
        image_mime = "image/png"
        if image_file is not None:
            image_bytes = image_file.read()
            image_filename = str(getattr(image_file, "name", None) or "offer.png")
            image_mime = str(getattr(image_file, "content_type", None) or "image/png")

        biz = BusinessSettings.objects.filter(tenant=tenant).first()
        restaurant_name = (
            (getattr(biz, "display_name", "") or "").strip()
            or (getattr(biz, "legal_name", "") or "").strip()
            or (tenant.name if tenant else "ServeMyFood")
        )

        sent_count = 0
        errors: list[str] = []
        for p in unique_phones[:25]:
            try:
                send_whatsapp_special_offer(
                    phone=p,
                    restaurant_name=restaurant_name,
                    offer_text=offer_text,
                    image_bytes=image_bytes,
                    image_filename=image_filename,
                    image_mime=image_mime,
                )
                sent_count += 1
            except BusinessRuleError as exc:
                errors.append(f"{p}: {exc}")

        if sent_count == 0 and errors:
            raise BusinessRuleError("WHATSAPP_SEND_FAILED", errors[0], status_code=502)

        return Response(
            {
                "sent_count": sent_count,
                "failed_count": len(errors),
                "errors": errors,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="loyalty")
    def loyalty(self, request: Request, pk: str | None = None) -> Response:
        customer = self.get_object()
        if not customer.consent_given:
            raise BusinessRuleError(
                "CONSENT_REQUIRED",
                "Guest must provide explicit consent to earn or redeem loyalty points.",
                status_code=400,
            )

        action_type = str(request.data.get("action") or "EARN").upper()
        if action_type == "EARN":
            spend_paise = int(request.data.get("spend_paise", 0))
            pts = int(request.data.get("points", spend_paise // 10000))
            if pts < 0:
                raise ValidationError({"points": "Earned points cannot be negative."})
            customer.loyalty_points += pts
            customer.lifetime_points_earned += pts
            if spend_paise > 0:
                customer.total_spend_paise += spend_paise
                customer.visit_count += 1
            customer.last_visit_at = timezone.now()
            customer.save()
        elif action_type == "REDEEM":
            pts = int(request.data.get("points", 0))
            if pts <= 0:
                raise ValidationError({"points": "Points to redeem must be positive."})
            if pts > customer.loyalty_points:
                raise BusinessRuleError(
                    "INSUFFICIENT_LOYALTY_POINTS",
                    f"Guest only has {customer.loyalty_points} loyalty points available.",
                    status_code=400,
                )
            customer.loyalty_points -= pts
            customer.lifetime_points_redeemed += pts
            customer.save()
        else:
            raise ValidationError({"action": "Action must be EARN or REDEEM."})

        return Response(CustomerSerializer(customer).data)

    @action(detail=False, methods=["get"], url_path="coupons")
    def coupons(self, request: Request) -> Response:
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return Response([])
        qs = (
            NextVisitCoupon.objects.filter(tenant=tenant)
            .select_related("customer")
            .order_by("-created_at")[:100]
        )
        return Response(
            [
                {
                    "id": str(c.id),
                    "code": c.code,
                    "offer_text": c.offer_text,
                    "discount_percent": c.discount_percent,
                    "status": c.status,
                    "expires_at": c.expires_at.isoformat(),
                    "redeemed_at": c.redeemed_at.isoformat() if c.redeemed_at else None,
                    "customer_name": c.customer.name,
                    "customer_phone": c.customer.phone,
                }
                for c in qs
            ]
        )

    @action(detail=False, methods=["get"], url_path="lookup-coupon")
    def lookup_coupon(self, request: Request) -> Response:
        tenant = getattr(self.request, "tenant", None)
        code = str(request.query_params.get("code") or "").strip().upper()
        phone = str(request.query_params.get("phone") or "").strip()
        if not code and not phone:
            return Response({"found": False, "coupon": None})

        qs = NextVisitCoupon.objects.filter(
            tenant=tenant,
            status=NextVisitCouponStatus.ACTIVE,
            expires_at__gte=timezone.now(),
        ).select_related("customer")
        if code:
            coupon = qs.filter(code__iexact=code).first()
        else:
            digits = phone.replace(" ", "").replace("-", "").replace("+", "")
            if digits.startswith("91") and len(digits) == 12:
                digits = digits[2:]
            coupon = qs.filter(customer__phone=digits).order_by("-created_at").first()

        if not coupon:
            return Response({"found": False, "coupon": None})

        return Response(
            {
                "found": True,
                "coupon": {
                    "id": str(coupon.id),
                    "code": coupon.code,
                    "offer_text": coupon.offer_text,
                    "discount_percent": coupon.discount_percent,
                    "status": coupon.status,
                    "expires_at": coupon.expires_at.isoformat(),
                    "customer_name": coupon.customer.name,
                    "customer_phone": coupon.customer.phone,
                    "visit_count": coupon.customer.visit_count,
                },
            }
        )

    @action(detail=False, methods=["post"], url_path="redeem-coupon")
    def redeem_coupon(self, request: Request) -> Response:
        tenant = getattr(self.request, "tenant", None)
        code = str(request.data.get("code") or "").strip().upper()
        if not code:
            raise BusinessRuleError(
                "COUPON_CODE_REQUIRED",
                "Please enter a coupon code (e.g. SMF-7K2Q).",
                status_code=400,
            )
        coupon = (
            NextVisitCoupon.objects.filter(tenant=tenant, code__iexact=code)
            .select_related("customer")
            .first()
        )
        if not coupon:
            raise BusinessRuleError(
                "COUPON_NOT_FOUND",
                f'Coupon "{code}" was not found for this restaurant.',
                status_code=404,
            )
        if coupon.status == NextVisitCouponStatus.REDEEMED:
            raise BusinessRuleError(
                "COUPON_ALREADY_REDEEMED",
                f'Coupon "{coupon.code}" was already redeemed.',
                status_code=400,
            )
        if coupon.expires_at < timezone.now():
            coupon.status = NextVisitCouponStatus.EXPIRED
            coupon.save(update_fields=["status", "updated_at"])
            raise BusinessRuleError(
                "COUPON_EXPIRED",
                f'Coupon "{coupon.code}" has expired.',
                status_code=400,
            )

        now = timezone.now()
        coupon.status = NextVisitCouponStatus.REDEEMED
        coupon.redeemed_at = now
        coupon.save(update_fields=["status", "redeemed_at", "updated_at"])

        customer = coupon.customer
        customer.visit_count += 1
        customer.last_visit_at = now
        customer.save(update_fields=["visit_count", "last_visit_at", "updated_at"])

        return Response(
            {
                "redeemed": True,
                "code": coupon.code,
                "offer_text": coupon.offer_text,
                "discount_percent": coupon.discount_percent,
                "customer_name": customer.name,
                "customer_phone": customer.phone,
                "visit_count": customer.visit_count,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["post"], url_path="issue-coupon")
    def issue_coupon(self, request: Request) -> Response:
        import re

        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            raise BusinessRuleError(
                "TENANT_REQUIRED", "Active restaurant required.", status_code=400
            )

        raw_phone = str(request.data.get("phone") or "").strip()
        digits = re.sub(r"[\s\-+]", "", raw_phone)
        if digits.startswith("91") and len(digits) == 12:
            digits = digits[2:]
        if not re.match(r"^[6-9]\d{9}$", digits):
            raise BusinessRuleError(
                "INVALID_PHONE",
                "Please enter a valid 10-digit mobile number.",
                status_code=400,
            )

        guest_name = str(request.data.get("name") or "").strip()[:150] or "Guest"
        offer_enabled, offer_text, offer_pct = _resolve_next_visit_offer(tenant)
        if not offer_enabled:
            raise BusinessRuleError(
                "OFFER_DISABLED",
                "Next-visit offers are currently disabled in Settings -> Branding.",
                status_code=400,
            )

        now = timezone.now()
        customer, created = Customer.objects.get_or_create(
            tenant=tenant,
            phone=digits,
            defaults={
                "name": guest_name,
                "consent_given": True,
                "visit_count": 1,
                "last_visit_at": now,
            },
        )
        if not created and guest_name != "Guest":
            customer.name = guest_name
            customer.last_visit_at = now
            customer.save(update_fields=["name", "last_visit_at", "updated_at"])

        expires_at = now + timedelta(days=14)
        coupon = NextVisitCoupon.objects.create(
            tenant=tenant,
            customer=customer,
            code=_generate_unique_coupon_code(tenant),
            offer_text=offer_text,
            discount_percent=offer_pct,
            status=NextVisitCouponStatus.ACTIVE,
            expires_at=expires_at,
        )
        return Response(
            {
                "code": coupon.code,
                "offer_text": coupon.offer_text,
                "discount_percent": coupon.discount_percent,
                "expires_at": coupon.expires_at.isoformat(),
                "customer_name": customer.name,
                "customer_phone": customer.phone,
            },
            status=status.HTTP_201_CREATED,
        )


class ExportMyDataView(APIView):
    """Owner self-service ZIP data export (CSVs + manifest, zero secrets or password hashes)."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.BUSINESS_MANAGE)]

    @extend_schema(responses={200: serializers.FileField()})
    def get(self, request: Request) -> Any:
        import csv
        import hashlib
        import io
        import json
        import zipfile

        from django.http import HttpResponse

        from apps.audit.services import log_audit_event
        from apps.inventory.models import InventoryItem, StockMovement
        from apps.menu.models import MenuItem
        from apps.orders.models import InvoiceRefund

        tenant = getattr(request, "tenant", None)
        if not tenant:
            raise ValidationError({"tenant": "Active tenant context required."})

        def _csv_bytes(headers: list[str], rows: list[list[Any]]) -> bytes:
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(headers)
            for r in rows:
                writer.writerow(r)
            return buf.getvalue().encode("utf-8")

        branches_rows = [
            [
                str(b.id),
                b.name,
                getattr(b, "city", getattr(b, "address", "")),
                getattr(b, "venue_profile", ""),
                str(b.is_active),
            ]
            for b in Branch.objects.filter(tenant=tenant).order_by("created_at")
        ]
        menu_rows = [
            [
                str(m.id),
                m.name,
                m.name_ta,
                m.category.name if m.category else "",
                m.food_type,
                str(m.base_price_paise),
                str(m.is_active),
            ]
            for m in MenuItem.objects.filter(tenant=tenant)
            .select_related("category")
            .order_by("name")
        ]
        order_rows = [
            [
                str(o.id),
                o.order_number,
                str(o.branch_id),
                o.order_workflow,
                o.source,
                o.status,
                o.payment_status,
                o.placed_at.isoformat() if o.placed_at else "",
            ]
            for o in Order.objects.filter(tenant=tenant).order_by("-placed_at")[:5000]
        ]
        invoice_rows = [
            [
                str(inv.id),
                inv.invoice_number,
                str(inv.branch_id),
                str(inv.subtotal_paise),
                str(inv.discount_paise),
                str(inv.total_paise),
                inv.payment_method,
                inv.settled_at.isoformat() if inv.settled_at else "",
            ]
            for inv in BillInvoice.objects.filter(tenant=tenant).order_by("-created_at")[:5000]
        ]
        refund_rows = [
            [
                str(r.id),
                r.refund_number,
                r.invoice.invoice_number,
                str(r.amount_paise),
                r.reason_code,
                r.refund_method,
                r.restock_action,
                r.created_at.isoformat(),
            ]
            for r in InvoiceRefund.objects.filter(tenant=tenant)
            .select_related("invoice")
            .order_by("-created_at")[:5000]
        ]
        inv_item_rows = [
            [
                str(it.id),
                it.name,
                it.name_ta,
                it.item_type,
                it.base_unit,
                it.category,
                str(it.reorder_level),
                str(it.par_level),
            ]
            for it in InventoryItem.objects.filter(tenant=tenant).order_by("name")
        ]
        movement_rows = [
            [
                str(mv.sequence_number),
                str(mv.branch_id),
                mv.item.name,
                mv.movement_type,
                str(mv.quantity),
                str(mv.unit_cost_paise),
                str(mv.value_paise),
                mv.reason_code,
                mv.created_at.isoformat(),
            ]
            for mv in StockMovement.objects.filter(tenant=tenant)
            .select_related("item")
            .order_by("-sequence_number")[:10000]
        ]
        customer_rows = [
            [
                str(c.id),
                c.name,
                c.phone,
                c.email,
                c.dietary_preference,
                str(c.visit_count),
                str(c.total_spend_paise),
            ]
            for c in Customer.objects.filter(tenant=tenant).order_by("-last_visit_at")
        ]

        csv_files: dict[str, bytes] = {
            "branches.csv": _csv_bytes(
                ["id", "name", "city", "venue_profile", "is_active"], branches_rows
            ),
            "menu_items.csv": _csv_bytes(
                [
                    "id",
                    "name",
                    "name_ta",
                    "category",
                    "food_type",
                    "base_price_paise",
                    "is_active",
                ],
                menu_rows,
            ),
            "orders.csv": _csv_bytes(
                [
                    "id",
                    "order_number",
                    "branch_id",
                    "workflow",
                    "source",
                    "status",
                    "payment_status",
                    "placed_at",
                ],
                order_rows,
            ),
            "invoices.csv": _csv_bytes(
                [
                    "id",
                    "invoice_number",
                    "branch_id",
                    "subtotal_paise",
                    "discount_paise",
                    "total_paise",
                    "payment_method",
                    "settled_at",
                ],
                invoice_rows,
            ),
            "refunds.csv": _csv_bytes(
                [
                    "id",
                    "refund_number",
                    "invoice_number",
                    "amount_paise",
                    "reason_code",
                    "refund_method",
                    "restock_action",
                    "created_at",
                ],
                refund_rows,
            ),
            "inventory_items.csv": _csv_bytes(
                [
                    "id",
                    "name",
                    "name_ta",
                    "item_type",
                    "base_unit",
                    "category",
                    "reorder_level",
                    "par_level",
                ],
                inv_item_rows,
            ),
            "stock_movements.csv": _csv_bytes(
                [
                    "sequence_number",
                    "branch_id",
                    "item_name",
                    "movement_type",
                    "quantity",
                    "unit_cost_paise",
                    "value_paise",
                    "reason_code",
                    "created_at",
                ],
                movement_rows,
            ),
            "customers.csv": _csv_bytes(
                [
                    "id",
                    "name",
                    "phone",
                    "email",
                    "dietary_preference",
                    "visit_count",
                    "total_spend_paise",
                ],
                customer_rows,
            ),
        }

        zip_buf = io.BytesIO()
        with zipfile.ZipFile(zip_buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            files_manifest: dict[str, dict[str, Any]] = {}
            for fname, raw_bytes in csv_files.items():
                zf.writestr(fname, raw_bytes)
                files_manifest[fname] = {
                    "sha256": hashlib.sha256(raw_bytes).hexdigest(),
                    "bytes": len(raw_bytes),
                }

            manifest = {
                "tenant_id": str(tenant.id),
                "tenant_slug": tenant.slug,
                "tenant_name": tenant.name,
                "exported_at": timezone.now().isoformat(),
                "counts": {
                    "branches": len(branches_rows),
                    "menu_items": len(menu_rows),
                    "orders": len(order_rows),
                    "invoices": len(invoice_rows),
                    "refunds": len(refund_rows),
                    "inventory_items": len(inv_item_rows),
                    "stock_movements": len(movement_rows),
                    "customers": len(customer_rows),
                },
                "files": files_manifest,
            }
            zf.writestr("manifest.json", json.dumps(manifest, indent=2).encode("utf-8"))

        log_audit_event(
            action="tenant.export_data",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            actor=request.user,
            tenant=tenant,
            after_state={"counts": manifest["counts"]},
            request=request,
        )

        resp = HttpResponse(zip_buf.getvalue(), content_type="application/zip")
        resp["Content-Disposition"] = f'attachment; filename="servemyfood-export-{tenant.slug}.zip"'
        return resp


class OrderFeedbackViewSet(viewsets.ReadOnlyModelViewSet):
    """Stage D3: Owner & Branch Manager private feedback inbox, moderation, and CSV export."""

    serializer_class = OrderFeedbackSerializer
    permission_classes = [IsAuthenticated]

    def _require_owner_or_manager(self, request: Request) -> None:
        m = Membership.objects.filter(
            tenant=getattr(request, "tenant", None),
            user_id=request.user.pk,
            is_active=True,
        ).first()
        if not m or m.role not in ("OWNER", "BRANCH_MANAGER"):
            raise PermissionDenied("Only Owners and Branch Managers can access guest feedback.")

    def get_queryset(self):
        self._require_owner_or_manager(self.request)
        tenant = getattr(self.request, "tenant", None)
        if not tenant:
            return OrderFeedback.objects.none()
        qs = OrderFeedback.objects.filter(tenant=tenant).select_related("order", "branch")
        branch_id = self.request.query_params.get("branch_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        min_rating = self.request.query_params.get("rating")
        if min_rating:
            qs = qs.filter(food_rating=int(min_rating))
        if self.request.query_params.get("unanswered") == "true":
            qs = qs.filter(is_resolved=False)
        return qs

    @action(detail=True, methods=["post"], url_path="moderate")
    def moderate(self, request: Request, pk: str | None = None) -> Response:
        self._require_owner_or_manager(request)
        fb = self.get_object()
        if "is_hidden" in request.data:
            fb.is_hidden = bool(request.data["is_hidden"])
        if "is_resolved" in request.data:
            fb.is_resolved = bool(request.data["is_resolved"])
        if "owner_note" in request.data:
            fb.owner_note = str(request.data["owner_note"] or "")[:500]
        fb.save()
        return Response(OrderFeedbackSerializer(fb).data)

    @action(detail=False, methods=["get"], url_path="export-csv")
    def export_csv(self, request: Request) -> Any:
        import csv
        import io

        from django.http import HttpResponse

        self._require_owner_or_manager(request)
        qs = self.get_queryset()

        def _safe(val: Any) -> str:
            s = str(val or "")
            return f"'{s}" if s[:1] in ("=", "+", "-", "@") else s

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "Order",
                "Branch",
                "Food Rating",
                "Service Rating",
                "Type",
                "Comment",
                "Resolved",
                "Created At",
            ]
        )
        for fb in qs:
            writer.writerow(
                [
                    _safe(fb.order.order_number),
                    _safe(fb.branch.name),
                    fb.food_rating,
                    fb.service_rating,
                    _safe(fb.suggestion_type),
                    _safe(fb.comment),
                    fb.is_resolved,
                    fb.created_at.isoformat(),
                ]
            )
        resp = HttpResponse(buf.getvalue(), content_type="text/csv")
        resp["Content-Disposition"] = 'attachment; filename="guest-feedback.csv"'
        return resp


FOOD_SERVICE_ROLES = {"OWNER", "BRANCH_MANAGER", "CASHIER", "WAITER", "KITCHEN"}


def _resolve_event_branch(
    request: Request, explicit_branch_id: str | None = None, *, body_ref: bool = False
) -> tuple[Any, Any, Branch]:
    """Validate food-service membership and resolve accessible branch cleanly."""
    if getattr(request.user, "is_platform_admin", False):
        raise PermissionDenied("Platform admins cannot access restaurant event streams.")
    tenant = getattr(request, "tenant", None)
    membership = getattr(request, "membership", None)
    role = getattr(membership, "role", "")
    if not tenant or not membership or role not in FOOD_SERVICE_ROLES:
        raise PermissionDenied("Your role does not have access to branch sound events.")

    branch_id = (
        explicit_branch_id
        or request.query_params.get("branch_id")
        or request.headers.get("X-Branch-ID")
    )
    if branch_id:
        try:
            uuid.UUID(str(branch_id))
        except (ValueError, TypeError):
            if body_ref:
                raise BusinessRuleError(
                    "INVALID_REFERENCE", "Invalid branch reference.", status_code=400
                ) from None
            raise NotFound("Branch not found.") from None
        branch = Branch.objects.filter(tenant=tenant, id=branch_id, is_active=True).first()
        if not branch:
            if body_ref:
                raise BusinessRuleError(
                    "INVALID_REFERENCE", "Invalid branch reference.", status_code=400
                ) from None
            raise NotFound("Branch not found.")
        if (
            role != "OWNER"
            and membership.branches.exists()
            and not membership.branches.filter(id=branch.id).exists()
        ):
            if body_ref:
                raise BusinessRuleError(
                    "INVALID_REFERENCE", "Invalid branch reference.", status_code=400
                ) from None
            raise NotFound("Branch not found.")
        return tenant, membership, branch

    branch_qs = Branch.objects.filter(tenant=tenant, is_active=True)
    if role != "OWNER" and membership.branches.exists():
        branch_qs = branch_qs.filter(id__in=membership.branches.values_list("id", flat=True))
    branch = branch_qs.order_by("name").first()
    if not branch:
        raise NotFound("No active branch found.")
    return tenant, membership, branch


class BranchEventFeedView(APIView):
    """Stage 3: GET /api/v1/events/?since=<seq> returning role-filtered, zero-PII notification events."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        responses={
            200: inline_serializer(
                name="BranchEventFeedResponse",
                fields={
                    "branch_id": serializers.CharField(),
                    "latest_seq": serializers.IntegerField(),
                    "server_time": serializers.CharField(),
                    "events": serializers.ListField(child=serializers.DictField()),
                },
            ),
            403: OpenApiResponse(description="Role not permitted"),
            404: OpenApiResponse(description="Branch not found"),
        }
    )
    def get(self, request: Request) -> Response:
        tenant, membership, branch = _resolve_event_branch(request)
        role = membership.role
        raw_since = request.query_params.get("since", "0")
        try:
            since_seq = max(0, int(raw_since))
        except (ValueError, TypeError):
            since_seq = 0

        now = timezone.now()
        # Check for overdue kitchen tickets (20 min – 4 hours old) without an alert in the last 120s
        if role in {"KITCHEN", "BRANCH_MANAGER", "OWNER"}:
            cutoff = now - timedelta(minutes=20)
            max_age_cutoff = now - timedelta(hours=4)
            two_min_ago = now - timedelta(seconds=120)
            recent_late_subq = BranchNotificationEvent.objects.filter(
                tenant=tenant,
                branch=branch,
                event_type="ticket_late",
                created_at__gte=two_min_ago,
                order_id=OuterRef("pk"),
            )
            late_orders = list(
                Order.objects.filter(
                    tenant=tenant,
                    branch=branch,
                    status__in=[OrderStatus.PLACED, OrderStatus.PREPARING],
                    placed_at__lte=cutoff,
                    placed_at__gte=max_age_cutoff,
                )
                .filter(~Exists(recent_late_subq))
                .select_related("table_session__table")
                .only(
                    "id",
                    "branch",
                    "order_number",
                    "order_workflow",
                    "token_number",
                    "placed_at",
                    "table_session__table__label",
                )[:5]
            )
            for lo in late_orders:
                elapsed = int((now - lo.placed_at).total_seconds() // 60)
                t_label = (
                    f"Token {lo.token_number}"
                    if lo.token_number is not None
                    else (
                        lo.table_session.table.label
                        if lo.table_session and lo.table_session.table
                        else lo.order_number
                    )
                )
                record_branch_notification_event(
                    branch=branch,
                    event_type="ticket_late",
                    order=lo,
                    target_label=t_label,
                    token_number=lo.token_number,
                    elapsed_minutes=elapsed,
                )

        if since_seq == 0:
            # Return the most recent 50 events (in ascending seq order) so initial
            # dashboard polls jump straight to the true latest_seq instead of replaying
            # historical pages of old events from seq 1..50, 51..100, etc.
            recent_events = list(
                BranchNotificationEvent.objects.filter(
                    tenant=tenant,
                    branch=branch,
                ).order_by("-seq")[:50]
            )
            recent_events.reverse()
        else:
            recent_events = list(
                BranchNotificationEvent.objects.filter(
                    tenant=tenant,
                    branch=branch,
                    seq__gt=since_seq,
                ).order_by("seq")[:50]
            )

        latest_seq = recent_events[-1].seq if recent_events else since_seq
        filtered: list[dict[str, Any]] = []
        for ev in recent_events:
            roles_list = ev.target_roles or []
            if role not in roles_list:
                continue
            payload = ev.payload or {}
            filtered.append(
                {
                    "seq": ev.seq,
                    "event_id": str(ev.id),
                    "event_type": ev.event_type,
                    "order_id": payload.get("order_id"),
                    "service_request_id": payload.get("service_request_id"),
                    "target_label": ev.target_label,
                    "token_number": ev.token_number,
                    "dishes": payload.get("dishes", []),
                    "total_items": payload.get("total_items", 0),
                    "request_type": payload.get("request_type", ""),
                    "is_recall": bool(payload.get("is_recall", False)),
                    "elapsed_minutes": payload.get("elapsed_minutes"),
                    "created_at": ev.created_at.isoformat(),
                }
            )

        return Response(
            {
                "branch_id": str(branch.id),
                "latest_seq": latest_seq,
                "server_time": now.isoformat(),
                "events": filtered,
            },
            status=status.HTTP_200_OK,
        )


class BranchSoundDefaultsView(APIView):
    """Stage 3: GET (staff) & PATCH (OWNER / BRANCH_MANAGER only) branch-wide sound defaults."""

    permission_classes = [IsAuthenticated]

    def _merged_defaults(self, branch: Branch) -> dict[str, Any]:
        caps = BranchCapabilities.objects.filter(tenant=branch.tenant, branch=branch).first()
        saved = dict(getattr(caps, "sound_defaults", None) or {})
        merged_events = {**DEFAULT_BRANCH_SOUND_SETTINGS["events"]}
        for k, v in (saved.get("events") or {}).items():
            if k in merged_events and isinstance(v, dict):
                merged_events[k] = {**merged_events[k], **v}
        return {
            "branch_id": str(branch.id),
            "voice_language": saved.get(
                "voice_language", DEFAULT_BRANCH_SOUND_SETTINGS["voice_language"]
            ),
            "dish_announcement_level": saved.get(
                "dish_announcement_level", DEFAULT_BRANCH_SOUND_SETTINGS["dish_announcement_level"]
            ),
            "speech_rate": saved.get("speech_rate", DEFAULT_BRANCH_SOUND_SETTINGS["speech_rate"]),
            "events": merged_events,
        }

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        _tenant, _membership, branch = _resolve_event_branch(request)
        return Response(self._merged_defaults(branch), status=status.HTTP_200_OK)

    @extend_schema(responses={200: serializers.DictField()})
    def patch(self, request: Request) -> Response:
        raw_body_branch = request.data.get("branch_id")
        tenant, membership, branch = _resolve_event_branch(
            request,
            explicit_branch_id=str(raw_body_branch) if raw_body_branch is not None else None,
            body_ref=(raw_body_branch is not None),
        )
        if membership.role not in {"OWNER", "BRANCH_MANAGER"}:
            raise PermissionDenied(
                "Only Owners and Branch Managers can update branch sound defaults."
            )

        caps, _created = BranchCapabilities.objects.get_or_create(tenant=tenant, branch=branch)
        before_state = dict(caps.sound_defaults or {})
        current = self._merged_defaults(branch)
        allowed_langs = {"EN", "TA", "AUTO"}
        allowed_levels = {"OFF", "SUMMARY", "FULL"}

        vlang = str(request.data.get("voice_language", current["voice_language"])).upper()
        if vlang not in allowed_langs:
            raise BusinessRuleError("INVALID_VALUE", "Invalid voice_language.", status_code=400)

        level = str(
            request.data.get("dish_announcement_level", current["dish_announcement_level"])
        ).upper()
        if level not in allowed_levels:
            raise BusinessRuleError(
                "INVALID_VALUE", "Invalid dish_announcement_level.", status_code=400
            )

        try:
            rate_dec = Decimal(str(request.data.get("speech_rate", current["speech_rate"])))
        except (InvalidOperation, ValueError, TypeError):
            raise BusinessRuleError(
                "INVALID_VALUE", "Invalid speech_rate.", status_code=400
            ) from None
        clamped_dec = max(Decimal("0.7"), min(Decimal("1.4"), rate_dec.quantize(Decimal("0.01"))))
        rate = json.loads(str(clamped_dec))

        next_events = dict(current["events"])
        incoming_events = request.data.get("events")
        if isinstance(incoming_events, dict):
            for k, v in incoming_events.items():
                if k in next_events and isinstance(v, dict):
                    updated_entry = dict(next_events[k])
                    if "chime" in v:
                        updated_entry["chime"] = bool(v["chime"])
                    if "voice" in v:
                        updated_entry["voice"] = bool(v["voice"])
                    if "nag" in v:
                        updated_entry["nag"] = bool(v["nag"])
                    if "repeat_seconds" in v:
                        updated_entry["repeat_seconds"] = max(0, min(600, int(v["repeat_seconds"])))
                    next_events[k] = updated_entry

        next_defaults = {
            "voice_language": vlang,
            "dish_announcement_level": level,
            "speech_rate": rate,
            "events": next_events,
        }
        caps.sound_defaults = next_defaults
        caps.save(update_fields=["sound_defaults"])

        log_audit_event(
            action="branch.sound_defaults.updated",
            entity_type="BranchCapabilities",
            entity_id=str(caps.id),
            actor=request.user,
            tenant=tenant,
            before_state=before_state,
            after_state=next_defaults,
            request=request,
        )
        return Response({"branch_id": str(branch.id), **next_defaults}, status=status.HTTP_200_OK)


class WaiterActivityView(APIView):
    """Live view of each waiter/staff member's active tables and today's order counts."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        memberships = list(
            Membership.objects.filter(tenant=tenant, is_active=True)
            .select_related("user")
            .order_by("user__full_name", "user__email")
        )

        open_sessions = list(
            TableSession.objects.filter(tenant=tenant, status="OPEN")
            .select_related("table", "table__assigned_waiter", "opened_by")
            .prefetch_related("orders")
        )

        import zoneinfo

        tz_name = getattr(tenant, "timezone", None) or "Asia/Kolkata"
        try:
            tz = zoneinfo.ZoneInfo(tz_name)
        except Exception:
            tz = zoneinfo.ZoneInfo("Asia/Kolkata")
        today = timezone.now().astimezone(tz).date()
        today_orders = list(
            Order.objects.filter(tenant=tenant, placed_at__date=today)
            .exclude(status=OrderStatus.CANCELLED)
            .values("placed_by_id", "total_paise")
        )

        today_counts: dict[str, int] = {}
        today_sales: dict[str, int] = {}
        for row in today_orders:
            pid = row.get("placed_by_id")
            if pid:
                key = str(pid)
                today_counts[key] = today_counts.get(key, 0) + 1
                today_sales[key] = today_sales.get(key, 0) + int(row.get("total_paise") or 0)

        active_by_waiter: dict[str, list[dict[str, Any]]] = {}
        for sess in open_sessions:
            waiter_ids: set[str] = set()
            if sess.opened_by_id:
                waiter_ids.add(str(sess.opened_by_id))
            if sess.table and getattr(sess.table, "assigned_waiter_id", None):
                waiter_ids.add(str(sess.table.assigned_waiter_id))
            for ord_obj in sess.orders.all():
                if ord_obj.placed_by_id and ord_obj.status != OrderStatus.CANCELLED:
                    waiter_ids.add(str(ord_obj.placed_by_id))
            table_info = {
                "session_id": str(sess.id),
                "table_label": sess.table.label if sess.table else sess.session_code,
                "guest_count": sess.guest_count,
                "opened_at": sess.opened_at.isoformat() if sess.opened_at else None,
            }
            for wid in waiter_ids:
                active_by_waiter.setdefault(wid, []).append(table_info)

        results: list[dict[str, Any]] = []
        for m in memberships:
            mid = str(m.id)
            active_tables = active_by_waiter.get(mid, [])
            role_upper = str(m.role or "").upper()
            # Include all WAITER/CAPTAIN staff, plus any other staff actively handling tables/orders today
            if (
                role_upper not in ("WAITER", "CAPTAIN", "STAFF", "MANAGER", "BRANCH_MANAGER", "OWNER")
                and not active_tables
                and today_counts.get(mid, 0) == 0
            ):
                continue
            display_name = (
                (m.user.full_name or "").strip() or (m.user.email or "").split("@")[0] or "Staff"
            )
            results.append(
                {
                    "membership_id": mid,
                    "name": display_name,
                    "role": m.role,
                    "active_tables_count": len(active_tables),
                    "active_tables": active_tables,
                    "today_orders_count": today_counts.get(mid, 0),
                    "today_sales_paise": today_sales.get(mid, 0),
                }
            )

        results.sort(
            key=lambda r: (-r["active_tables_count"], -r["today_orders_count"], r["name"].lower())
        )
        return Response({"waiters": results}, status=status.HTTP_200_OK)


class DailyClosingWhatsAppView(APIView):
    """Build and optionally send today's Owner Daily Closing Summary via WhatsApp."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        from django.db.models import Count, Sum
        from apps.orders.whatsapp_service import is_whatsapp_configured, normalize_whatsapp_phone, send_whatsapp_text

        tenant = getattr(request, "tenant", None)
        membership = getattr(request, "membership", None)
        role = str(getattr(membership, "role", "") or "").upper()
        if not tenant or role not in {"OWNER", "BRANCH_MANAGER"}:
            raise PermissionDenied("Only Owners and Branch Managers can send closing summaries.")

        branch_id = request.data.get("branch_id") or request.headers.get("X-Branch-ID")
        today = timezone.localdate()

        inv_qs = BillInvoice.objects.filter(
            tenant=tenant,
            is_settled=True,
            created_at__date=today,
        )
        ord_qs = Order.objects.filter(tenant=tenant, placed_at__date=today)
        if branch_id:
            inv_qs = inv_qs.filter(branch_id=branch_id)
            ord_qs = ord_qs.filter(branch_id=branch_id)

        totals = inv_qs.aggregate(
            total_paise=Sum("total_paise"),
            bill_count=Count("id"),
        )
        total_paise = int(totals.get("total_paise") or 0)
        bill_count = int(totals.get("bill_count") or 0)

        method_rows = inv_qs.values("payment_method").annotate(amt=Sum("total_paise"))
        method_map = {str(r["payment_method"] or "CASH").upper(): int(r["amt"] or 0) for r in method_rows}
        cash_paise = method_map.get("CASH", 0)
        upi_paise = method_map.get("UPI", 0)
        card_paise = method_map.get("CARD", 0)

        unpaid_count = ord_qs.exclude(
            status__in=[OrderStatus.CANCELLED, OrderStatus.COMPLETED]
        ).exclude(payment_status=OrderPaymentStatus.PAID).count()
        cancelled_count = ord_qs.filter(status=OrderStatus.CANCELLED).count()

        top_items = (
            OrderItem.objects.filter(order__in=ord_qs.exclude(status=OrderStatus.CANCELLED))
            .values("item_name")
            .annotate(qty=Sum("quantity"))
            .order_by("-qty")[:3]
        )
        top_lines = [
            f"  {idx + 1}. {it['item_name']} ({int(it['qty'] or 0)})"
            for idx, it in enumerate(top_items)
        ]

        venue_name = getattr(tenant, "name", None) or "ServeMyFood"
        summary_lines = [
            f"📊 *{venue_name} — Daily Closing ({today.strftime('%d %b %Y')})*",
            f"💰 Total Sales: ₹{total_paise / 100:,.2f} ({bill_count} bills)",
            f"💵 Cash: ₹{cash_paise / 100:,.2f} | 📱 UPI: ₹{upi_paise / 100:,.2f} | 💳 Card: ₹{card_paise / 100:,.2f}",
            f"⏳ Unpaid/Open: {unpaid_count} | ❌ Cancelled: {cancelled_count}",
        ]
        if top_lines:
            summary_lines.append("🔥 *Top Dishes:*")
            summary_lines.extend(top_lines)
        summary_text = "\n".join(summary_lines)

        raw_phone = str(request.data.get("phone") or "").strip()
        whatsapp_sent = False
        whatsapp_url = ""
        if raw_phone:
            digits = normalize_whatsapp_phone(raw_phone)
            from urllib.parse import quote
            whatsapp_url = f"https://wa.me/{digits}?text={quote(summary_text)}"
            if is_whatsapp_configured():
                res = send_whatsapp_text(phone=raw_phone, message=summary_text)
                whatsapp_sent = bool(res.get("sent"))

        return Response(
            {
                "summary_text": summary_text,
                "whatsapp_sent": whatsapp_sent,
                "whatsapp_url": whatsapp_url,
                "total_paise": total_paise,
                "bill_count": bill_count,
            },
            status=status.HTTP_200_OK,
        )
