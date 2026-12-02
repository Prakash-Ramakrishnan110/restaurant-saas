from datetime import timedelta
from typing import Any

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.core.context import get_current_tenant
from apps.rbac.permissions import BaseTenantPermission
from apps.subscriptions.constants import (
    BILLING_CYCLE_DAYS,
    BillingCycle,
    SubscriptionStatus,
)
from apps.subscriptions.models import (
    Plan,
    PlanChangeRequest,
    PlanRequestStatus,
    Subscription,
)
from apps.subscriptions.services import get_tenant_entitlements_summary


def _clamp_discount(raw: Any, default: int = 0) -> int:
    try:
        val = int(raw)
    except (TypeError, ValueError):
        val = default
    return max(0, min(80, val))


def _serialize_plan(plan: Plan) -> dict[str, Any]:
    return {
        "id": str(plan.id),
        "name": plan.name,
        "slug": plan.slug,
        "price_paise": plan.price_paise,
        "quarterly_discount_percent": plan.quarterly_discount_percent,
        "yearly_discount_percent": plan.yearly_discount_percent,
        "quarterly_price_paise": plan.cycle_price_paise(BillingCycle.QUARTERLY),
        "yearly_price_paise": plan.cycle_price_paise(BillingCycle.YEARLY),
        "is_custom": plan.is_custom,
        "entitlements": plan.entitlements,
        "is_active": plan.is_active,
    }


def _serialize_plan_request(req_obj: PlanChangeRequest) -> dict[str, Any]:
    sub = getattr(req_obj.tenant, "subscription", None)
    current_plan_name = sub.plan.name if sub and sub.plan else "Free Trial"
    current_status = sub.status if sub else "NONE"
    current_cycle = sub.billing_cycle if sub else BillingCycle.MONTHLY
    return {
        "id": str(req_obj.id),
        "tenant_id": str(req_obj.tenant_id),
        "tenant_name": req_obj.tenant.name,
        "tenant_slug": req_obj.tenant.slug,
        "current_plan_name": current_plan_name,
        "current_status": current_status,
        "current_billing_cycle": current_cycle,
        "current_starts_at": sub.starts_at.isoformat() if sub and sub.starts_at else None,
        "current_ends_at": sub.ends_at.isoformat() if sub and sub.ends_at else None,
        "requested_plan_id": str(req_obj.requested_plan_id),
        "requested_plan_name": req_obj.requested_plan.name,
        "is_custom": req_obj.requested_plan.is_custom,
        "billing_cycle": req_obj.billing_cycle,
        "quoted_price_paise": req_obj.quoted_price_paise,
        "note": req_obj.note,
        "status": req_obj.status,
        "requested_by_name": (
            req_obj.requested_by.full_name or req_obj.requested_by.email
            if req_obj.requested_by
            else ""
        ),
        "reviewed_by_name": (
            req_obj.reviewed_by.full_name or req_obj.reviewed_by.email
            if req_obj.reviewed_by
            else ""
        ),
        "reviewed_at": req_obj.reviewed_at.isoformat() if req_obj.reviewed_at else None,
        "created_at": req_obj.created_at.isoformat(),
    }


