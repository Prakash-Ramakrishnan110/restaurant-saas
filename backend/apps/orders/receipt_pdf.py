"""80mm thermal receipt PDF generator for BillInvoice records."""

from __future__ import annotations

import io
from decimal import Decimal
from typing import Any

from django.utils import timezone
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas


def _fmt_rs(paise: int) -> str:
    return f"Rs. {paise / 100:.2f}"


def _wrap_text(text: str, max_chars: int) -> list[str]:
    words = (text or "").split()
    if not words:
        return [""]
    lines: list[str] = []
    cur = words[0]
    for w in words[1:]:
        if len(cur) + 1 + len(w) <= max_chars:
            cur = f"{cur} {w}"
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)
    return lines


def generate_80mm_invoice_pdf(
    invoice: Any,
    *,
    restaurant_name: str = "ServeMyFood",
    branch_name: str = "",
    address: str = "",
    gstin: str = "",
) -> bytes:
    """Render an 80mm-wide thermal receipt PDF for a BillInvoice and return raw PDF bytes."""
    lines_data = list(getattr(invoice, "snapshot_lines", None) or [])

    # Pre-wrap item names to estimate exact thermal roll height
    wrapped_items: list[tuple[list[str], int, int]] = []
    extra_item_rows = 0
    for row in lines_data:
        name = str(row.get("item_name") or "Item")
        qty = int(row.get("quantity") or 1)
        amt = int(row.get("subtotal_paise") or 0)
        name_lines = _wrap_text(name, 22)
        wrapped_items.append((name_lines, qty, amt))
        extra_item_rows += max(1, len(name_lines))

    page_width = 80 * mm
    page_height = max(130 * mm, (105 + extra_item_rows * 4.8) * mm)
    left = 4 * mm
    right = page_width - 4 * mm
    center = page_width / 2

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(page_width, page_height))
    y = page_height - 6 * mm

    def draw_dashed() -> None:
        nonlocal y
        c.setLineWidth(0.5)
        c.setDash(2, 2)
        c.line(left, y, right, y)
        c.setDash()
        y -= 4 * mm

    # Header
    c.setFont("Helvetica-Bold", 11)
    for hdr_line in _wrap_text((restaurant_name or "ServeMyFood").strip(), 26):
        c.drawCentredString(center, y, hdr_line)
        y -= 4.5 * mm

    c.setFont("Helvetica", 7.5)
    if branch_name:
        c.drawCentredString(center, y, branch_name[:38])
        y -= 3.5 * mm
    if address:
        for addr_line in _wrap_text(address.strip(), 38)[:2]:
            c.drawCentredString(center, y, addr_line)
            y -= 3.5 * mm
    if gstin:
        c.drawCentredString(center, y, f"GSTIN: {gstin.strip()}")
        y -= 3.5 * mm

    y -= 1 * mm
    draw_dashed()

    # Invoice metadata
    created_at = getattr(invoice, "created_at", None) or timezone.now()
    local_dt = timezone.localtime(created_at)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(left, y, f"Bill #: {invoice.invoice_number}")
    y -= 3.8 * mm
    c.setFont("Helvetica", 7.5)
    c.drawString(left, y, f"Date: {local_dt.strftime('%d-%b-%Y %I:%M %p')}")
    y -= 3.8 * mm

    table_session = getattr(invoice, "table_session", None)
    table = getattr(table_session, "table", None) if table_session else None
    if table:
        c.drawString(
            left, y, f"Table: {getattr(table, 'label', None) or getattr(table, 'name', '')}"
        )
        y -= 3.8 * mm

    draw_dashed()

    # Table header
    c.setFont("Helvetica-Bold", 8)
    c.drawString(left, y, "Item")
    c.drawRightString(right - 18 * mm, y, "Qty")
    c.drawRightString(right, y, "Amount")
    y -= 3.5 * mm
    c.setLineWidth(0.4)
    c.line(left, y, right, y)
    y -= 3.8 * mm

    # Line items
    c.setFont("Helvetica", 8)
    for name_lines, qty, amt in wrapped_items:
        c.drawString(left, y, name_lines[0])
        c.drawRightString(right - 18 * mm, y, str(qty))
        c.drawRightString(right, y, _fmt_rs(amt))
        y -= 3.8 * mm
        for extra in name_lines[1:]:
            c.drawString(left, y, extra)
            y -= 3.6 * mm

    draw_dashed()

    # Totals
    def draw_kv(label: str, val: str, bold: bool = False, size: int = 8) -> None:
        nonlocal y
        c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        c.drawString(left, y, label)
        c.drawRightString(right, y, val)
        y -= 4 * mm if not bold else 4.8 * mm

    draw_kv("Subtotal", _fmt_rs(int(invoice.subtotal_paise or 0)))
    if int(invoice.discount_paise or 0) > 0:
        draw_kv("Discount", f"-{_fmt_rs(int(invoice.discount_paise))}")
    if int(invoice.ac_charge_paise or 0) > 0:
        draw_kv("AC / Service", _fmt_rs(int(invoice.ac_charge_paise)))

    tax_mode = str(getattr(invoice, "tax_mode", "INCLUSIVE") or "INCLUSIVE").upper()
    tax_paise = int(getattr(invoice, "tax_paise", 0) or 0)
    taxable_paise = int(getattr(invoice, "taxable_paise", 0) or 0)
    tax_rate = Decimal(str(getattr(invoice, "tax_rate_percent", 0) or 0))
    half_rate_val = (tax_rate / Decimal("2")).normalize()
    half_rate = f"{half_rate_val:f}".rstrip("0").rstrip(".") + "%" if tax_rate > 0 else ""
    incl_tag = " Incl." if tax_mode == "INCLUSIVE" else ""

    if tax_mode == "INCLUSIVE" and tax_paise > 0 and taxable_paise > 0:
        draw_kv("Taxable Value (Incl.)", _fmt_rs(taxable_paise))
    if int(invoice.cgst_paise or 0) > 0:
        lbl = (
            f"CGST ({half_rate}{incl_tag})"
            if half_rate
            else f"CGST{' (Incl.)' if incl_tag else ''}"
        )
        draw_kv(lbl, _fmt_rs(int(invoice.cgst_paise)))
    if int(invoice.sgst_paise or 0) > 0:
        lbl = (
            f"SGST ({half_rate}{incl_tag})"
            if half_rate
            else f"SGST{' (Incl.)' if incl_tag else ''}"
        )
        draw_kv(lbl, _fmt_rs(int(invoice.sgst_paise)))
    if tax_paise > 0 and int(invoice.cgst_paise or 0) == 0 and int(invoice.sgst_paise or 0) == 0:
        rate_str = f"{tax_rate.normalize():f}".rstrip("0").rstrip(".")
        lbl = (
            f"Tax ({rate_str}%{incl_tag})"
            if tax_rate > 0
            else f"Tax{' (Incl.)' if incl_tag else ''}"
        )
        draw_kv(lbl, _fmt_rs(tax_paise))

    draw_dashed()
    draw_kv("GRAND TOTAL", _fmt_rs(int(invoice.total_paise or 0)), bold=True, size=10)

    pay_status = "PAID" if getattr(invoice, "is_settled", False) else "UNPAID"
    pay_method = getattr(invoice, "payment_method", "CASH") or "CASH"
    c.setFont("Helvetica", 7.5)
    c.drawString(left, y, f"Payment: {pay_method} ({pay_status})")
    y -= 4.5 * mm

    draw_dashed()
    c.setFont("Helvetica-Bold", 8)
    c.drawCentredString(center, y, "Thank you for dining with us!")
    y -= 3.8 * mm
    c.setFont("Helvetica", 7)
    c.drawCentredString(center, y, "Powered by ServeMyFood")

    c.showPage()
    c.save()
    return buf.getvalue()
