import json
import logging
import re
import urllib.error
import urllib.request
import uuid
from typing import Any

from django.conf import settings

from apps.core.exceptions import BusinessRuleError

logger = logging.getLogger(__name__)


def is_whatsapp_configured() -> bool:
    """Return True when WhatsApp Cloud API credentials are configured."""
    token = (getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") or "").strip()
    phone_id = (getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "") or "").strip()
    return bool(token and phone_id)


def normalize_whatsapp_phone(phone: str) -> str:
    """Normalizes a customer phone number to E.164 digits (defaults 10-digit numbers to India +91)."""
    digits = re.sub(r"\D+", "", (phone or "").strip())
    if digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if len(digits) == 10:
        digits = f"91{digits}"
    if len(digits) < 10 or len(digits) > 15:
        raise BusinessRuleError(
            "INVALID_PHONE",
            "Enter a valid 10-digit mobile number (or include country code).",
            status_code=400,
        )
    return digits


def _send_whatsapp_template(
    *,
    phone: str,
    template_name: str,
    body_parameters: list[str],
) -> dict[str, Any]:
    """Sends a Meta WhatsApp Cloud API template message with body text parameters."""
    access_token = (getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") or "").strip()
    phone_number_id = (getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "") or "").strip()
    api_version = (getattr(settings, "WHATSAPP_API_VERSION", "") or "v22.0").strip()

    if not access_token or not phone_number_id:
        raise BusinessRuleError(
            "WHATSAPP_NOT_CONFIGURED",
            "WhatsApp Cloud API credentials are not configured on the server.",
            status_code=503,
        )

    to_phone = normalize_whatsapp_phone(phone)
    url = f"https://graph.facebook.com/{api_version}/{phone_number_id}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone,
        "type": "template",
        "template": {
            "name": template_name.strip(),
            "language": {"code": "en"},
            "components": [
                {
                    "type": "body",
                    "parameters": [{"type": "text", "text": val} for val in body_parameters],
                }
            ],
        },
    }

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            body = json.loads(resp.read().decode("utf-8") or "{}")
            messages = body.get("messages") or []
            msg_id = messages[0].get("id", "") if messages else ""
            return {"sent": True, "to": to_phone, "message_id": msg_id}
    except urllib.error.HTTPError as exc:
        err_msg = "Failed to send WhatsApp message."
        try:
            err_body = json.loads(exc.read().decode("utf-8") or "{}")
            err_msg = err_body.get("error", {}).get("message") or err_msg
        except Exception:
            pass
        raise BusinessRuleError("WHATSAPP_SEND_FAILED", err_msg, status_code=502) from exc
    except Exception as exc:
        raise BusinessRuleError(
            "WHATSAPP_SEND_FAILED",
            "Unable to reach WhatsApp Cloud API right now.",
            status_code=502,
        ) from exc