class PlanListView(APIView):
    """View all active subscription plans, pricing, and limits."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        responses={200: OpenApiTypes.OBJECT},
        summary="List all subscription plans",
        description="Returns list of available SaaS plans, pricing in paise, and entitlement limits.",
    )
    def get(self, request: Request) -> Response:
        is_admin = bool(getattr(request.user, "is_platform_admin", False))
        plans_qs = Plan.objects.filter(is_active=True)
        if not is_admin:
            tenant = getattr(request, "tenant", None) or get_current_tenant()
            current_plan_id = None
            if tenant:
                sub = Subscription.objects.filter(tenant_id=tenant.id).only("plan_id").first()
                if sub:
                    current_plan_id = sub.plan_id
            if current_plan_id:
                plans_qs = plans_qs.filter(Q(is_custom=False) | Q(id=current_plan_id))
            else:
                plans_qs = plans_qs.filter(is_custom=False)
        plans = plans_qs.order_by("is_custom", "price_paise")
        return Response([_serialize_plan(p) for p in plans], status=status.HTTP_200_OK)

    @extend_schema(
        summary="Create subscription plan",
        description="Platform admin only: create a new subscription plan with pricing and entitlements.",
    )
    def post(self, request: Request) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only platform administrators can create plans.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        name = str(request.data.get("name", "")).strip()
        slug = str(request.data.get("slug", "")).strip()
        price_paise = request.data.get("price_paise", 0)
        quarterly_discount_percent = _clamp_discount(
            request.data.get("quarterly_discount_percent"), default=10
        )
        yearly_discount_percent = _clamp_discount(
            request.data.get("yearly_discount_percent"), default=20
        )
        is_custom = bool(request.data.get("is_custom", False))
        entitlements = request.data.get("entitlements", {})
        is_active = request.data.get("is_active", True)

        if not name:
            return Response(
                {"error": {"code": "VALIDATION_ERROR", "message": "Plan name is required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from django.utils.text import slugify

        if not slug:
            slug = slugify(name)

        if Plan.objects.filter(slug=slug).exists():
            return Response(
                {
                    "error": {
                        "code": "DUPLICATE_SLUG",
                        "message": f"A plan with slug '{slug}' already exists.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        plan = Plan.objects.create(
            name=name,
            slug=slug,
            price_paise=int(price_paise),
            quarterly_discount_percent=quarterly_discount_percent,
            yearly_discount_percent=yearly_discount_percent,
            is_custom=is_custom,
            entitlements=entitlements,
            is_active=bool(is_active),
        )

        return Response(_serialize_plan(plan), status=status.HTTP_201_CREATED)


class PlanDetailView(APIView):
    """View, update or toggle individual subscription plans."""

    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, pk: str) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only platform administrators can update plans.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            plan = Plan.objects.get(id=pk)
        except Plan.DoesNotExist:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Plan not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )

        if "name" in request.data:
            plan.name = str(request.data["name"]).strip()
        if "price_paise" in request.data:
            plan.price_paise = int(request.data["price_paise"])
        if "quarterly_discount_percent" in request.data:
            plan.quarterly_discount_percent = _clamp_discount(
                request.data["quarterly_discount_percent"], default=10
            )
        if "yearly_discount_percent" in request.data:
            plan.yearly_discount_percent = _clamp_discount(
                request.data["yearly_discount_percent"], default=20
            )
        if "is_custom" in request.data:
            plan.is_custom = bool(request.data["is_custom"])
        if "entitlements" in request.data:
            plan.entitlements = request.data["entitlements"]
        if "is_active" in request.data:
            plan.is_active = bool(request.data["is_active"])

        plan.save()

        return Response(_serialize_plan(plan), status=status.HTTP_200_OK)

    def delete(self, request: Request, pk: str) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only platform administrators can delete plans.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            plan = Plan.objects.get(id=pk)
        except Plan.DoesNotExist:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Plan not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )

        assigned_count = Subscription.objects.filter(plan=plan).count()
        if assigned_count > 0:
            return Response(
                {
                    "error": {
                        "code": "PLAN_IN_USE",
                        "message": (
                            f"Cannot delete '{plan.name}' because {assigned_count} customer(s) "
                            "are currently assigned to it. Move them to another plan first."
                        ),
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        plan.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class EntitlementsView(APIView):
    """View current subscription plan, operational limits, feature flags, and active usage."""

    permission_classes = [BaseTenantPermission]

    @extend_schema(
        responses={200: OpenApiTypes.OBJECT},
        summary="Get tenant subscription entitlements and usage",
        description="Returns plan name, subscription status, numeric limits with remaining headroom, and feature flags.",
    )
    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        summary = get_tenant_entitlements_summary(tenant)
        return Response(summary, status=status.HTTP_200_OK)


class PlanChangeRequestCreateView(APIView):
    """Submit a plan upgrade or renewal request for Super Admin activation."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        actor = request.user if isinstance(request.user, User) else None
        if actor is None:
            return Response(
                {"error": {"code": "UNAUTHORIZED", "message": "Authentication required."}},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if not getattr(actor, "is_platform_admin", False):
            has_membership = actor.memberships.filter(
                tenant=tenant,
                is_active=True,
            ).exists()
            if not has_membership:
                return Response(
                    {
                        "error": {
                            "code": "FORBIDDEN",
                            "message": "You do not have access to this restaurant.",
                        }
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

        plan_id = request.data.get("plan_id")
        if not plan_id:
            return Response(
                {"error": {"code": "VALIDATION_ERROR", "message": "plan_id is required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        plan = Plan.objects.filter(id=plan_id, is_active=True).first()
        if not plan:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Selected plan not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )

        billing_cycle = str(request.data.get("billing_cycle", BillingCycle.MONTHLY)).upper()
        if billing_cycle not in {BillingCycle.MONTHLY, BillingCycle.QUARTERLY, BillingCycle.YEARLY}:
            return Response(
                {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "billing_cycle must be MONTHLY, QUARTERLY, or YEARLY.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        quoted_price_paise = plan.cycle_price_paise(billing_cycle)
        note = str(request.data.get("note", "")).strip()[:500]

        with transaction.atomic():
            pending = (
                PlanChangeRequest.objects.select_for_update()
                .filter(tenant=tenant, status=PlanRequestStatus.PENDING)
                .first()
            )
            if pending:
                pending.requested_plan = plan
                pending.billing_cycle = billing_cycle
                pending.quoted_price_paise = quoted_price_paise
                pending.note = note
                pending.requested_by = actor
                pending.save()
                req_obj = pending
            else:
                req_obj = PlanChangeRequest.objects.create(
                    tenant=tenant,
                    requested_plan=plan,
                    billing_cycle=billing_cycle,
                    quoted_price_paise=quoted_price_paise,
                    note=note,
                    requested_by=actor,
                )

        req_obj = PlanChangeRequest.objects.select_related(
            "tenant",
            "requested_plan",
            "requested_by",
            "reviewed_by",
            "tenant__subscription__plan",
        ).get(id=req_obj.id)
        return Response(_serialize_plan_request(req_obj), status=status.HTTP_201_CREATED)


class AdminPlanRequestListView(APIView):
    """Super Admin inbox for tenant plan upgrade and renewal requests."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only platform administrators can view plan requests.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        qs = PlanChangeRequest.objects.select_related(
            "tenant",
            "requested_plan",
            "requested_by",
            "reviewed_by",
            "tenant__subscription__plan",
        ).all()[:50]
        return Response([_serialize_plan_request(item) for item in qs], status=status.HTTP_200_OK)


class AdminPlanRequestApproveView(APIView):
    """Approve and immediately activate a tenant's requested plan and billing cycle."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request, pk: str) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only platform administrators can approve plan requests.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            req_obj = (
                PlanChangeRequest.objects.select_for_update()
                .select_related("tenant", "requested_plan")
                .filter(id=pk)
                .first()
            )
            if not req_obj:
                return Response(
                    {"error": {"code": "NOT_FOUND", "message": "Plan request not found."}},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if req_obj.status != PlanRequestStatus.PENDING:
                return Response(
                    {
                        "error": {
                            "code": "ALREADY_PROCESSED",
                            "message": f"Request is already {req_obj.status.lower()}.",
                        }
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            now = timezone.now()
            days = BILLING_CYCLE_DAYS.get(req_obj.billing_cycle, 30)
            sub, _ = Subscription.objects.select_for_update().get_or_create(
                tenant=req_obj.tenant,
                defaults={"starts_at": now},
            )
            sub.plan = req_obj.requested_plan
            sub.status = SubscriptionStatus.ACTIVE
            sub.billing_cycle = req_obj.billing_cycle
            sub.starts_at = now
            sub.ends_at = now + timedelta(days=days)
            sub.save()

            req_obj.status = PlanRequestStatus.APPROVED
            req_obj.reviewed_by = request.user if isinstance(request.user, User) else None
            req_obj.reviewed_at = now
            req_obj.save()

        req_obj = PlanChangeRequest.objects.select_related(
            "tenant",
            "requested_plan",
            "requested_by",
            "reviewed_by",
            "tenant__subscription__plan",
        ).get(id=req_obj.id)
        return Response(_serialize_plan_request(req_obj), status=status.HTTP_200_OK)


class AdminPlanRequestRejectView(APIView):
    """Reject a tenant's plan upgrade or renewal request."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request, pk: str) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only platform administrators can reject plan requests.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            req_obj = PlanChangeRequest.objects.select_for_update().filter(id=pk).first()
            if not req_obj:
                return Response(
                    {"error": {"code": "NOT_FOUND", "message": "Plan request not found."}},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if req_obj.status != PlanRequestStatus.PENDING:
                return Response(
                    {
                        "error": {
                            "code": "ALREADY_PROCESSED",
                            "message": f"Request is already {req_obj.status.lower()}.",
                        }
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            req_obj.status = PlanRequestStatus.REJECTED
            req_obj.reviewed_by = request.user if isinstance(request.user, User) else None
            req_obj.reviewed_at = timezone.now()
            req_obj.save()

        req_obj = PlanChangeRequest.objects.select_related(
            "tenant",
            "requested_plan",
            "requested_by",
            "reviewed_by",
            "tenant__subscription__plan",
        ).get(id=req_obj.id)
        return Response(_serialize_plan_request(req_obj), status=status.HTTP_200_OK)


class AdminTenantSubscriptionUpdateView(APIView):
    """Super Admin quick-action endpoint to change a tenant's plan, cycle, or validity dates."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request, pk: str) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only platform administrators can update subscriptions.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        from apps.audit.models import AuditLog
        from apps.tenants.models import Tenant

        tenant = Tenant.objects.filter(id=pk).first()
        if not tenant:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Tenant not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )

        plan_id = request.data.get("plan_id")
        plan: Plan | None = None
        if plan_id:
            plan = Plan.objects.filter(id=plan_id, is_active=True).first()
            if not plan:
                return Response(
                    {"error": {"code": "NOT_FOUND", "message": "Selected plan not found."}},
                    status=status.HTTP_404_NOT_FOUND,
                )

        billing_cycle = request.data.get("billing_cycle")
        if billing_cycle is not None:
            billing_cycle = str(billing_cycle).upper()
            if billing_cycle not in {
                BillingCycle.MONTHLY,
                BillingCycle.QUARTERLY,
                BillingCycle.YEARLY,
            }:
                return Response(
                    {
                        "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "billing_cycle must be MONTHLY, QUARTERLY, or YEARLY.",
                        }
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        target_status = str(request.data.get("status", SubscriptionStatus.ACTIVE)).upper()
        if target_status not in {
            SubscriptionStatus.ACTIVE,
            SubscriptionStatus.TRIAL,
            SubscriptionStatus.SUSPENDED,
        }:
            return Response(
                {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "status must be ACTIVE, TRIAL, or SUSPENDED.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_extend_days = request.data.get("extend_days")
        extend_days: int | None = None
        if raw_extend_days is not None and raw_extend_days != "":
            try:
                extend_days = int(raw_extend_days)
            except (TypeError, ValueError):
                return Response(
                    {
                        "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "extend_days must be a valid integer.",
                        }
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if extend_days <= 0 or extend_days > 3650:
                return Response(
                    {
                        "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "extend_days must be between 1 and 3650.",
                        }
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        reason = (
            str(request.data.get("reason", "")).strip()[:300]
            or "Updated from Admin Plans console"
        )
        now = timezone.now()

        with transaction.atomic():
            sub, _ = Subscription.objects.select_for_update().get_or_create(
                tenant=tenant,
                defaults={"starts_at": now},
            )
            if plan is not None:
                sub.plan = plan
            if billing_cycle is not None:
                sub.billing_cycle = billing_cycle
            sub.status = target_status

            if extend_days is not None:
                base_end = sub.ends_at if (sub.ends_at and sub.ends_at > now) else now
                if sub.starts_at is None:
                    sub.starts_at = now
                sub.ends_at = base_end + timedelta(days=extend_days)
            elif plan is not None or billing_cycle is not None:
                cycle_days = BILLING_CYCLE_DAYS.get(sub.billing_cycle, 30)
                sub.starts_at = now
                sub.ends_at = now + timedelta(days=cycle_days)

            sub.save()

            AuditLog.objects.create(
                tenant=tenant,
                actor=request.user if isinstance(request.user, User) else None,
                action="tenant.subscription_updated",
                entity_type="Tenant",
                entity_id=str(tenant.id),
                after_state={
                    "plan_name": sub.plan.name if sub.plan else "Trial",
                    "billing_cycle": sub.billing_cycle,
                    "status": sub.status,
                    "starts_at": sub.starts_at.isoformat() if sub.starts_at else None,
                    "ends_at": sub.ends_at.isoformat() if sub.ends_at else None,
                    "reason": reason,
                },
            )

        return Response(
            {
                "tenant_id": str(tenant.id),
                "plan_id": str(sub.plan_id) if sub.plan_id else None,
                "plan_name": sub.plan.name if sub.plan else "Trial",
                "billing_cycle": sub.billing_cycle,
                "status": sub.status,
                "starts_at": sub.starts_at.isoformat() if sub.starts_at else None,
                "ends_at": sub.ends_at.isoformat() if sub.ends_at else None,
            },
            status=status.HTTP_200_OK,
        )
