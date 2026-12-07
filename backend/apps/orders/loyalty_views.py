import re
import secrets
from typing import Any

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.core.context import get_current_tenant
from apps.orders.models import (
    Customer,
    CustomerStampCard,
    Order,
    OrderPaymentStatus,
    OrderStatus,
    StampProgram,
    StampTransaction,
    StampTransactionType,
)
from apps.rbac.constants import Permission
from apps.rbac.matrix import role_has_permission
from apps.rbac.permissions import BaseTenantPermission
from apps.subscriptions.services import EntitlementLimitReached, get_entitlement
from apps.tenants.models import Tenant


def _generate_card_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    for _ in range(12):
        code = "SMF-" + "".join(secrets.choice(alphabet) for _ in range(6))
        if not CustomerStampCard.unscoped.filter(card_code=code).exists():
            return code
    return "SMF-" + secrets.token_hex(4).upper()


def _serialize_program(program: StampProgram, tenant: Tenant, entitled: bool) -> dict[str, Any]:
    logo = getattr(tenant, "logo", None)
    logo_url = logo.url if logo else ""
    tenant_review_url = str(getattr(tenant, "review_qr_url", "") or "")
    return {
        "tenant_name": tenant.name,
        "tenant_slug": tenant.slug,
        "logo_url": logo_url,
        "entitled": entitled,
        "is_enabled": bool(program.is_enabled and entitled),
        "raw_is_enabled": program.is_enabled,
        "title": program.title,
        "total_stamps": program.total_stamps,
        "reward_1_at": program.reward_1_at,
        "reward_1_title": program.reward_1_title,
        "reward_2_at": program.reward_2_at,
        "reward_2_title": program.reward_2_title,
        "google_review_url": program.google_review_url or tenant_review_url,
        "instagram_url": program.instagram_url,
        "pass_tagline": program.pass_tagline,
    }


def _serialize_card(card: CustomerStampCard, program: StampProgram) -> dict[str, Any]:
    return {
        "id": str(card.id),
        "card_code": card.card_code,
        "customer_id": str(card.customer_id),
        "customer_name": card.customer.name,
        "customer_phone": card.customer.phone,
        "stamps_count": card.stamps_count,
        "total_stamps": program.total_stamps,
        "total_visits": card.total_visits,
        "reward_1_at": program.reward_1_at,
        "reward_1_title": program.reward_1_title,
        "reward_1_claimed": card.reward_1_claimed,
        "reward_2_at": program.reward_2_at,
        "reward_2_title": program.reward_2_title,
        "reward_2_claimed": card.reward_2_claimed,
        "last_stamped_at": card.last_stamped_at.isoformat() if card.last_stamped_at else None,
    }


def _get_or_init_program(tenant: Tenant) -> StampProgram:
    program, _ = StampProgram.unscoped.get_or_create(
        tenant=tenant,
        defaults={
            "google_review_url": str(getattr(tenant, "review_qr_url", "") or ""),
        },
    )
    return program