def _upload_whatsapp_pdf(pdf_bytes: bytes, filename: str) -> str:
    """Upload a PDF buffer to Meta WhatsApp Media API and return its media_id."""
    access_token = (getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") or "").strip()
    phone_number_id = (getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "") or "").strip()
    api_version = (getattr(settings, "WHATSAPP_API_VERSION", "") or "v22.0").strip()

    boundary = f"----ServeMyFoodBoundary{uuid.uuid4().hex}"
    parts = [
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"messaging_product\"\r\n\r\nwhatsapp\r\n".encode(),
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\napplication/pdf\r\n".encode(),
        (
            f"--{boundary}\r\n"
            f"Content-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\n"
            f"Content-Type: application/pdf\r\n\r\n"
        ).encode(),
        pdf_bytes,
        f"\r\n--{boundary}--\r\n".encode(),
    ]
    body_bytes = b"".join(parts)

    url = f"https://graph.facebook.com/{api_version}/{phone_number_id}/media"
    req = urllib.request.Request(
        url,
        data=body_bytes,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8") or "{}")
    media_id = str(data.get("id") or "").strip()
    if not media_id:
        raise RuntimeError("WhatsApp Media API did not return a media id.")
    return media_id


def _send_whatsapp_document(
    *,
    phone: str,
    media_id: str,
    filename: str,
    caption: str = "",
) -> str:
    """Send a PDF document message via WhatsApp Cloud API (requires active 24h window)."""
    access_token = (getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") or "").strip()
    phone_number_id = (getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "") or "").strip()
    api_version = (getattr(settings, "WHATSAPP_API_VERSION", "") or "v22.0").strip()

    to_phone = normalize_whatsapp_phone(phone)
    url = f"https://graph.facebook.com/{api_version}/{phone_number_id}/messages"
    doc_payload: dict[str, Any] = {"id": media_id, "filename": filename}
    if caption:
        doc_payload["caption"] = caption[:1024]

    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone,
        "type": "document",
        "document": doc_payload,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        body = json.loads(resp.read().decode("utf-8") or "{}")
        messages = body.get("messages") or []
        return str(messages[0].get("id", "")) if messages else ""


def send_whatsapp_bill_receipt(
    *,
    phone: str,
    restaurant_name: str,
    invoice_number: str,
    amount_rupees: str,
    pdf_bytes: bytes | None = None,
    pdf_caption: str = "",
) -> dict[str, Any]:
    """Send 80mm PDF receipt as one clean message; fall back to utility template if 24h window is closed."""
    pdf_attached = False
    if pdf_bytes:
        safe_inv = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(invoice_number or "bill"))
        filename = f"{safe_inv}_80mm.pdf"
        try:
            media_id = _upload_whatsapp_pdf(pdf_bytes, filename)
            doc_msg_id = _send_whatsapp_document(
                phone=phone,
                media_id=media_id,
                filename=filename,
                caption=pdf_caption,
            )
            return {
                "sent": True,
                "to": normalize_whatsapp_phone(phone),
                "message_id": doc_msg_id,
                "document_message_id": doc_msg_id,
                "pdf_attached": True,
            }
        except Exception as exc:
            logger.warning(
                "Could not send 80mm PDF directly for %s (%s); falling back to template.",
                invoice_number,
                exc,
            )

    template_name = (
        getattr(settings, "WHATSAPP_BILL_TEMPLATE_NAME", "") or "servemyfood_bill_receipt"
    )
    result = _send_whatsapp_template(
        phone=phone,
        template_name=template_name,
        body_parameters=[
            (restaurant_name or "ServeMyFood")[:60],
            str(invoice_number)[:40],
            str(amount_rupees)[:20],
        ],
    )
    result["pdf_attached"] = pdf_attached
    return result


def send_whatsapp_order_ready(
    *,
    phone: str,
    guest_name: str,
    order_number: str,
    restaurant_name: str,
) -> dict[str, Any]:
    """Sends an order-ready pickup notification via Meta WhatsApp Cloud API utility template."""
    template_name = (
        getattr(settings, "WHATSAPP_ORDER_READY_TEMPLATE_NAME", "") or "servemyfood_order_ready"
    )
    return _send_whatsapp_template(
        phone=phone,
        template_name=template_name,
        body_parameters=[
            (guest_name or "Guest")[:40],
            str(order_number)[:40],
            (restaurant_name or "ServeMyFood")[:60],
        ],
    )


def send_whatsapp_special_offer(
    *,
    phone: str,
    restaurant_name: str,
    offer_text: str,
) -> dict[str, Any]:
    """Sends a festival or special offer message via Meta WhatsApp Cloud API marketing template."""
    template_name = (
        getattr(settings, "WHATSAPP_OFFER_TEMPLATE_NAME", "") or "servemyfood_special_offer"
    )
    return _send_whatsapp_template(
        phone=phone,
        template_name=template_name,
        body_parameters=[
            (restaurant_name or "ServeMyFood")[:60],
            (offer_text or "Special Offer today!")[:240],
        ],
    )
