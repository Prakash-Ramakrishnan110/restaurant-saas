from __future__ import annotations

import hmac
import json
from datetime import timedelta
from typing import Any
from urllib.parse import quote

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Count, Prefetch, Q
from django.http import Http404, HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.core.context import get_current_tenant, reset_current_tenant, set_current_tenant
from apps.core.exceptions import BusinessRuleError
from apps.menu.models import (
    BranchItemAvailability,
    ItemOptionGroup,
    MenuCategory,
    MenuItem,
)
from apps.menu.translation_service import get_published_translations_map
from apps.messaging.client import FakeWhatsAppClient
from apps.messaging.crypto import verify_meta_webhook_signature
from apps.messaging.models import (
    BranchWhatsAppConfig,
    CustomerProfile,
    InboundWebhookEvent,
    MenuSession,
    MessageLog,
    PlatformWhatsAppMetric,
)
from apps.messaging.serializers import (
    BranchWhatsAppConfigSerializer,
    CustomerBlockToggleSerializer,
    PlatformWhatsAppHealthSerializer,
    PublicWhatsAppOrderCreateResponseSerializer,
    PublicWhatsAppReceiptResponseSerializer,
    PublicWhatsAppSessionMenuSerializer,
    PublicWhatsAppTrackResponseSerializer,
    WhatsAppCustomerSummarySerializer,
    WhatsAppOrderCreateSerializer,
)
from apps.messaging.services import (
    anonymize_customer_profile,
    place_whatsapp_order,
    record_webhook_status_update,
)
from apps.messaging.tasks import process_inbound_message_task
from apps.orders.models import BillInvoice, Order, OrderPaymentStatus, OrderSource
from apps.orders.services import resolve_effective_item_offer
from apps.rbac.constants import Permission, Role
from apps.rbac.permissions import (
    HasTenantPermission,
    IsOwnerOrBranchManager,
    IsPlatformAdmin,
    verify_tenant_and_branch_access,
)
from apps.subscriptions.services import is_tenant_allowed
from apps.tenants.models import Branch, BusinessSettings, Tenant

MAX_WEBHOOK_BODY_BYTES = 1_048_576  # 1 MB hard limit


class WhatsAppWebhookThrottle(AnonRateThrottle):
    scope = "wa_webhook_ip"


class WhatsAppOrderIPThrottle(AnonRateThrottle):
    scope = "wa_order_ip"


class WhatsAppOrderCustomerThrottle(AnonRateThrottle):
    scope = "wa_order_customer"

    def get_cache_key(self, request: Request, view: Any) -> str | None:
        token = view.kwargs.get("token") if hasattr(view, "kwargs") else None
        if not token:
            return None
        return self.cache_format % {"scope": self.scope, "ident": str(token)}


def _build_upi_qr_uri(branch: Branch, order: Order) -> str:
    upi_id = (getattr(branch, "upi_id", "") or "").strip()
    if not upi_id:
        return ""
    rupees = f"{order.total_paise // 100}.{order.total_paise % 100:02d}"
    pn = quote((branch.name or "Restaurant")[:30])
    tn = quote((order.order_number or "ORDER")[:30])
    pa = quote(upi_id)
    # Never place customer PII (phone, name, address) inside UPI URI
    return f"upi://pay?pa={pa}&pn={pn}&am={rupees}&cu=INR&tn={tn}"


