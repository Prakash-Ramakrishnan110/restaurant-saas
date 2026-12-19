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
    header_components: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Sends a Meta WhatsApp Cloud API template message with optional header and body parameters."""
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
    components: list[dict[str, Any]] = []
    if header_components:
        components.extend(header_components)
    components.append(
        {
            "type": "body",
            "parameters": [{"type": "text", "text": val} for val in body_parameters],
        }
    )
    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone,
        "type": "template",
        "template": {
            "name": template_name.strip(),
            "language": {"code": "en"},
            "components": components,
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


def _upload_whatsapp_media(
    file_bytes: bytes,
    filename: str,
    mime_type: str = "application/pdf",
) -> str:
    """Upload a media buffer (PDF or image) to Meta WhatsApp Media API and return its media_id."""
    access_token = (getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") or "").strip()
    phone_number_id = (getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "") or "").strip()
    api_version = (getattr(settings, "WHATSAPP_API_VERSION", "") or "v22.0").strip()

    boundary = f"----ServeMyFoodBoundary{uuid.uuid4().hex}"
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="messaging_product"\r\n\r\nwhatsapp\r\n'.encode(),
        f'--{boundary}\r\nContent-Disposition: form-data; name="type"\r\n\r\n{mime_type}\r\n'.encode(),
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f"Content-Type: {mime_type}\r\n\r\n"
        ).encode(),
        file_bytes,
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


def _upload_whatsapp_pdf(pdf_bytes: bytes, filename: str) -> str:
    """Upload a PDF buffer to Meta WhatsApp Media API and return its media_id."""
    return _upload_whatsapp_media(pdf_bytes, filename, mime_type="application/pdf")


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
    review_url: str = "",
    ebill_url: str = "",
    date_str: str = "",
) -> dict[str, Any]:
    """Send WhatsApp bill: eBill + feedback template if configured, else 80mm PDF template."""
    ebill_template = (getattr(settings, "WHATSAPP_EBILL_TEMPLATE_NAME", "") or "").strip()
    if ebill_template and ebill_url:
        result = _send_whatsapp_template(
            phone=phone,
            template_name=ebill_template,
            body_parameters=[
                (restaurant_name or "ServeMyFood")[:60],
                f"Rs.{amount_rupees}"[:24],
                (date_str or invoice_number)[:32],
                ebill_url[:240],
            ],
        )
        result["ebill_url"] = ebill_url
        result["pdf_attached"] = False
        return result

    if pdf_bytes:
        safe_inv = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(invoice_number or "bill"))
        filename = f"{safe_inv}.pdf"
        pdf_template = (getattr(settings, "WHATSAPP_BILL_PDF_TEMPLATE_NAME", "") or "").strip()
        try:
            media_id = _upload_whatsapp_pdf(pdf_bytes, filename)
            if pdf_template:
                result = _send_whatsapp_template(
                    phone=phone,
                    template_name=pdf_template,
                    header_components=[
                        {
                            "type": "header",
                            "parameters": [
                                {
                                    "type": "document",
                                    "document": {"id": media_id, "filename": filename},
                                }
                            ],
                        }
                    ],
                    body_parameters=[
                        (restaurant_name or "ServeMyFood")[:60],
                        str(invoice_number)[:40],
                        str(amount_rupees)[:20],
                        (ebill_url or review_url or "Thank you for visiting!")[:200],
                    ],
                )
                result["pdf_attached"] = True
                return result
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
    result["pdf_attached"] = False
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


def send_whatsapp_out_for_delivery(
    *,
    phone: str,
    order_number: str,
    restaurant_name: str,
    rider_name: str = "",
) -> dict[str, Any]:
    """Sends an out-for-delivery WhatsApp notification using servemyfood_out_for_delivery."""
    template_name = (
        getattr(settings, "WHATSAPP_OUT_FOR_DELIVERY_TEMPLATE_NAME", "")
        or "servemyfood_out_for_delivery"
    )
    return _send_whatsapp_template(
        phone=phone,
        template_name=template_name,
        body_parameters=[
            str(order_number)[:40],
            (restaurant_name or "ServeMyFood")[:60],
            (rider_name or "Our delivery partner")[:40],
        ],
    )


def generate_default_offer_banner_png(restaurant_name: str, offer_text: str) -> bytes:
    """Generate a clean 1200x630 ServeMyFood-branded Offer Banner PNG."""
    import io
    import textwrap

    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (1200, 630), color=(11, 31, 59))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, 1200, 18], fill=(255, 106, 0))
    draw.rectangle([0, 612, 1200, 630], fill=(255, 106, 0))
    draw.rounded_rectangle(
        [60, 65, 1140, 565], radius=28, fill=(18, 46, 86), outline=(255, 106, 0), width=4
    )

    font_lg = ImageFont.load_default(size=52)
    font_md = ImageFont.load_default(size=36)
    font_sm = ImageFont.load_default(size=24)

    draw.text((600, 130), "SPECIAL OFFER", fill=(255, 140, 50), font=font_sm, anchor="mm")
    draw.text(
        (600, 195),
        (restaurant_name or "ServeMyFood")[:36],
        fill=(255, 255, 255),
        font=font_lg,
        anchor="mm",
    )

    wrapped = textwrap.wrap((offer_text or "Special Offer today!").strip(), width=38)[:4]
    y = 290
    for line in wrapped:
        draw.text((600, y), line, fill=(255, 236, 209), font=font_md, anchor="mm")
        y += 50

    draw.text(
        (600, 515),
        "Order now or visit us today  •  ServeMyFood",
        fill=(180, 198, 224),
        font=font_sm,
        anchor="mm",
    )

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def send_whatsapp_special_offer(
    *,
    phone: str,
    restaurant_name: str,
    offer_text: str,
    image_bytes: bytes | None = None,
    image_filename: str = "offer.png",
    image_mime: str = "image/png",
) -> dict[str, Any]:
    """Sends a festival or special offer message via Meta WhatsApp Cloud API marketing template."""
    template_name = (
        getattr(settings, "WHATSAPP_OFFER_TEMPLATE_NAME", "") or "servemyfood_special_offer"
    )
    import re

    clean_offer = re.sub(r"[\r\n\t]+", " | ", offer_text or "Special Offer today!")
    clean_offer = clean_offer.replace("*", "")
    clean_offer = re.sub(r"\s{2,}", " ", clean_offer).strip(" |")

    body_params = [
        (restaurant_name or "ServeMyFood")[:60],
        (clean_offer or "Special Offer today!")[:240],
    ]

    header_components: list[dict[str, Any]] | None = None
    try:
        banner_bytes = image_bytes or generate_default_offer_banner_png(restaurant_name, offer_text)
        media_id = _upload_whatsapp_media(banner_bytes, image_filename, mime_type=image_mime)
        header_components = [
            {
                "type": "header",
                "parameters": [{"type": "image", "image": {"id": media_id}}],
            }
        ]
    except Exception as exc:
        logger.warning("Could not upload WhatsApp offer image: %s", exc)

    if header_components:
        try:
            res = _send_whatsapp_template(
                phone=phone,
                template_name=template_name,
                body_parameters=body_params,
                header_components=header_components,
            )
            res["image_attached"] = True
            return res
        except BusinessRuleError as exc:
            logger.warning("Offer template with image header failed (%s); retrying text-only.", exc)

    res = _send_whatsapp_template(
        phone=phone,
        template_name=template_name,
        body_parameters=body_params,
    )
    res["image_attached"] = False
    return res


def send_whatsapp_table_reservation(
    *,
    phone: str,
    guest_name: str,
    restaurant_name: str,
    table_label: str,
    party_size: int,
    reserved_for_str: str,
) -> dict[str, Any]:
    """Sends a table reservation confirmation via Meta WhatsApp Cloud API template."""
    template_name = (
        getattr(settings, "WHATSAPP_RESERVATION_TEMPLATE_NAME", "") or "servemyfood_table_reservation"
    )
    clean_rest = (restaurant_name or "ServeMyFood")[:60]
    header_components = [
        {
            "type": "header",
            "parameters": [{"type": "text", "text": clean_rest}],
        }
    ]
    body_params = [
        (guest_name or "Guest")[:40],
        clean_rest,
        (table_label or "Any Table")[:30],
        str(max(1, party_size)),
        (reserved_for_str or "")[:40],
    ]
    return _send_whatsapp_template(
        phone=phone,
        template_name=template_name,
        body_parameters=body_params,
        header_components=header_components,
    )


def send_whatsapp_daily_closing_report(
    *,
    phone: str,
    restaurant_name: str,
    report_date_str: str,
    sales_summary_str: str,
    breakdown_str: str,
) -> dict[str, Any]:
    """Send the Daily Closing Report summary to an owner via Meta WhatsApp template."""
    template_name = (
        getattr(settings, "WHATSAPP_DAILY_CLOSING_TEMPLATE_NAME", "")
        or "daily_closing_report"
    )
    body_params = [
        (restaurant_name or "ServeMyFood")[:60],
        (report_date_str or "")[:30],
        (sales_summary_str or "Rs.0.00 (0 bills)")[:60],
        (breakdown_str or "No breakdown available")[:200],
    ]
    return _send_whatsapp_template(
        phone=phone,
        template_name=template_name,
        body_parameters=body_params,
    )


def resolve_branch_owner_report_phones(branch: Any) -> list[str]:
    """Resolve owner/manager WhatsApp numbers for a branch daily closing report."""
    import re

    raw = (getattr(branch, "owner_report_whatsapp_numbers", "") or "").strip()
    candidates = [p.strip() for p in re.split(r"[,;\n]+", raw) if p.strip()] if raw else []
    if not candidates:
        from apps.accounts.models import Membership

        owner_membership = (
            Membership.objects.filter(
                tenant=branch.tenant,
                role="OWNER",
                is_active=True,
            )
            .select_related("user")
            .first()
        )
        owner_phone = ""
        if owner_membership and getattr(owner_membership, "user", None):
            owner_phone = (getattr(owner_membership.user, "phone", "") or "").strip()
        fallback = owner_phone or (getattr(branch, "phone", "") or "").strip() or (
            getattr(branch.tenant, "phone", "") or ""
        ).strip()
        if fallback:
            candidates = [fallback]

    deduped: list[str] = []
    seen: set[str] = set()
    for p in candidates:
        norm = normalize_whatsapp_phone(p)
        if norm and len(norm) >= 10 and norm not in seen:
            seen.add(norm)
            deduped.append(p)
    return deduped


def send_branch_daily_closing_report(
    branch: Any,
    *,
    shift: Any | None = None,
    force: bool = False,
    override_phones: list[str] | None = None,
) -> dict[str, Any]:
    """Build today's branch closing summary and send it via WhatsApp to owner number(s)."""
    import zoneinfo
    from django.utils import timezone as dj_tz
    from apps.orders.services import get_today_report

    if not is_whatsapp_configured():
        return {"sent": False, "reason": "WHATSAPP_NOT_CONFIGURED"}

    phones = override_phones if override_phones else resolve_branch_owner_report_phones(branch)
    if not phones:
        return {"sent": False, "reason": "NO_OWNER_PHONE"}

    report = get_today_report(branch.tenant, branch=branch)
    total_paise = int(
        report.get("net_sales_paise")
        if report.get("net_sales_paise") is not None
        else (report.get("sales_paise") or report.get("gross_sales_paise") or 0)
    )
    bills_count = int(report.get("settled_invoices_count") or 0)

    if not force and getattr(branch, "owner_report_skip_zero_sales", True):
        if total_paise == 0 and bills_count == 0:
            return {"sent": False, "reason": "ZERO_SALES_SKIPPED"}

    tz_name = getattr(branch.tenant, "timezone", None) or "Asia/Kolkata"
    try:
        tz = zoneinfo.ZoneInfo(tz_name)
    except Exception:
        tz = zoneinfo.ZoneInfo("Asia/Kolkata")
    local_today = dj_tz.now().astimezone(tz).date()

    payments = report.get("sales_by_payment_method") or {}
    cash_rs = f"{int(payments.get('CASH') or 0) / 100:,.0f}"
    upi_rs = f"{int(payments.get('UPI') or 0) / 100:,.0f}"
    card_rs = f"{int(payments.get('CARD') or 0) / 100:,.0f}"
    parts = [f"Cash Rs.{cash_rs}", f"UPI Rs.{upi_rs}", f"Card Rs.{card_rs}"]

    top_items = report.get("top_items") or []
    top_names = [str(item.get("item_name") or "").strip() for item in top_items[:2] if item.get("item_name")]
    if top_names:
        parts.append(f"Top: {', '.join(top_names)}")

    if shift is not None:
        expected = getattr(shift, "expected_cash_paise", None)
        actual = getattr(shift, "actual_cash_paise", None)
        if expected is not None and actual is not None:
            variance_paise = int(actual) - int(expected)
            if variance_paise != 0:
                sign = "+" if variance_paise > 0 else "-"
                parts.append(f"Cash Var: {sign}Rs.{abs(variance_paise) / 100:,.0f}")

    tenant_name = (getattr(branch.tenant, "name", "") or "").strip()
    branch_name = (getattr(branch, "name", "") or "").strip()
    display_name = (
        tenant_name
        if not branch_name or branch_name.lower() in tenant_name.lower()
        else f"{tenant_name} ({branch_name})"
    )

    sales_summary = f"Rs.{total_paise / 100:,.2f} ({bills_count} bills)"
    breakdown = " | ".join(parts)
    date_str = local_today.strftime("%d %b %Y")

    results = []
    sent_count = 0
    for target in phones:
        res = send_whatsapp_daily_closing_report(
            phone=target,
            restaurant_name=display_name,
            report_date_str=date_str,
            sales_summary_str=sales_summary,
            breakdown_str=breakdown,
        )
        results.append({"phone": target, **res})
        if res.get("sent"):
            sent_count += 1

    if sent_count > 0:
        branch.owner_report_last_sent_date = local_today
        branch.save(update_fields=["owner_report_last_sent_date", "updated_at"])

    return {
        "sent": sent_count > 0,
        "sent_count": sent_count,
        "recipients": results,
    }


def send_whatsapp_text(*, phone: str, message: str) -> dict[str, Any]:
    """Send a plain-text WhatsApp message within an open 24h customer-service window."""
    if not is_whatsapp_configured():
        return {"sent": False, "reason": "WHATSAPP_NOT_CONFIGURED"}

    to_phone = normalize_whatsapp_phone(phone)
    token = (getattr(settings, "WHATSAPP_ACCESS_TOKEN", "") or "").strip()
    phone_id = (getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "") or "").strip()
    url = f"https://graph.facebook.com/v22.0/{phone_id}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone,
        "type": "text",
        "text": {"body": message[:4000]},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        return {"sent": True, "response": body}
    except Exception as exc:
        logger.warning("WhatsApp text send failed: %s", exc)
        return {"sent": False, "reason": str(exc)}
