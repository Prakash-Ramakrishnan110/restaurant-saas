from __future__ import annotations

import re
import urllib.parse
from typing import Any

from rest_framework.exceptions import ValidationError

UPI_ID_REGEX = re.compile(r"^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$")


def validate_upi_id(raw: str | None) -> str:
    """Validate UPI VPA (handle@bank, max 60 chars, no spaces)."""
    val = (raw or "").strip()
    if not val:
        return ""
    if len(val) > 60 or any(ch.isspace() for ch in val) or not UPI_ID_REGEX.match(val):
        raise ValidationError(
            {
                "upi_id": (
                    "Invalid UPI ID format. Use handle@bank (letters, digits, dot, dash, "
                    "underscore; max 60 characters; no spaces)."
                )
            }
        )
    return val


def format_paise_rupees_exact(amount_paise: int) -> str:
    """Format whole integer paise as decimal rupees without floating-point arithmetic."""
    clean = max(0, int(amount_paise))
    return f"{clean // 100}.{clean % 100:02d}"


def build_upi_payment_uri(
    *,
    upi_id: str,
    payee_name: str,
    amount_paise: int,
    transaction_ref: str,
) -> str:
    """Build a server-authoritative UPI payment URI (no customer PII or prep notes)."""
    clean_upi = validate_upi_id(upi_id)
    if not clean_upi:
        raise ValidationError({"upi_id": "Branch UPI ID is not configured."})
    clean_pn = re.sub(r"[^A-Za-z0-9 ._-]", "", (payee_name or "ServeMyFood")).strip()[:40]
    clean_tn = re.sub(r"[^A-Za-z0-9 .#_-]", "", (transaction_ref or "BILL")).strip()[:40]
    params = urllib.parse.urlencode(
        {
            "pa": clean_upi,
            "pn": clean_pn or "ServeMyFood",
            "am": format_paise_rupees_exact(amount_paise),
            "cu": "INR",
            "tn": clean_tn or "BILL",
        },
        quote_via=urllib.parse.quote,
    )
    return f"upi://pay?{params}"


def neutralize_csv_cell(value: Any) -> str:
    """Prevent CSV formula injection by prefixing cells starting with =, +, -, or @."""
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@"):
        return f"'{text}"
    return text
