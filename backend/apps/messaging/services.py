from __future__ import annotations

import logging
import re
import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.audit.services import log_audit_event
from apps.core.context import reset_current_tenant, set_current_tenant
from apps.core.exceptions import BusinessRuleError
from apps.messaging.client import (
    WhatsAppPermanentError,
    WhatsAppTransientError,
    get_whatsapp_client,
)
from apps.messaging.crypto import (
    compute_phone_hmac,
    decrypt_text,
    encrypt_text,
    normalize_phone,
    redact_pii,
)
from apps.messaging.geo import haversine_km
from apps.messaging.models import (
    BranchWhatsAppConfig,
    CustomerProfile,
    InboundWebhookEvent,
    MenuSession,
    MessageLog,
    PlatformWhatsAppMetric,
)
from apps.orders.models import (
    DeliveryStatus,
    Order,
    OrderPaymentStatus,
    OrderSource,
    OrderStatus,
    OrderWorkflow,
)
from apps.tenants.models import Branch, BusinessSettings, Tenant
from apps.venues.constants import PaymentTiming

logger = logging.getLogger(__name__)

_ORDER_CODE_RE = re.compile(r"^\s*ORDER\s+([A-Za-z0-9]{3,12})\b", re.IGNORECASE)
_OPT_OUT_WORDS = {"stop", "நிறுத்து"}
_OPT_IN_WORDS = {"start"}

GENERIC_PROMPT_TEXT = (
    "Welcome to ServeMyFood! Please use a restaurant's order link or reply "
    "with ORDER <CODE> from their poster or QR standee to view their menu."
)
UNSUPPORTED_MEDIA_TEXT = (
    "Sorry, we can only read text messages here. Send ORDER <CODE> or open "
    "your restaurant menu link to place an order."
)
OPT_OUT_ACK_TEXT = (
    "WhatsApp order status updates paused. Your live tracking link still works. "
    "Reply START anytime to resume."
)
OPT_IN_ACK_TEXT = "WhatsApp order status updates resumed."


def _touch_metric(key: str, *, increment: int = 1) -> None:
    now = timezone.now()
    metric, _ = PlatformWhatsAppMetric.objects.get_or_create(key=key)
    metric.last_seen_at = now
    metric.counter = (metric.counter or 0) + increment
    metric.save(update_fields=["last_seen_at", "counter", "updated_at"])


def record_webhook_status_update(wa_message_id: str, wa_status: str, error_code: str = "") -> None:
    """Update outbound MessageLog from Meta delivery status webhook callbacks."""
    status_map = {
        "sent": MessageLog.DeliveryState.SENT,
        "delivered": MessageLog.DeliveryState.DELIVERED,
        "read": MessageLog.DeliveryState.READ,
        "failed": MessageLog.DeliveryState.FAILED,
    }
    mapped = status_map.get((wa_status or "").strip().lower())
    if not mapped or not wa_message_id:
        return
    logs = MessageLog.unscoped.filter(wa_message_id=wa_message_id)
    for msg in logs:
        msg.status = mapped
        if error_code and mapped == MessageLog.DeliveryState.FAILED:
            msg.error_code = str(error_code)[:64]
        msg.save(update_fields=["status", "error_code", "updated_at"])


