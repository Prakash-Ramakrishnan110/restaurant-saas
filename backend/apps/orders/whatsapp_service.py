import json
import re
import urllib.error
import urllib.request
from typing import Any

from django.conf import settings

from apps.core.exceptions import BusinessRuleError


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


def send_whatsapp_bill_receipt(
    *,
    phone: str,
    restaurant_name: str,
    invoice_number: str,
    amount_rupees: str,
) -> dict[str, Any]:
    """Sends a paid bill receipt via Meta WhatsApp Cloud API utility template."""
    access_token = (getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") or "").strip()
    phone_number_id = (getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "") or "").strip()
    template_name = (
        getattr(settings, "WHATSAPP_BILL_TEMPLATE_NAME", "") or "servemyfood_bill_receipt"
    ).strip()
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
            "name": template_name,
            "language": {"code": "en"},
            "components": [
                {
                    "type": "body",
                    "parameters": [
                        {"type": "text", "text": (restaurant_name or "ServeMyFood")[:60]},
                        {"type": "text", "text": str(invoice_number)[:40]},
                        {"type": "text", "text": str(amount_rupees)[:20]},
                    ],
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
        err_msg = "Failed to send WhatsApp receipt."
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