class StampProgramView(APIView):
    """View or configure the tenant's Digital Loyalty Stamp Card program."""

    permission_classes = [BaseTenantPermission]

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        entitled = bool(get_entitlement(tenant, "loyalty_stamps", False))
        program = _get_or_init_program(tenant)
        return Response(_serialize_program(program, tenant, entitled), status=status.HTTP_200_OK)

    def patch(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        actor = request.user if isinstance(request.user, User) else None
        is_allowed = bool(actor and getattr(actor, "is_platform_admin", False))
        if actor and not is_allowed:
            membership = actor.memberships.filter(tenant=tenant, is_active=True).first()
            is_allowed = bool(
                membership and role_has_permission(membership.role, Permission.BUSINESS_MANAGE)
            )
        if not is_allowed:
            return Response(
                {
                    "error": {
                        "code": "FORBIDDEN",
                        "message": "Only Owner or Branch Manager can edit Loyalty Stamp Card settings.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        entitled = bool(get_entitlement(tenant, "loyalty_stamps", False))
        if not entitled:
            raise EntitlementLimitReached(
                "Digital Loyalty Stamp Card requires a plan with Loyalty Stamps enabled.",
                limit_key="loyalty_stamps",
                limit=0,
                current=1,
            )

        program = _get_or_init_program(tenant)
        data = request.data
        if "is_enabled" in data:
            program.is_enabled = bool(data["is_enabled"])
        if "title" in data and str(data["title"]).strip():
            program.title = str(data["title"]).strip()[:120]
        if "total_stamps" in data:
            program.total_stamps = max(2, min(20, int(data["total_stamps"])))
        if "reward_1_at" in data:
            program.reward_1_at = max(1, min(program.total_stamps, int(data["reward_1_at"])))
        if "reward_1_title" in data:
            program.reward_1_title = str(data["reward_1_title"]).strip()[:120]
        if "reward_2_at" in data:
            program.reward_2_at = max(1, min(program.total_stamps, int(data["reward_2_at"])))
        if "reward_2_title" in data:
            program.reward_2_title = str(data["reward_2_title"]).strip()[:120]
        if "google_review_url" in data:
            program.google_review_url = str(data["google_review_url"] or "").strip()[:500]
        if "instagram_url" in data:
            program.instagram_url = str(data["instagram_url"] or "").strip()[:500]
        if "pass_tagline" in data:
            program.pass_tagline = str(data["pass_tagline"] or "").strip()[:160]
        program.save()

        return Response(_serialize_program(program, tenant, entitled), status=status.HTTP_200_OK)


class StaffStampCardListView(APIView):
    """List or search customer Digital Stamp Cards for staff counter/CRM use."""

    permission_classes = [BaseTenantPermission]

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        program = _get_or_init_program(tenant)
        q = str(request.query_params.get("q", "")).strip()
        qs = CustomerStampCard.objects.select_related("customer").filter(tenant=tenant)
        if q:
            qs = qs.filter(
                Q(card_code__icontains=q)
                | Q(customer__name__icontains=q)
                | Q(customer__phone__icontains=q)
            )
        return Response(
            [_serialize_card(card, program) for card in qs[:50]],
            status=status.HTTP_200_OK,
        )


class StaffStampActionView(APIView):
    """Add +1 stamp or redeem a milestone reward on a customer's Digital Stamp Card."""

    permission_classes = [BaseTenantPermission]

    def post(self, request: Request, card_code: str) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {"error": {"code": "NO_TENANT_CONTEXT", "message": "Active tenant required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        entitled = bool(get_entitlement(tenant, "loyalty_stamps", False))
        if not entitled:
            raise EntitlementLimitReached(
                "Digital Loyalty Stamp Card requires a plan with Loyalty Stamps enabled.",
                limit_key="loyalty_stamps",
                limit=0,
                current=1,
            )

        program = _get_or_init_program(tenant)
        action = str(request.data.get("action", "STAMP")).upper()
        note = str(request.data.get("note", "")).strip()[:160]
        actor = request.user if isinstance(request.user, User) else None

        with transaction.atomic():
            card = (
                CustomerStampCard.objects.select_for_update()
                .select_related("customer")
                .filter(tenant=tenant, card_code=card_code.strip().upper())
                .first()
            )
            if not card:
                return Response(
                    {"error": {"code": "NOT_FOUND", "message": "Stamp card not found."}},
                    status=status.HTTP_404_NOT_FOUND,
                )

            now = timezone.now()
            if action == "STAMP":
                if card.stamps_count >= program.total_stamps:
                    card.stamps_count = 1
                    card.reward_1_claimed = False
                    card.reward_2_claimed = False
                else:
                    card.stamps_count += 1
                card.total_visits += 1
                card.last_stamped_at = now
                card.save()
                StampTransaction.objects.create(
                    tenant=tenant,
                    card=card,
                    action=StampTransactionType.STAMP_ADD,
                    delta=1,
                    staff_user=actor,
                    note=note,
                )
            elif action == "REDEEM_1":
                if card.stamps_count < program.reward_1_at:
                    return Response(
                        {
                            "error": {
                                "code": "NOT_ENOUGH_STAMPS",
                                "message": f"Needs {program.reward_1_at} stamps to redeem.",
                            }
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                card.reward_1_claimed = True
                card.save(update_fields=["reward_1_claimed", "updated_at"])
                StampTransaction.objects.create(
                    tenant=tenant,
                    card=card,
                    action=StampTransactionType.REWARD_1_REDEEM,
                    delta=0,
                    staff_user=actor,
                    note=note or program.reward_1_title,
                )
            elif action == "REDEEM_2":
                if card.stamps_count < program.reward_2_at:
                    return Response(
                        {
                            "error": {
                                "code": "NOT_ENOUGH_STAMPS",
                                "message": f"Needs {program.reward_2_at} stamps to redeem.",
                            }
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                card.stamps_count = 0
                card.reward_1_claimed = False
                card.reward_2_claimed = False
                card.save(
                    update_fields=[
                        "stamps_count",
                        "reward_1_claimed",
                        "reward_2_claimed",
                        "updated_at",
                    ]
                )
                StampTransaction.objects.create(
                    tenant=tenant,
                    card=card,
                    action=StampTransactionType.REWARD_2_REDEEM,
                    delta=-program.reward_2_at,
                    staff_user=actor,
                    note=note or program.reward_2_title,
                )
            else:
                return Response(
                    {
                        "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "action must be STAMP, REDEEM_1, or REDEEM_2.",
                        }
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        return Response(_serialize_card(card, program), status=status.HTTP_200_OK)


class PublicStampProgramView(APIView):
    """Public landing info for a restaurant's Digital Loyalty Stamp Card QR."""

    permission_classes = [AllowAny]

    def get(self, request: Request, tenant_slug: str) -> Response:
        tenant = Tenant.objects.filter(slug=tenant_slug, status=Tenant.Status.ACTIVE).first()
        if not tenant:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Restaurant not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        entitled = bool(get_entitlement(tenant, "loyalty_stamps", False))
        program = _get_or_init_program(tenant)
        return Response(_serialize_program(program, tenant, entitled), status=status.HTTP_200_OK)


class PublicStampJoinView(APIView):
    """Public guest signup / lookup for Digital Stamp Card using Name + Phone."""

    permission_classes = [AllowAny]

    def post(self, request: Request, tenant_slug: str) -> Response:
        tenant = Tenant.objects.filter(slug=tenant_slug, status=Tenant.Status.ACTIVE).first()
        if not tenant:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Restaurant not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        entitled = bool(get_entitlement(tenant, "loyalty_stamps", False))
        program = _get_or_init_program(tenant)
        if not (entitled and program.is_enabled):
            return Response(
                {
                    "error": {
                        "code": "LOYALTY_DISABLED",
                        "message": "Digital Stamp Card is not active for this restaurant.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        raw_phone = str(request.data.get("phone", "")).strip()
        digits = re.sub(r"\D+", "", raw_phone)
        if len(digits) < 8:
            return Response(
                {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "Please enter a valid mobile number.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        normalized_phone = digits[-10:] if len(digits) > 10 else digits
        name = str(request.data.get("name", "")).strip()[:120] or "Guest"

        with transaction.atomic():
            customer = Customer.unscoped.filter(tenant=tenant, phone=normalized_phone).first()
            if not customer:
                customer = Customer.unscoped.create(
                    tenant=tenant,
                    phone=normalized_phone,
                    name=name,
                )
            elif name != "Guest" and not customer.name:
                customer.name = name
                customer.save(update_fields=["name", "updated_at"])

            card = (
                CustomerStampCard.unscoped.select_related("customer")
                .filter(tenant=tenant, customer=customer)
                .first()
            )
            if not card:
                card = CustomerStampCard.unscoped.create(
                    tenant=tenant,
                    customer=customer,
                    card_code=_generate_card_code(),
                )

        return Response(
            {
                "program": _serialize_program(program, tenant, entitled),
                "card": _serialize_card(card, program),
            },
            status=status.HTTP_200_OK,
        )


class PublicStampCardDetailView(APIView):
    """Public live Digital Stamp Card lookup by card_code."""

    permission_classes = [AllowAny]

    def get(self, request: Request, card_code: str) -> Response:
        card = (
            CustomerStampCard.unscoped.select_related("customer", "tenant")
            .filter(card_code=card_code.strip().upper())
            .first()
        )
        if not card:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Stamp card not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        entitled = bool(get_entitlement(card.tenant, "loyalty_stamps", False))
        program = _get_or_init_program(card.tenant)
        return Response(
            {
                "program": _serialize_program(program, card.tenant, entitled),
                "card": _serialize_card(card, program),
            },
            status=status.HTTP_200_OK,
        )


def get_order_loyalty_payload(order: Order) -> dict[str, Any]:
    """Return post-bill Digital Loyalty Stamp Card info for an eligible QR order."""
    entitled = bool(get_entitlement(order.tenant, "loyalty_stamps", False))
    program = StampProgram.unscoped.filter(tenant=order.tenant).first() if entitled else None
    program_active = bool(entitled and program and program.is_enabled)

    if not program_active or not program:
        return {
            "loyalty_program_active": False,
            "loyalty_stamp_program": None,
            "loyalty_stamp_card": None,
        }

    eligible = (
        order.payment_status == OrderPaymentStatus.PAID or order.status == OrderStatus.COMPLETED
    )
    if not eligible:
        return {
            "loyalty_program_active": True,
            "loyalty_stamp_program": None,
            "loyalty_stamp_card": None,
        }

    existing_tx = (
        StampTransaction.unscoped.select_related("card", "card__customer")
        .filter(order=order, action=StampTransactionType.STAMP_ADD)
        .first()
    )
    return {
        "loyalty_program_active": True,
        "loyalty_stamp_program": _serialize_program(program, order.tenant, True),
        "loyalty_stamp_card": _serialize_card(existing_tx.card, program) if existing_tx else None,
    }


class PublicOrderStampClaimView(APIView):
    """Award +1 Digital Loyalty Stamp for a completed/paid QR order (idempotent per order)."""

    permission_classes = [AllowAny]

    def post(self, request: Request, tracking_token: str) -> Response:
        order = (
            Order.unscoped.select_related("branch", "tenant")
            .filter(tracking_token=tracking_token)
            .first()
        )
        if not order:
            return Response(
                {"error": {"code": "NOT_FOUND", "message": "Order not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )

        eligible = (
            order.payment_status == OrderPaymentStatus.PAID or order.status == OrderStatus.COMPLETED
        )
        if not eligible:
            return Response(
                {
                    "error": {
                        "code": "ORDER_NOT_BILLED",
                        "message": "Stamps can be claimed once your bill is generated or paid.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        tenant = order.tenant
        entitled = bool(get_entitlement(tenant, "loyalty_stamps", False))
        program = _get_or_init_program(tenant)
        if not (entitled and program.is_enabled):
            return Response(
                {
                    "error": {
                        "code": "LOYALTY_DISABLED",
                        "message": "Digital Stamp Card is not active for this restaurant.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        existing_tx = (
            StampTransaction.unscoped.select_related("card", "card__customer")
            .filter(order=order, action=StampTransactionType.STAMP_ADD)
            .first()
        )
        if existing_tx:
            return Response(
                {
                    "program": _serialize_program(program, tenant, True),
                    "card": _serialize_card(existing_tx.card, program),
                    "already_claimed": True,
                },
                status=status.HTTP_200_OK,
            )

        raw_phone = str(request.data.get("phone", "")).strip()
        digits = re.sub(r"\D+", "", raw_phone)
        if len(digits) < 8:
            return Response(
                {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "Please enter a valid mobile number.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        normalized_phone = digits[-10:] if len(digits) > 10 else digits
        name = str(request.data.get("name", "")).strip()[:120] or "Guest"

        with transaction.atomic():
            # Lock order-level claim idempotency inside transaction
            locked_tx = (
                StampTransaction.unscoped.select_related("card", "card__customer")
                .filter(order=order, action=StampTransactionType.STAMP_ADD)
                .first()
            )
            if locked_tx:
                return Response(
                    {
                        "program": _serialize_program(program, tenant, True),
                        "card": _serialize_card(locked_tx.card, program),
                        "already_claimed": True,
                    },
                    status=status.HTTP_200_OK,
                )

            customer = Customer.unscoped.filter(tenant=tenant, phone=normalized_phone).first()
            if not customer:
                customer = Customer.unscoped.create(
                    tenant=tenant,
                    phone=normalized_phone,
                    name=name,
                )
            elif name != "Guest" and not customer.name:
                customer.name = name
                customer.save(update_fields=["name", "updated_at"])

            card = (
                CustomerStampCard.unscoped.select_related("customer")
                .select_for_update()
                .filter(tenant=tenant, customer=customer)
                .first()
            )
            if not card:
                card = CustomerStampCard.unscoped.create(
                    tenant=tenant,
                    customer=customer,
                    card_code=_generate_card_code(),
                )

            if card.stamps_count >= program.total_stamps:
                card.stamps_count = 0
                card.reward_1_claimed = False
                card.reward_2_claimed = False
                StampTransaction.unscoped.create(
                    tenant=tenant,
                    card=card,
                    action=StampTransactionType.CYCLE_RESET,
                    delta=0,
                    note="Completed full stamp card cycle",
                )

            card.stamps_count = min(program.total_stamps, card.stamps_count + 1)
            card.total_visits += 1
            card.last_stamped_at = timezone.now()
            card.save(
                update_fields=[
                    "stamps_count",
                    "total_visits",
                    "reward_1_claimed",
                    "reward_2_claimed",
                    "last_stamped_at",
                    "updated_at",
                ]
            )
            StampTransaction.unscoped.create(
                tenant=tenant,
                card=card,
                order=order,
                action=StampTransactionType.STAMP_ADD,
                delta=1,
                note=f"QR Order #{order.order_number}",
            )

        return Response(
            {
                "program": _serialize_program(program, tenant, True),
                "card": _serialize_card(card, program),
                "already_claimed": False,
            },
            status=status.HTTP_200_OK,
        )