def process_inbound_message(
    *,
    wa_message_id: str,
    from_phone: str,
    msg_type: str,
    text_body: str = "",
) -> dict[str, Any]:
    """Process one verified, deduplicated inbound WhatsApp message (no PII logged)."""
    now = timezone.now()
    client = get_whatsapp_client()
    normalized = normalize_phone(from_phone)
    phone_hmac = compute_phone_hmac(normalized)

    event = InboundWebhookEvent.objects.filter(wa_message_id=wa_message_id).first()
    if not normalized or not phone_hmac:
        if event:
            event.status = InboundWebhookEvent.EventStatus.FAILED
            event.error_code = "INVALID_PHONE"
            event.processed_at = now
            event.save(update_fields=["status", "error_code", "processed_at"])
        return {"action": "ignored_invalid_phone"}

    try:
        if msg_type != "text":
            client.send_session_text(
                normalized,
                UNSUPPORTED_MEDIA_TEXT,
                event_type=MessageLog.EventType.UNSUPPORTED_REPLY,
            )
            if event:
                event.status = InboundWebhookEvent.EventStatus.PROCESSED
                event.processed_at = now
                event.save(update_fields=["status", "processed_at"])
            return {"action": "unsupported_media_replied"}

        clean = (text_body or "").strip()
        lowered = clean.lower()

        if lowered in _OPT_OUT_WORDS:
            CustomerProfile.unscoped.filter(phone_hmac=phone_hmac).update(
                opted_out=True,
                opted_out_at=now,
                last_inbound_at=now,
            )
            client.send_session_text(
                normalized,
                OPT_OUT_ACK_TEXT,
                event_type=MessageLog.EventType.OPT_OUT_ACK,
            )
            if event:
                event.status = InboundWebhookEvent.EventStatus.PROCESSED
                event.processed_at = now
                event.save(update_fields=["status", "processed_at"])
            return {"action": "opted_out"}

        if lowered in _OPT_IN_WORDS:
            CustomerProfile.unscoped.filter(phone_hmac=phone_hmac).update(
                opted_out=False,
                last_inbound_at=now,
            )
            client.send_session_text(
                normalized,
                OPT_IN_ACK_TEXT,
                event_type=MessageLog.EventType.OPT_IN_ACK,
            )
            if event:
                event.status = InboundWebhookEvent.EventStatus.PROCESSED
                event.processed_at = now
                event.save(update_fields=["status", "processed_at"])
            return {"action": "opted_in"}

        match = _ORDER_CODE_RE.match(clean)
        if not match:
            client.send_session_text(
                normalized,
                GENERIC_PROMPT_TEXT,
                event_type=MessageLog.EventType.GENERIC_PROMPT,
            )
            if event:
                event.status = InboundWebhookEvent.EventStatus.PROCESSED
                event.processed_at = now
                event.save(update_fields=["status", "processed_at"])
            return {"action": "generic_prompt"}

        code = match.group(1).upper()
        cfg = (
            BranchWhatsAppConfig.unscoped.select_related("branch", "tenant")
            .filter(
                code=code,
                is_enabled=True,
                branch__is_active=True,
                tenant__status=Tenant.Status.ACTIVE,
            )
            .first()
        )
        if not cfg:
            client.send_session_text(
                normalized,
                GENERIC_PROMPT_TEXT,
                event_type=MessageLog.EventType.GENERIC_PROMPT,
            )
            if event:
                event.status = InboundWebhookEvent.EventStatus.PROCESSED
                event.processed_at = now
                event.save(update_fields=["status", "processed_at"])
            return {"action": "unknown_code_generic_prompt"}

        prev_tenant = set_current_tenant(cfg.tenant)
        try:
            with transaction.atomic():
                profile, _created = CustomerProfile.unscoped.get_or_create(
                    tenant=cfg.tenant,
                    phone_hmac=phone_hmac,
                    defaults={
                        "phone_encrypted": encrypt_text(normalized),
                        "last_inbound_at": now,
                    },
                )
                profile.phone_encrypted = encrypt_text(normalized)
                profile.last_inbound_at = now
                profile.is_anonymized = False
                profile.save(
                    update_fields=[
                        "phone_encrypted",
                        "last_inbound_at",
                        "is_anonymized",
                        "updated_at",
                    ]
                )

                if profile.is_blocked:
                    if event:
                        event.status = InboundWebhookEvent.EventStatus.PROCESSED
                        event.processed_at = now
                        event.save(update_fields=["status", "processed_at"])
                    client.send_session_text(
                        normalized,
                        GENERIC_PROMPT_TEXT,
                        event_type=MessageLog.EventType.GENERIC_PROMPT,
                        branch_code=cfg.code,
                    )
                    return {"action": "blocked_customer_generic_prompt"}

                session = MenuSession.unscoped.create(
                    tenant=cfg.tenant,
                    branch=cfg.branch,
                    customer_profile=profile,
                    token=secrets.token_urlsafe(16),
                    expires_at=now + timedelta(hours=2),
                )

            app_url = str(getattr(settings, "WA_APP_URL", "http://localhost:5173") or "").rstrip(
                "/"
            )
            menu_url = f"{app_url}/w/{session.token}"
            reply_body = (
                f"Welcome to {cfg.branch.name}! Open your 2-hour menu link to place a "
                f"Delivery or Takeaway order: {menu_url}\nReply STOP anytime to pause updates."
            )
            res = client.send_session_text(
                normalized,
                reply_body,
                event_type=MessageLog.EventType.MENU_LINK,
                branch_code=cfg.code,
            )
            MessageLog.unscoped.create(
                tenant=cfg.tenant,
                branch=cfg.branch,
                customer_profile=profile,
                direction="OUTBOUND",
                event_type=MessageLog.EventType.MENU_LINK,
                wa_message_id=res.wa_message_id,
                status=MessageLog.DeliveryState.SENT,
                sent_at=now,
            )
            if event:
                event.status = InboundWebhookEvent.EventStatus.PROCESSED
                event.processed_at = now
                event.save(update_fields=["status", "processed_at"])
            return {"action": "menu_link_sent", "branch_code": cfg.code}
        finally:
            reset_current_tenant(prev_tenant)
    except Exception as exc:
        logger.warning("Inbound WhatsApp processing failed: %s", redact_pii(str(exc)))
        if event:
            event.status = InboundWebhookEvent.EventStatus.FAILED
            event.error_code = type(exc).__name__[:64]
            event.processed_at = timezone.now()
            event.save(update_fields=["status", "error_code", "processed_at"])
        raise


