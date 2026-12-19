import hashlib
import hmac
import logging
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.orders.models import (
    BillInvoice,
    FeedbackSuggestionType,
    Order,
    OrderFeedback,
)
from apps.orders.whatsapp_service import send_whatsapp_text
from apps.tenants.models import BusinessSettings

logger = logging.getLogger(__name__)


class PublicEBillView(APIView):
    """Public read-only digital eBill page payload by 128-bit BillInvoice UUID."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [AnonRateThrottle]

    def get(self, request: Request, invoice_id: str) -> Response:
        invoice = (
            BillInvoice.unscoped.filter(id=invoice_id)
            .select_related("tenant", "branch", "table_session__table")
            .first()
        )
        if not invoice:
            raise NotFound("eBill not found.")

        biz = BusinessSettings.unscoped.filter(tenant=invoice.tenant).first()
        display_name = (
            (getattr(biz, "brand_name", "") or "").strip()
            or getattr(invoice.tenant, "name", None)
            or invoice.branch.name
        )
        logo_url = str(getattr(biz, "logo_url", "") or "").strip()
        if not logo_url and getattr(biz, "logo", None):
            try:
                logo_url = request.build_absolute_uri(biz.logo.url)
            except Exception:
                logo_url = ""

        table_label = ""
        if invoice.table_session and invoice.table_session.table:
            table_label = invoice.table_session.table.label

        items = invoice.snapshot_lines or []
        loyalty_balance = None
        customer_obj = getattr(invoice, "customer", None) or (
            getattr(invoice.table_session, "customer", None) if invoice.table_session else None
        )
        if customer_obj:
            loyalty_balance = int(getattr(customer_obj, "loyalty_points", 0) or 0)

        return Response(
            {
                "id": str(invoice.id),
                "invoice_number": invoice.invoice_number,
                "created_at": invoice.created_at.isoformat() if invoice.created_at else None,
                "restaurant_name": display_name,
                "legal_name": getattr(biz, "legal_name", "") or display_name,
                "branch_name": invoice.branch.name,
                "registered_address": getattr(biz, "registered_address", "") or "",
                "branch_phone": getattr(invoice.branch, "phone", "") or "",
                "gstin": getattr(biz, "gstin", "") or "",
                "logo_url": logo_url,
                "google_review_url": (getattr(biz, "review_qr_url", "") or "").strip(),
                "instagram_url": (getattr(biz, "instagram_url", "") or "").strip(),
                "youtube_url": (getattr(biz, "youtube_url", "") or "").strip(),
                "facebook_url": (getattr(biz, "facebook_url", "") or "").strip(),
                "table_label": table_label or "Counter / Parcel",
                "payment_method": invoice.payment_method,
                "is_settled": invoice.is_settled,
                "subtotal_paise": int(invoice.subtotal_paise or 0),
                "discount_paise": int(invoice.discount_paise or 0),
                "ac_charge_paise": int(invoice.ac_charge_paise or 0),
                "tax_rate_percent": str(invoice.tax_rate_percent or "0.00"),
                "cgst_paise": int(invoice.cgst_paise or 0),
                "sgst_paise": int(invoice.sgst_paise or 0),
                "tax_paise": int(invoice.tax_paise or 0),
                "total_paise": int(invoice.total_paise or 0),
                "items": items,
                "loyalty_points": loyalty_balance,
            },
            status=status.HTTP_200_OK,
        )


def _find_latest_order_for_phone(digits: str) -> Order | None:
    """Match a guest's WhatsApp digits (with or without 91 prefix) to their most recent Order."""
    if not digits:
        return None
    tail10 = digits[-10:] if len(digits) >= 10 else digits
    return (
        Order.unscoped.filter(guest_phone__endswith=tail10)
        .select_related("tenant", "branch")
        .order_by("-placed_at")
        .first()
    )


def _verify_meta_signature(request: Request) -> bool:
    app_secret = (getattr(settings, "WHATSAPP_APP_SECRET", "") or "").strip()
    if not app_secret:
        if getattr(settings, "DEBUG", False):
            return True
        logger.warning("WHATSAPP_APP_SECRET is not set; rejecting webhook POST in production.")
        return False
    sig_header = request.headers.get("X-Hub-Signature-256", "")
    if not sig_header.startswith("sha256="):
        return False
    expected = hmac.new(
        app_secret.encode("utf-8"),
        request.body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig_header[7:], expected)