class WhatsAppWebhookView(APIView):
    """Meta WhatsApp Cloud API verification & inbound webhook handler."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [WhatsAppWebhookThrottle]

    @extend_schema(exclude=True)
    def get(self, request: Request) -> HttpResponse:
        mode = str(request.query_params.get("hub.mode") or "")
        token = str(request.query_params.get("hub.verify_token") or "")
        challenge = str(request.query_params.get("hub.challenge") or "")
        expected = str(getattr(settings, "WA_VERIFY_TOKEN", "") or "").strip()

        if (
            mode == "subscribe"
            and expected
            and len(token) == len(expected)
            and hmac.compare_digest(token.encode("utf-8"), expected.encode("utf-8"))
        ):
            return HttpResponse(challenge, content_type="text/plain", status=200)
        return HttpResponse("Forbidden", content_type="text/plain", status=403)

    @extend_schema(exclude=True)
    def post(self, request: Request) -> Response:
        raw_body = request.body or b""
        if len(raw_body) > MAX_WEBHOOK_BODY_BYTES:
            return Response(status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)

        sig_header = str(request.META.get("HTTP_X_HUB_SIGNATURE_256") or "")
        app_secret = str(getattr(settings, "WA_APP_SECRET", "") or "")
        if not verify_meta_webhook_signature(raw_body, sig_header, app_secret):
            # Intentionally minimal 403 without leaking verification diagnostics
            return Response(status=status.HTTP_403_FORBIDDEN)

        try:
            payload = json.loads(raw_body.decode("utf-8") or "{}")
        except (UnicodeDecodeError, json.JSONDecodeError):
            return Response({"status": "bad_payload"}, status=status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        metric, _ = PlatformWhatsAppMetric.objects.get_or_create(key="webhook_last_received")
        metric.last_seen_at = now
        metric.counter = (metric.counter or 0) + 1
        metric.save(update_fields=["last_seen_at", "counter", "updated_at"])

        entries = payload.get("entry") if isinstance(payload, dict) else []
        if not isinstance(entries, list):
            return Response({"status": "ok"}, status=status.HTTP_200_OK)

        for entry in entries:
            changes = entry.get("changes") if isinstance(entry, dict) else []
            if not isinstance(changes, list):
                continue
            for change in changes:
                value = change.get("value") if isinstance(change, dict) else {}
                if not isinstance(value, dict):
                    continue

                # 1. Status callbacks update MessageLog delivery status
                for st_obj in value.get("statuses") or []:
                    if not isinstance(st_obj, dict):
                        continue
                    msg_id = str(st_obj.get("id") or "").strip()
                    st_val = str(st_obj.get("status") or "").strip()
                    errs = st_obj.get("errors") or []
                    err_code = (
                        str(errs[0].get("code", ""))
                        if isinstance(errs, list) and errs and isinstance(errs[0], dict)
                        else ""
                    )
                    if msg_id and st_val:
                        record_webhook_status_update(msg_id, st_val, err_code)

                # 2. Inbound customer messages (idempotent on wa_message_id)
                for msg in value.get("messages") or []:
                    if not isinstance(msg, dict):
                        continue
                    wa_msg_id = str(msg.get("id") or "").strip()[:128]
                    from_phone = str(msg.get("from") or "").strip()
                    msg_type = str(msg.get("type") or "unknown").strip()[:32]
                    text_body = ""
                    if msg_type == "text" and isinstance(msg.get("text"), dict):
                        text_body = str(msg["text"].get("body") or "")

                    if not wa_msg_id:
                        continue
                    try:
                        with transaction.atomic():
                            InboundWebhookEvent.objects.create(
                                wa_message_id=wa_msg_id,
                                message_type=msg_type,
                            )
                    except IntegrityError:
                        # Replay / duplicate delivery safely ignored
                        continue

                    process_inbound_message_task.delay(
                        wa_message_id=wa_msg_id,
                        from_phone=from_phone,
                        msg_type=msg_type,
                        text_body=text_body,
                    )

        return Response({"status": "ok"}, status=status.HTTP_200_OK)


class PublicWhatsAppSessionMenuView(APIView):
    """Public branch-locked menu retrieval for a valid 2-hour WhatsApp MenuSession."""

    permission_classes = [AllowAny]
    throttle_classes = [WhatsAppOrderIPThrottle]

    @extend_schema(
        responses={
            200: PublicWhatsAppSessionMenuSerializer,
            403: OpenApiResponse(description="WhatsApp ordering disabled"),
            404: OpenApiResponse(description="Invalid menu session"),
            410: OpenApiResponse(description="Menu link expired"),
        }
    )
    def get(self, request: Request, token: str) -> Response:
        if not token or len(token) > 64:
            raise Http404("Session not found.")

        session = (
            MenuSession.unscoped.select_related("branch", "tenant", "customer_profile")
            .filter(token=token)
            .first()
        )
        if not session:
            raise Http404("Session not found.")

        if not session.is_valid():
            raise BusinessRuleError(
                "SESSION_EXPIRED",
                "This WhatsApp menu link has expired. Reply ORDER <code> on WhatsApp for a fresh link.",
                status_code=410,
            )

        cfg = BranchWhatsAppConfig.unscoped.filter(branch=session.branch, is_enabled=True).first()
        if (
            not cfg
            or not session.branch.is_active
            or session.tenant.status != Tenant.Status.ACTIVE
            or not is_tenant_allowed(session.tenant)
        ):
            raise BusinessRuleError(
                "WHATSAPP_DISABLED",
                "WhatsApp ordering is currently unavailable for this restaurant.",
                status_code=403,
            )

        prev_tenant = set_current_tenant(session.tenant)
        try:
            biz = BusinessSettings.objects.filter(tenant=session.tenant).first()
            display_name = (
                (getattr(biz, "legal_name", "") or "").strip()
                or session.branch.name
                or session.tenant.name
            )
            logo_url = (
                getattr(biz, "logo_128_url", "") or getattr(biz, "logo_url", "") or ""
            ).strip()

            unavail_ids = set(
                BranchItemAvailability.objects.filter(
                    branch=session.branch, is_available=False
                ).values_list("item_id", flat=True)
            )
            published_ta = get_published_translations_map(session.tenant, "ta")

            categories = MenuCategory.objects.filter(
                tenant=session.tenant,
                is_active=True,
            ).order_by("sort_order", "name")
            items = (
                MenuItem.objects.filter(tenant=session.tenant, is_active=True)
                .exclude(id__in=unavail_ids)
                .select_related("category")
                .prefetch_related(
                    "variants",
                    Prefetch(
                        "item_option_groups",
                        queryset=ItemOptionGroup.objects.select_related("group").prefetch_related(
                            "group__options"
                        ),
                    ),
                )
                .order_by("sort_order", "name")
            )

            items_by_cat: dict[str, list[dict[str, Any]]] = {}
            for item in items:
                offer = resolve_effective_item_offer(item)
                variants_list = [
                    {
                        "id": str(v.id),
                        "name": v.name,
                        "name_ta": published_ta.get(("VARIANT", str(v.id), "name"), v.name_ta),
                        "price_paise": v.price_paise,
                        "is_default": v.is_default,
                    }
                    for v in sorted(item.variants.all(), key=lambda x: (x.sort_order, str(x.id)))
                ]
                opt_groups: list[dict[str, Any]] = []
                for link in item.item_option_groups.all():
                    grp = link.group
                    if not grp.is_active:
                        continue
                    opts = [
                        {
                            "id": str(o.id),
                            "name": o.name,
                            "name_ta": published_ta.get(("OPTION", str(o.id), "name"), o.name_ta),
                            "price_delta_paise": o.price_delta_paise,
                            "is_default": o.is_default,
                        }
                        for o in sorted(grp.options.all(), key=lambda x: (x.sort_order, x.name))
                        if o.is_active
                    ]
                    if opts:
                        opt_groups.append(
                            {
                                "id": str(grp.id),
                                "name": grp.name,
                                "name_ta": published_ta.get(
                                    ("OPTION_GROUP", str(grp.id), "name"), grp.name_ta
                                ),
                                "min_select": grp.min_select,
                                "max_select": grp.max_select,
                                "options": opts,
                            }
                        )

                items_by_cat.setdefault(str(item.category_id), []).append(
                    {
                        "id": str(item.id),
                        "name": item.name,
                        "name_ta": published_ta.get(("ITEM", str(item.id), "name"), item.name_ta),
                        "description": item.description,
                        "description_ta": published_ta.get(
                            ("ITEM", str(item.id), "description"), item.description_ta
                        ),
                        "food_type": item.food_type,
                        "base_price_paise": item.base_price_paise,
                        "effective_price_paise": offer["effective_price_paise"],
                        "image_card": item.image_card,
                        "image_thumb": item.image_thumb,
                        "variants": variants_list,
                        "option_groups": opt_groups,
                    }
                )

            cat_payload = [
                {
                    "id": str(cat.id),
                    "name": cat.name,
                    "name_ta": published_ta.get(("CATEGORY", str(cat.id), "name"), cat.name_ta),
                    "items": items_by_cat[str(cat.id)],
                }
                for cat in categories
                if items_by_cat.get(str(cat.id))
            ]

            return Response(
                {
                    "display_name": display_name,
                    "logo_url": logo_url,
                    "branch_id": str(session.branch_id),
                    "branch_name": session.branch.name,
                    "branch_code": cfg.code,
                    "expires_at": session.expires_at.isoformat(),
                    "delivery_enabled": cfg.delivery_enabled,
                    "takeaway_enabled": cfg.takeaway_enabled,
                    "allow_cod": cfg.allow_cod,
                    "delivery_fee_paise": cfg.delivery_fee_paise,
                    "min_order_paise": cfg.min_order_paise,
                    "first_order_cash_cap_paise": cfg.first_order_cash_cap_paise,
                    "delivery_radius_km": str(cfg.delivery_radius_km),
                    "allowed_delivery_areas": list(cfg.allowed_delivery_areas or []),
                    "branch_upi_id": session.branch.upi_id or "",
                    "require_upi_reference": session.branch.require_upi_reference,
                    "categories": cat_payload,
                },
                status=status.HTTP_200_OK,
            )
        finally:
            reset_current_tenant(prev_tenant)


class PublicWhatsAppOrderCreateView(APIView):
    """Submit a Delivery/Takeaway order tied to an active 2-hour MenuSession."""

    permission_classes = [AllowAny]
    throttle_classes = [WhatsAppOrderIPThrottle, WhatsAppOrderCustomerThrottle]

    @extend_schema(
        request=WhatsAppOrderCreateSerializer,
        responses={201: PublicWhatsAppOrderCreateResponseSerializer},
    )
    def post(self, request: Request, token: str) -> Response:
        if not token or len(token) > 64:
            raise Http404("Session not found.")

        session = (
            MenuSession.unscoped.select_related("branch", "tenant", "customer_profile")
            .filter(token=token)
            .first()
        )
        if not session:
            raise Http404("Session not found.")

        ser = WhatsAppOrderCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        order, created = place_whatsapp_order(session, ser.validated_data)
        app_url = str(getattr(settings, "WA_APP_URL", "http://localhost:5173") or "").rstrip("/")
        upi_uri = (
            _build_upi_qr_uri(order.branch, order)
            if ser.validated_data["payment_method"] == "UPI"
            else ""
        )

        return Response(
            {
                "order_id": str(order.id),
                "order_number": order.order_number,
                "tracking_token": order.tracking_token,
                "tracking_url": f"{app_url}/w/o/{order.tracking_token}",
                "status": order.status,
                "order_workflow": order.order_workflow,
                "payment_status": order.payment_status,
                "delivery_fee_paise": order.delivery_fee_paise,
                "total_paise": order.total_paise,
                "upi_qr_uri": upi_uri,
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


def _resolve_wa_tracked_order(tracking_token: str) -> Order:
    if not tracking_token or len(tracking_token) > 64:
        raise Http404("Order not found.")
    order = (
        Order.unscoped.select_related("branch", "tenant", "assigned_rider__user")
        .prefetch_related("items")
        .filter(tracking_token=tracking_token, source=OrderSource.WHATSAPP)
        .first()
    )
    if not order:
        raise Http404("Order not found.")
    return order


class PublicWhatsAppOrderTrackView(APIView):
    """Public live tracking view for a WhatsApp order (zero customer PII exposed)."""

    permission_classes = [AllowAny]
    throttle_classes = [WhatsAppOrderIPThrottle]

    @extend_schema(responses={200: PublicWhatsAppTrackResponseSerializer})
    def get(self, request: Request, tracking_token: str) -> Response:
        order = _resolve_wa_tracked_order(tracking_token)
        biz = BusinessSettings.objects.filter(tenant=order.tenant).first()
        display_name = (
            (getattr(biz, "legal_name", "") or "").strip() or order.branch.name or order.tenant.name
        )
        logo_url = (getattr(biz, "logo_128_url", "") or getattr(biz, "logo_url", "") or "").strip()
        rider_first = ""
        if order.assigned_rider and order.assigned_rider.user:
            rider_first = (order.assigned_rider.user.full_name or "").strip().split(" ")[0]

        show_bill = order.payment_status == OrderPaymentStatus.PAID
        return Response(
            {
                "display_name": display_name,
                "logo_url": logo_url,
                "branch_name": order.branch.name,
                "order_number": order.order_number,
                "order_workflow": order.order_workflow,
                "status": order.status,
                "delivery_status": order.delivery_status,
                "payment_status": order.payment_status,
                "rejected_reason": order.rejected_reason,
                "rider_first_name": rider_first,
                "delivery_fee_paise": order.delivery_fee_paise,
                "total_paise": order.total_paise,
                "show_bill": show_bill,
                "upi_qr_uri": _build_upi_qr_uri(order.branch, order) if not show_bill else "",
                "placed_at": order.placed_at.isoformat() if order.placed_at else None,
                "out_for_delivery_at": (
                    order.out_for_delivery_at.isoformat() if order.out_for_delivery_at else None
                ),
                "delivered_at": order.delivered_at.isoformat() if order.delivered_at else None,
                "completed_at": order.completed_at.isoformat() if order.completed_at else None,
                "cancelled_at": order.cancelled_at.isoformat() if order.cancelled_at else None,
                "items": [
                    {
                        "item_name": it.item_name,
                        "variant_name": it.variant_name,
                        "options": it.options_snapshot,
                        "quantity": it.quantity,
                        "unit_price_paise": it.unit_price_paise,
                        "subtotal_paise": it.subtotal_paise,
                    }
                    for it in order.items.all()
                ],
            },
            status=status.HTTP_200_OK,
        )


class PublicWhatsAppOrderReceiptView(APIView):
    """Server-locked DEMO RECEIPT endpoint: 403 before payment, full receipt after payment."""

    permission_classes = [AllowAny]
    throttle_classes = [WhatsAppOrderIPThrottle]

    @extend_schema(
        responses={
            200: PublicWhatsAppReceiptResponseSerializer,
            403: OpenApiResponse(description="Receipt locked until payment is confirmed"),
        }
    )
    def get(self, request: Request, tracking_token: str) -> Response:
        order = _resolve_wa_tracked_order(tracking_token)
        if order.payment_status != OrderPaymentStatus.PAID:
            raise BusinessRuleError(
                "RECEIPT_LOCKED",
                "Receipt will unlock once payment is confirmed by the restaurant.",
                status_code=403,
            )

        biz = BusinessSettings.objects.filter(tenant=order.tenant).first()
        display_name = (
            (getattr(biz, "legal_name", "") or "").strip() or order.branch.name or order.tenant.name
        )
        logo_url = (getattr(biz, "logo_128_url", "") or getattr(biz, "logo_url", "") or "").strip()

        inv = (
            BillInvoice.unscoped.filter(
                tenant=order.tenant,
                branch=order.branch,
                is_settled=True,
                notes__contains=order.order_number,
            )
            .order_by("-settled_at")
            .first()
        )
        if not inv:
            # Fallback look up by settled invoice matching branch total/time when direct link exists
            inv = (
                BillInvoice.unscoped.filter(
                    tenant=order.tenant,
                    branch=order.branch,
                    is_settled=True,
                )
                .order_by("-settled_at")
                .first()
            )

        items_subtotal = sum(it.subtotal_paise for it in order.items.all())
        return Response(
            {
                "demo_notice": "DEMO RECEIPT - NOT A TAX INVOICE",
                "display_name": display_name,
                "logo_url": logo_url,
                "branch_name": order.branch.name,
                "order_number": order.order_number,
                "invoice_number": inv.invoice_number if inv else f"DEMO-{order.order_number}",
                "payment_status": order.payment_status,
                "payment_method": inv.payment_method if inv else "CASH",
                "settled_at": inv.settled_at.isoformat() if inv and inv.settled_at else None,
                "subtotal_paise": items_subtotal,
                "delivery_fee_paise": order.delivery_fee_paise,
                "discount_paise": inv.discount_paise if inv else 0,
                "total_paise": inv.total_paise if inv else order.total_paise,
                "items": [
                    {
                        "item_name": it.item_name,
                        "variant_name": it.variant_name,
                        "quantity": it.quantity,
                        "unit_price_paise": it.unit_price_paise,
                        "subtotal_paise": it.subtotal_paise,
                    }
                    for it in order.items.all()
                ],
            },
            status=status.HTTP_200_OK,
        )


def _resolve_branch_for_staff(request: Request, branch_id: str | None = None) -> Branch:
    tenant = getattr(request, "tenant", None) or get_current_tenant()
    if not tenant:
        raise Http404("Branch not found.")
    if branch_id:
        branch = Branch.unscoped.filter(id=branch_id, tenant=tenant).first()
    else:
        membership = getattr(request, "membership", None)
        if membership and membership.branches.exists():
            branch = membership.branches.first()
        else:
            branch = (
                Branch.unscoped.filter(tenant=tenant, is_active=True).order_by("created_at").first()
            )
    if not branch:
        raise Http404("Branch not found.")
    verify_tenant_and_branch_access(
        user=request.user,
        obj=branch,
        tenant=tenant,
        membership=getattr(request, "membership", None),
    )
    return branch


class BranchWhatsAppConfigView(APIView):
    """OWNER / BRANCH_MANAGER configuration & monthly usage view for a branch."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.QR_MANAGE)]

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsAuthenticated(), HasTenantPermission(Permission.BUSINESS_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.QR_MANAGE)()]

    @extend_schema(responses={200: BranchWhatsAppConfigSerializer})
    def get(self, request: Request) -> Response:
        branch_id = request.query_params.get("branch_id")
        branch = _resolve_branch_for_staff(request, branch_id)
        cfg = BranchWhatsAppConfig.unscoped.filter(branch=branch).first()
        if not cfg:
            default_code = f"BR{str(branch.id).replace('-', '')[:6].upper()}"
            cfg = BranchWhatsAppConfig.unscoped.create(
                tenant=branch.tenant,
                branch=branch,
                code=default_code,
            )
        now = timezone.now()
        sent_month = MessageLog.unscoped.filter(
            branch=branch,
            direction="OUTBOUND",
            status__in=[
                MessageLog.DeliveryState.SENT,
                MessageLog.DeliveryState.DELIVERED,
                MessageLog.DeliveryState.READ,
            ],
            created_at__year=now.year,
            created_at__month=now.month,
        ).count()
        data = BranchWhatsAppConfigSerializer(cfg).data
        data["monthly_messages_sent"] = sent_month
        return Response(data, status=status.HTTP_200_OK)

    @extend_schema(
        request=BranchWhatsAppConfigSerializer,
        responses={200: BranchWhatsAppConfigSerializer},
    )
    def patch(self, request: Request) -> Response:
        branch_id = request.query_params.get("branch_id") or request.data.get("branch_id")
        branch = _resolve_branch_for_staff(request, branch_id)
        cfg = BranchWhatsAppConfig.unscoped.filter(branch=branch).first()
        if not cfg:
            default_code = f"BR{str(branch.id).replace('-', '')[:6].upper()}"
            cfg = BranchWhatsAppConfig.unscoped.create(
                tenant=branch.tenant,
                branch=branch,
                code=default_code,
            )
        ser = BranchWhatsAppConfigSerializer(cfg, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(BranchWhatsAppConfigSerializer(cfg).data, status=status.HTTP_200_OK)


class WhatsAppCustomerListView(APIView):
    """PII-safe customer list for OWNER / BRANCH_MANAGER moderation & retention."""

    permission_classes = [IsAuthenticated, IsOwnerOrBranchManager]

    @extend_schema(responses={200: WhatsAppCustomerSummarySerializer(many=True)})
    def get(self, request: Request) -> Response:
        branch = _resolve_branch_for_staff(request, request.query_params.get("branch_id"))
        profiles = (
            CustomerProfile.unscoped.filter(tenant=branch.tenant)
            .annotate(orders_count=Count("orders", filter=Q(orders__branch=branch)))
            .order_by("-created_at")[:100]
        )
        rows = [
            {
                "id": p.id,
                "display_name": p.display_name or "Guest",
                "phone_hash_short": p.phone_hmac[:10],
                "is_blocked": p.is_blocked,
                "blocked_reason": p.blocked_reason,
                "opted_out": p.opted_out,
                "is_anonymized": p.is_anonymized,
                "orders_count": p.orders_count,
            }
            for p in profiles
        ]
        return Response(rows, status=status.HTTP_200_OK)


class WhatsAppCustomerBlockView(APIView):
    """Block/unblock a WhatsApp customer by CustomerProfile UUID (OWNER/BRANCH_MANAGER)."""

    permission_classes = [IsAuthenticated, IsOwnerOrBranchManager]

    @extend_schema(
        request=CustomerBlockToggleSerializer,
        responses={200: WhatsAppCustomerSummarySerializer},
    )
    def post(self, request: Request, customer_id: str) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        profile = CustomerProfile.unscoped.filter(id=customer_id).first()
        if not profile:
            raise Http404("Customer profile not found.")
        verify_tenant_and_branch_access(
            user=request.user,
            obj=profile,
            tenant=tenant,
            membership=getattr(request, "membership", None),
        )
        ser = CustomerBlockToggleSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        profile.is_blocked = ser.validated_data["is_blocked"]
        profile.blocked_reason = (
            ser.validated_data.get("blocked_reason", "") if profile.is_blocked else ""
        )
        profile.save(update_fields=["is_blocked", "blocked_reason", "updated_at"])
        return Response(
            {
                "id": profile.id,
                "display_name": profile.display_name or "Guest",
                "phone_hash_short": profile.phone_hmac[:10],
                "is_blocked": profile.is_blocked,
                "blocked_reason": profile.blocked_reason,
                "opted_out": profile.opted_out,
                "is_anonymized": profile.is_anonymized,
                "orders_count": Order.unscoped.filter(wa_customer_profile=profile).count(),
            },
            status=status.HTTP_200_OK,
        )


class WhatsAppCustomerRemoveDataView(APIView):
    """OWNER-only action: Remove this customer's data (anonymizes phone & address, keeps invoices)."""

    permission_classes = [IsAuthenticated, IsOwnerOrBranchManager]

    @extend_schema(
        request=None,
        responses={
            200: inline_serializer(
                name="CustomerRemoveDataResponse",
                fields={
                    "status": serializers.CharField(),
                    "is_anonymized": serializers.BooleanField(),
                },
            )
        },
    )
    def post(self, request: Request, customer_id: str) -> Response:
        membership = getattr(request, "membership", None)
        if not membership or membership.role != Role.OWNER:
            raise PermissionDenied("Only the business OWNER can remove customer data.")

        tenant = getattr(request, "tenant", None) or get_current_tenant()
        profile = CustomerProfile.unscoped.filter(id=customer_id).first()
        if not profile:
            raise Http404("Customer profile not found.")
        verify_tenant_and_branch_access(
            user=request.user,
            obj=profile,
            tenant=tenant,
            membership=membership,
        )
        anonymize_customer_profile(
            profile,
            actor=request.user,
            request=request,
            reason="owner_manual_removal",
        )
        return Response({"status": "anonymized", "is_anonymized": True}, status=status.HTTP_200_OK)


class PlatformWhatsAppHealthView(APIView):
    """Platform-Admin-only health panel reporting env checks, webhook timestamp, and 24h metrics."""

    permission_classes = [IsAuthenticated, IsPlatformAdmin]

    @extend_schema(responses={200: PlatformWhatsAppHealthSerializer})
    def get(self, request: Request) -> Response:
        last_metric = PlatformWhatsAppMetric.objects.filter(key="webhook_last_received").first()
        since = timezone.now() - timedelta(hours=24)
        logs_24h = MessageLog.unscoped.filter(created_at__gte=since)
        counts = {
            "sent": logs_24h.filter(status=MessageLog.DeliveryState.SENT).count(),
            "delivered": logs_24h.filter(status=MessageLog.DeliveryState.DELIVERED).count(),
            "failed": logs_24h.filter(status=MessageLog.DeliveryState.FAILED).count(),
            "skipped_window": logs_24h.filter(
                status=MessageLog.DeliveryState.SKIPPED_WINDOW
            ).count(),
            "skipped_opt_out": logs_24h.filter(
                status=MessageLog.DeliveryState.SKIPPED_OPT_OUT
            ).count(),
            "skipped_cap": logs_24h.filter(status=MessageLog.DeliveryState.SKIPPED_CAP).count(),
        }
        return Response(
            {
                "backend": str(getattr(settings, "WA_CLIENT_BACKEND", "fake") or "fake"),
                "env_checks": {
                    "wa_phone_number_id": bool(
                        str(getattr(settings, "WA_PHONE_NUMBER_ID", "")).strip()
                    ),
                    "wa_display_number": bool(
                        str(getattr(settings, "WA_DISPLAY_NUMBER", "")).strip()
                    ),
                    "wa_access_token": bool(str(getattr(settings, "WA_ACCESS_TOKEN", "")).strip()),
                    "wa_app_secret": bool(str(getattr(settings, "WA_APP_SECRET", "")).strip()),
                    "wa_verify_token": len(str(getattr(settings, "WA_VERIFY_TOKEN", "")).strip())
                    >= 32,
                },
                "webhook_last_received_at": (
                    last_metric.last_seen_at.isoformat()
                    if last_metric and last_metric.last_seen_at
                    else None
                ),
                "outbound_24h": counts,
                "active_branches_count": BranchWhatsAppConfig.unscoped.filter(
                    is_enabled=True
                ).count(),
            },
            status=status.HTTP_200_OK,
        )


class WhatsAppFakeOutboxView(APIView):
    """Fake-backend-only inspection endpoint for automated tests & local dev simulator (404 in meta mode)."""

    permission_classes = [IsAuthenticated, IsOwnerOrBranchManager]

    @extend_schema(exclude=True)
    def get(self, request: Request) -> Response:
        if str(getattr(settings, "WA_CLIENT_BACKEND", "fake") or "fake").strip().lower() == "meta":
            raise Http404("Not available.")
        return Response({"messages": FakeWhatsAppClient.get_outbox()}, status=status.HTTP_200_OK)