def _check_branch_monthly_cap(cfg: BranchWhatsAppConfig | None, branch: Branch) -> bool:
    """Return True if within monthly cap, else pause & notify owner."""
    if not cfg or cfg.monthly_message_cap <= 0:
        return True
    now = timezone.now()
    used = MessageLog.unscoped.filter(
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
    if used < cfg.monthly_message_cap:
        return True

    alert_key = f"smf:wa:cap_alert:{branch.id}:{now.year}-{now.month}"
    if not cache.get(alert_key):
        cache.set(alert_key, True, timeout=86400)
        from apps.orders.services import record_branch_notification_event

        record_branch_notification_event(
            branch=branch,
            event_type="whatsapp_monthly_cap_reached",
        )
    return False


def _record_skipped_log(
    order: Order,
    profile: CustomerProfile | None,
    event_type: str,
    state: str,
) -> MessageLog:
    return MessageLog.unscoped.create(
        tenant=order.tenant,
        branch=order.branch,
        customer_profile=profile,
        order=order,
        direction="OUTBOUND",
        event_type=event_type,
        status=state,
    )


def send_order_lifecycle_message(
    order: Order,
    event_type: str,
    *,
    extra: dict[str, str] | None = None,
    require_24h_window: bool = False,
) -> MessageLog | None:
    """Enforce opt-out, 24h window, monthly cap, and per-order budget before sending."""
    if order.source != OrderSource.WHATSAPP:
        return None
    profile_id = getattr(order, "wa_customer_profile_id", None)
    if not profile_id:
        return None
    profile = CustomerProfile.unscoped.filter(id=profile_id).first()
    if not profile or profile.is_anonymized:
        return None

    # Strict workflow rules & paid-before-receipt check
    if (
        order.order_workflow == OrderWorkflow.DELIVERY
        and event_type == MessageLog.EventType.READY_FOR_PICKUP
    ):
        return None
    if (
        order.order_workflow != OrderWorkflow.DELIVERY
        and event_type == MessageLog.EventType.OUT_FOR_DELIVERY
    ):
        return None
    if (
        event_type == MessageLog.EventType.DELIVERED_RECEIPT
        and order.payment_status != OrderPaymentStatus.PAID
    ):
        return None

    cfg = BranchWhatsAppConfig.unscoped.filter(branch=order.branch).first()
    if cfg:
        toggle_map: dict[str, bool] = {
            MessageLog.EventType.ORDER_CONFIRMED: cfg.send_confirmed_msg,
            MessageLog.EventType.OUT_FOR_DELIVERY: cfg.send_out_for_delivery_msg,
            MessageLog.EventType.READY_FOR_PICKUP: cfg.send_ready_for_pickup_msg,
            MessageLog.EventType.DELIVERED_RECEIPT: cfg.send_delivered_receipt_msg,
            MessageLog.EventType.ORDER_REJECTED: cfg.send_rejected_msg,
        }
        if not toggle_map.get(event_type, True):
            return _record_skipped_log(
                order, profile, event_type, MessageLog.DeliveryState.SKIPPED_DISABLED
            )

    if profile.opted_out:
        return _record_skipped_log(
            order, profile, event_type, MessageLog.DeliveryState.SKIPPED_OPT_OUT
        )

    if require_24h_window and not profile.has_active_24h_window():
        return _record_skipped_log(
            order, profile, event_type, MessageLog.DeliveryState.SKIPPED_WINDOW
        )

    sent_states = [
        MessageLog.DeliveryState.SENT,
        MessageLog.DeliveryState.DELIVERED,
        MessageLog.DeliveryState.READ,
    ]
    # Idempotent per (order, event_type)
    if MessageLog.unscoped.filter(
        order=order, event_type=event_type, status__in=sent_states
    ).exists():
        return None

    # Enforce strict per-order message cap: Delivery <= 3, Takeaway <= 2 (+1 terminal rejection)
    if event_type != MessageLog.EventType.ORDER_REJECTED:
        core_sent = (
            MessageLog.unscoped.filter(
                order=order,
                status__in=sent_states,
                event_type__in=[
                    MessageLog.EventType.ORDER_CONFIRMED,
                    MessageLog.EventType.OUT_FOR_DELIVERY,
                    MessageLog.EventType.READY_FOR_PICKUP,
                    MessageLog.EventType.DELIVERED_RECEIPT,
                ],
            )
            .exclude(event_type=MessageLog.EventType.ORDER_REJECTED)
            .count()
        )
        max_core = 3 if order.order_workflow == OrderWorkflow.DELIVERY else 2
        if core_sent >= max_core:
            return _record_skipped_log(
                order, profile, event_type, MessageLog.DeliveryState.SKIPPED_BUDGET
            )

    if not _check_branch_monthly_cap(cfg, order.branch):
        return _record_skipped_log(order, profile, event_type, MessageLog.DeliveryState.SKIPPED_CAP)

    to_phone = decrypt_text(profile.phone_encrypted)
    if not to_phone:
        return None

    app_url = str(getattr(settings, "WA_APP_URL", "http://localhost:5173") or "").rstrip("/")
    track_url = f"{app_url}/w/o/{order.tracking_token}"
    biz = BusinessSettings.objects.filter(tenant=order.tenant).first()
    restaurant_name = (
        (getattr(biz, "legal_name", "") or "").strip() or order.branch.name or order.tenant.name
    )
    guest_label = (order.guest_label or "").strip() or "Guest"
    extra_data = extra or {}

    if event_type == MessageLog.EventType.ORDER_CONFIRMED:
        template_name = str(
            getattr(settings, "WA_CONFIRM_TEMPLATE_NAME", "servemyfood_order_received")
        )
        params = [guest_label, order.order_number, restaurant_name, track_url]
    elif event_type == MessageLog.EventType.OUT_FOR_DELIVERY:
        template_name = str(
            getattr(settings, "WA_OUT_FOR_DELIVERY_TEMPLATE_NAME", "servemyfood_out_for_delivery")
        )
        rider_first = (extra_data.get("rider_first_name") or "Rider").strip().split()[0]
        delivery_code = extra_data.get("delivery_code") or ""
        params = [guest_label, order.order_number, rider_first, delivery_code]
    elif event_type == MessageLog.EventType.READY_FOR_PICKUP:
        template_name = str(getattr(settings, "WA_PICKUP_TEMPLATE_NAME", "order_pickup"))
        params = [guest_label, order.order_number, restaurant_name]
    elif event_type == MessageLog.EventType.DELIVERED_RECEIPT:
        template_name = str(
            getattr(settings, "WA_RECEIPT_TEMPLATE_NAME", "servemyfood_bill_receipt")
        )
        total_rupees = f"Rs {order.total_paise // 100}.{order.total_paise % 100:02d}"
        params = [guest_label, order.order_number, restaurant_name, total_rupees, track_url]
    elif event_type == MessageLog.EventType.ORDER_REJECTED:
        template_name = str(
            getattr(settings, "WA_REJECTED_TEMPLATE_NAME", "servemyfood_order_rejected")
        )
        reason = redact_pii(
            extra_data.get("reason") or order.rejected_reason or "Rejected by branch"
        )
        params = [order.order_number, reason, restaurant_name]
    else:
        return None

    log_row = MessageLog.unscoped.create(
        tenant=order.tenant,
        branch=order.branch,
        customer_profile=profile,
        order=order,
        direction="OUTBOUND",
        event_type=event_type,
        template_name=template_name,
        status=MessageLog.DeliveryState.QUEUED,
    )

    client = get_whatsapp_client()
    try:
        res = client.send_template(
            to_phone,
            template_name,
            "en_US",
            params,
            event_type=event_type,
            branch_code=cfg.code if cfg else "",
        )
        log_row.wa_message_id = res.wa_message_id
        log_row.status = MessageLog.DeliveryState.SENT
        log_row.sent_at = timezone.now()
        log_row.save(update_fields=["wa_message_id", "status", "sent_at", "updated_at"])
    except (WhatsAppPermanentError, WhatsAppTransientError) as exc:
        log_row.status = MessageLog.DeliveryState.FAILED
        log_row.error_code = exc.code[:64]
        log_row.save(update_fields=["status", "error_code", "updated_at"])
    except Exception as exc:
        log_row.status = MessageLog.DeliveryState.FAILED
        log_row.error_code = type(exc).__name__[:64]
        log_row.save(update_fields=["status", "error_code", "updated_at"])
    return log_row


def place_whatsapp_order(
    session: MenuSession,
    validated_data: dict[str, Any],
) -> tuple[Order, bool]:
    """Create a validated WhatsApp order from an active MenuSession with strict abuse checks."""
    from apps.orders.services import create_order

    now = timezone.now()
    if not session.is_valid(now):
        raise BusinessRuleError("SESSION_EXPIRED", "This menu link has expired.", status_code=410)

    cfg = BranchWhatsAppConfig.unscoped.filter(
        branch=session.branch,
        is_enabled=True,
    ).first()
    if not cfg or not session.branch.is_active or session.tenant.status != Tenant.Status.ACTIVE:
        raise BusinessRuleError(
            "WHATSAPP_DISABLED",
            "WhatsApp ordering is currently disabled for this restaurant.",
            status_code=403,
        )

    # Reject mismatched branch/tenant tampering in request payload
    req_branch_id = validated_data.get("branch_id")
    if req_branch_id and str(req_branch_id) != str(session.branch_id):
        raise PermissionDenied("Session token is locked to a different branch.")

    profile = session.customer_profile
    if profile.is_blocked:
        raise BusinessRuleError(
            "CUSTOMER_BLOCKED",
            "Ordering is unavailable for this account at this branch.",
            status_code=403,
        )

    workflow = validated_data["order_workflow"]
    if workflow not in (OrderWorkflow.DELIVERY, OrderWorkflow.TAKEAWAY):
        raise ValidationError({"order_workflow": "Only DELIVERY and TAKEAWAY are allowed."})

    if workflow == OrderWorkflow.DELIVERY and not cfg.delivery_enabled:
        raise ValidationError({"order_workflow": "Delivery is not enabled for this branch."})
    if workflow == OrderWorkflow.TAKEAWAY and not cfg.takeaway_enabled:
        raise ValidationError({"order_workflow": "Takeaway is not enabled for this branch."})

    payment_method = validated_data["payment_method"]
    if payment_method not in ("CASH", "UPI"):
        raise ValidationError({"payment_method": "Payment method must be CASH or UPI."})
    if payment_method == "CASH" and not cfg.allow_cod:
        raise BusinessRuleError(
            "COD_DISABLED",
            "Cash payment is currently disabled; please select UPI.",
            status_code=400,
        )

    delivery_address = (validated_data.get("delivery_address") or "").strip()
    delivery_landmark = (validated_data.get("delivery_landmark") or "").strip()
    delivery_area = (validated_data.get("delivery_area") or "").strip()
    delivery_lat = validated_data.get("delivery_lat")
    delivery_lng = validated_data.get("delivery_lng")

    if workflow == OrderWorkflow.DELIVERY:
        if len(delivery_address) < 5:
            raise ValidationError(
                {"delivery_address": "Delivery address is required (at least 5 characters)."}
            )
        allowed_areas = [str(a).strip().lower() for a in (cfg.allowed_delivery_areas or []) if a]
        if allowed_areas:
            if not delivery_area or delivery_area.lower() not in allowed_areas:
                raise BusinessRuleError(
                    "AREA_NOT_SERVICEABLE",
                    "Selected delivery area is outside our delivery zones.",
                    status_code=400,
                )
        if (
            delivery_lat is not None
            and delivery_lng is not None
            and cfg.branch_lat is not None
            and cfg.branch_lng is not None
        ):
            distance = haversine_km(
                float(cfg.branch_lat),
                float(cfg.branch_lng),
                float(delivery_lat),
                float(delivery_lng),
            )
            max_km = float(cfg.delivery_radius_km or 0)
            if max_km > 0 and distance > max_km:
                raise BusinessRuleError(
                    "OUT_OF_DELIVERY_RADIUS",
                    f"Location is outside our {max_km:.1f} km delivery radius.",
                    status_code=400,
                )

    idempotency_key = (validated_data.get("idempotency_key") or "").strip()
    if idempotency_key:
        existing = (
            Order.unscoped.filter(branch=session.branch, idempotency_key=idempotency_key)
            .prefetch_related("items")
            .first()
        )
        if existing:
            return existing, False

    prev_tenant = set_current_tenant(session.tenant)
    try:
        with transaction.atomic():
            # Abuse checks
            open_statuses = [
                OrderStatus.PENDING_APPROVAL,
                OrderStatus.AWAITING_PAYMENT,
                OrderStatus.PLACED,
                OrderStatus.PREPARING,
                OrderStatus.READY,
                OrderStatus.SERVED,
            ]
            open_count = Order.unscoped.filter(
                tenant=session.tenant,
                branch=session.branch,
                wa_customer_profile=profile,
                status__in=open_statuses,
            ).count()
            if open_count >= cfg.max_open_orders_per_customer:
                raise BusinessRuleError(
                    "MAX_OPEN_ORDERS",
                    "You have reached the maximum open orders limit at this branch.",
                    status_code=429,
                )

            day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
            today_count = Order.unscoped.filter(
                tenant=session.tenant,
                branch=session.branch,
                wa_customer_profile=profile,
                placed_at__gte=day_start,
            ).count()
            if today_count >= cfg.max_orders_per_day:
                raise BusinessRuleError(
                    "MAX_DAILY_ORDERS",
                    "Daily WhatsApp order limit reached for this branch.",
                    status_code=429,
                )

            completed_count = Order.unscoped.filter(
                tenant=session.tenant,
                branch=session.branch,
                wa_customer_profile=profile,
                status=OrderStatus.COMPLETED,
            ).count()

            tracking_token = secrets.token_urlsafe(24)
            fee = int(cfg.delivery_fee_paise) if workflow == OrderWorkflow.DELIVERY else 0
            guest_label = (validated_data.get("guest_label") or profile.display_name or "Guest")[
                :20
            ]

            # Create tentatively as PENDING_APPROVAL to compute authoritative server price
            order = create_order(
                branch=session.branch,
                items_data=validated_data["items"],
                order_workflow=workflow,
                notes=validated_data.get("notes") or "",
                source=OrderSource.WHATSAPP,
                initial_status=OrderStatus.PENDING_APPROVAL,
                payment_status=OrderPaymentStatus.UNPAID,
                tracking_token=tracking_token,
                idempotency_key=idempotency_key,
                guest_label=guest_label,
                guest_phone="",
                wa_customer_profile=profile,
                delivery_fee_paise=fee,
                delivery_status=(
                    DeliveryStatus.PENDING_ASSIGN
                    if workflow == OrderWorkflow.DELIVERY
                    else DeliveryStatus.NONE
                ),
                delivery_address=delivery_address if workflow == OrderWorkflow.DELIVERY else "",
                delivery_landmark=delivery_landmark if workflow == OrderWorkflow.DELIVERY else "",
                delivery_area=delivery_area if workflow == OrderWorkflow.DELIVERY else "",
                delivery_lat=delivery_lat if workflow == OrderWorkflow.DELIVERY else None,
                delivery_lng=delivery_lng if workflow == OrderWorkflow.DELIVERY else None,
            )

            server_total = order.total_paise
            if cfg.min_order_paise > 0 and server_total < cfg.min_order_paise:
                raise BusinessRuleError(
                    "BELOW_MIN_ORDER",
                    f"Minimum order amount is Rs {cfg.min_order_paise / 100:.2f}.",
                    status_code=400,
                )

            if (
                payment_method == "CASH"
                and completed_count == 0
                and cfg.first_order_cash_cap_paise > 0
                and server_total > cfg.first_order_cash_cap_paise
            ):
                raise BusinessRuleError(
                    "FIRST_ORDER_CASH_CAP",
                    "Order exceeds the first-order cash limit; please pay via UPI or reduce items.",
                    status_code=400,
                )

            # Auto-accept check (>= 2 completed orders and total strictly below cap)
            if (
                cfg.auto_accept
                and completed_count >= 2
                and server_total < cfg.auto_accept_cap_paise
            ):
                caps = getattr(session.branch, "capabilities", None)
                is_pay_first = bool(caps and caps.payment_timing == PaymentTiming.PAY_FIRST)
                target_status = OrderStatus.AWAITING_PAYMENT if is_pay_first else OrderStatus.PLACED
                order.status = target_status
                order.save(update_fields=["status"])
                if target_status == OrderStatus.PLACED:
                    order.items.filter(status="PENDING").update(status="COOKING", is_fired=True)

            if delivery_address:
                profile.saved_address_encrypted = encrypt_text(delivery_address)
            if delivery_landmark:
                profile.saved_landmark_encrypted = encrypt_text(delivery_landmark)
            if guest_label and guest_label != "Guest":
                profile.display_name = guest_label
            profile.save(
                update_fields=[
                    "saved_address_encrypted",
                    "saved_landmark_encrypted",
                    "display_name",
                    "updated_at",
                ]
            )
            session.last_used_at = now
            session.save(update_fields=["last_used_at", "updated_at"])

            if order.status in (OrderStatus.PLACED, OrderStatus.AWAITING_PAYMENT):
                transaction.on_commit(
                    lambda: send_order_lifecycle_message(
                        order, MessageLog.EventType.ORDER_CONFIRMED
                    )
                )

        return order, True
    except IntegrityError as exc:
        if idempotency_key:
            existing = Order.unscoped.filter(
                branch=session.branch, idempotency_key=idempotency_key
            ).first()
            if existing:
                return existing, False
        raise exc
    finally:
        reset_current_tenant(prev_tenant)


def anonymize_customer_profile(
    profile: CustomerProfile,
    *,
    actor=None,
    request=None,
    reason: str = "retention_policy",
) -> None:
    """Scrub customer PII (phone + address) while leaving financial BillInvoices intact."""
    now = timezone.now()
    profile.phone_encrypted = ""
    profile.saved_address_encrypted = ""
    profile.saved_landmark_encrypted = ""
    profile.display_name = ""
    profile.is_anonymized = True
    profile.anonymized_at = now
    profile.save(
        update_fields=[
            "phone_encrypted",
            "saved_address_encrypted",
            "saved_landmark_encrypted",
            "display_name",
            "is_anonymized",
            "anonymized_at",
            "updated_at",
        ]
    )

    Order.unscoped.filter(wa_customer_profile=profile).update(
        guest_label="Removed",
        guest_phone="",
        delivery_address="",
        delivery_landmark="",
        delivery_area="",
        delivery_lat=None,
        delivery_lng=None,
    )

    log_audit_event(
        action="whatsapp.customer_pii_removed",
        entity_type="CustomerProfile",
        entity_id=str(profile.id),
        actor=actor,
        tenant=profile.tenant,
        before_state={"is_anonymized": False},
        after_state={"is_anonymized": True, "reason": redact_pii(reason)},
        request=request,
    )


def run_pii_retention_cleanup(now=None) -> int:
    """Anonymize WhatsApp CustomerProfiles whose retention window has elapsed."""
    ref = now or timezone.now()
    anonymized_count = 0
    for cfg in BranchWhatsAppConfig.unscoped.select_related("tenant", "branch"):
        cutoff = ref - timedelta(days=int(cfg.retention_days or 90))
        profiles = CustomerProfile.unscoped.filter(
            tenant=cfg.tenant,
            is_anonymized=False,
        )
        for prof in profiles:
            has_recent_order = Order.unscoped.filter(
                wa_customer_profile=prof,
                placed_at__gt=cutoff,
            ).exists()
            has_open_order = Order.unscoped.filter(
                wa_customer_profile=prof,
                status__in=[
                    OrderStatus.PENDING_APPROVAL,
                    OrderStatus.AWAITING_PAYMENT,
                    OrderStatus.PLACED,
                    OrderStatus.PREPARING,
                    OrderStatus.READY,
                    OrderStatus.SERVED,
                ],
            ).exists()
            has_old_completed = Order.unscoped.filter(
                wa_customer_profile=prof,
                status__in=[OrderStatus.COMPLETED, OrderStatus.CANCELLED],
                updated_at__lte=cutoff,
            ).exists()
            if not has_open_order and not has_recent_order and has_old_completed:
                anonymize_customer_profile(prof, reason="scheduled_retention")
                anonymized_count += 1
    return anonymized_count


def send_pending_approval_reminders(now=None) -> int:
    """Notify branch managers when WhatsApp PENDING_APPROVAL orders exceed reminder minutes."""
    from apps.orders.services import record_branch_notification_event

    ref = now or timezone.now()
    sent_count = 0
    for cfg in BranchWhatsAppConfig.unscoped.select_related("branch", "tenant").filter(
        is_enabled=True
    ):
        mins = max(1, int(cfg.accept_reminder_minutes or 5))
        cutoff = ref - timedelta(minutes=mins)
        stale_orders = Order.unscoped.filter(
            branch=cfg.branch,
            source=OrderSource.WHATSAPP,
            status=OrderStatus.PENDING_APPROVAL,
            placed_at__lte=cutoff,
            wa_reminder_sent_at__isnull=True,
        )
        for order in stale_orders:
            order.wa_reminder_sent_at = ref
            order.save(update_fields=["wa_reminder_sent_at", "updated_at"])
            record_branch_notification_event(
                branch=cfg.branch,
                event_type="whatsapp_pending_reminder",
                order=order,
                target_label="WhatsApp",
            )
            sent_count += 1
    return sent_count