class WhatsAppWebhookView(APIView):
    """Meta WhatsApp Cloud API webhook for verification, 1-tap feedback replies, and suggestions."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request: Request) -> HttpResponse:
        mode = request.query_params.get("hub.mode")
        token = request.query_params.get("hub.verify_token")
        challenge = request.query_params.get("hub.challenge", "")
        expected = getattr(settings, "WHATSAPP_WEBHOOK_VERIFY_TOKEN", "servemyfood_wa_verify")
        if mode == "subscribe" and token == expected:
            return HttpResponse(challenge, content_type="text/plain", status=200)
        return HttpResponse("Forbidden", status=403)

    def post(self, request: Request) -> Response:
        logger.info("whatsapp_webhook_post_received")
        if not _verify_meta_signature(request):
            return Response({"detail": "Invalid signature"}, status=status.HTTP_403_FORBIDDEN)

        payload: dict[str, Any] = request.data if isinstance(request.data, dict) else {}
        for entry in payload.get("entry", []) or []:
            for change in entry.get("changes", []) or []:
                value = change.get("value") or {}
                for msg in value.get("messages", []) or []:
                    self._handle_incoming_message(msg)

        return Response({"status": "ok"}, status=status.HTTP_200_OK)

    def _handle_incoming_message(self, msg: dict[str, Any]) -> None:
        from_phone = str(msg.get("from") or "").strip()
        if not from_phone:
            return

        msg_type = str(msg.get("type") or "").lower()
        button_text = ""
        if msg_type == "button":
            button_text = str((msg.get("button") or {}).get("text") or "").strip()
        elif msg_type == "interactive":
            inter = msg.get("interactive") or {}
            btn_reply = inter.get("button_reply") or {}
            button_text = str(btn_reply.get("title") or "").strip()

        if button_text:
            self._handle_feedback_button(from_phone, button_text)
            return

        if msg_type == "text":
            body_text = str((msg.get("text") or {}).get("body") or "").strip()
            if body_text:
                self._handle_followup_text(from_phone, body_text)

    def _handle_feedback_button(self, from_phone: str, button_text: str) -> None:
        norm = button_text.lower()
        if "loved" in norm or "awesome" in norm or "great" in norm:
            rating = 5
            reply = "Thank you for dining with us! 😊 We're thrilled you enjoyed it — see you again soon! 🙏"
        elif "okay" in norm or "good" in norm:
            rating = 4
            reply = "Thank you for visiting! 😊 We appreciate your feedback and hope to serve you even better next time."
        elif "improv" in norm or "issue" in norm:
            rating = 2
            reply = (
                "We're sorry it wasn't 100% perfect! 🙏 Please reply with what we can improve — "
                "our restaurant manager will review it right away."
            )
        else:
            return

        send_whatsapp_text(phone=from_phone, message=reply)
        order = _find_latest_order_for_phone(from_phone)
        if order:
            OrderFeedback.unscoped.update_or_create(
                order=order,
                defaults={
                    "tenant": order.tenant,
                    "branch": order.branch,
                    "food_rating": rating,
                    "service_rating": rating,
                    "comment": f"WhatsApp Feedback: {button_text}",
                    "suggestion_type": FeedbackSuggestionType.OTHER,
                },
            )

    def _handle_followup_text(self, from_phone: str, body_text: str) -> None:
        order = _find_latest_order_for_phone(from_phone)
        if not order:
            return
        cutoff = timezone.now() - timedelta(minutes=45)
        fb = OrderFeedback.unscoped.filter(order=order, created_at__gte=cutoff).first()
        if fb and fb.food_rating <= 3:
            existing = (fb.comment or "").strip()
            fb.comment = f"{existing} | Guest note: {body_text[:400]}".strip(" |")
            fb.save(update_fields=["comment"])
            send_whatsapp_text(
                phone=from_phone,
                message="Thank you for sharing your feedback! Our manager has received your note.",
            )
