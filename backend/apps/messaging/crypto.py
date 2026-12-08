from __future__ import annotations

import base64
import hashlib
import hmac
import re
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings

_DIGIT_RUN_RE = re.compile(r"\b\d{8,15}\b")


@lru_cache(maxsize=4)
def _derive_fernet_key(raw_key: str, secret_fallback: str) -> bytes:
    clean = (raw_key or "").strip()
    if clean:
        try:
            Fernet(clean.encode("utf-8"))
            return clean.encode("utf-8")
        except Exception:
            digest = hashlib.sha256(f"smf-wa-fernet-v1:{clean}".encode()).digest()
            return base64.urlsafe_b64encode(digest)
    digest = hashlib.sha256(f"smf-wa-fernet-v1:{secret_fallback}".encode()).digest()
    return base64.urlsafe_b64encode(digest)


def _get_fernet() -> Fernet:
    raw = str(getattr(settings, "WA_FIELD_ENCRYPTION_KEY", "") or "")
    sec = str(getattr(settings, "SECRET_KEY", "") or "dev-fallback")
    return Fernet(_derive_fernet_key(raw, sec))


def _get_hmac_key() -> bytes:
    raw = str(getattr(settings, "WA_FIELD_ENCRYPTION_KEY", "") or "")
    sec = str(getattr(settings, "SECRET_KEY", "") or "dev-fallback")
    seed = raw.strip() or sec
    return hashlib.sha256(f"smf-wa-hmac-v1:{seed}".encode()).digest()


def normalize_phone(raw_phone: str) -> str:
    """Normalize phone number into E.164 digits without '+'. Never logged."""
    digits = "".join(ch for ch in str(raw_phone or "") if ch.isdigit())
    if len(digits) == 10:
        return f"91{digits}"
    if 8 <= len(digits) <= 15:
        return digits
    return ""


def compute_phone_hmac(raw_phone: str) -> str:
    """Keyed HMAC-SHA256 digest of a normalized phone for lookup without storing plaintext."""
    normalized = normalize_phone(raw_phone)
    if not normalized:
        return ""
    return hmac.new(_get_hmac_key(), normalized.encode("utf-8"), hashlib.sha256).hexdigest()


def encrypt_text(plaintext: str) -> str:
    clean = (plaintext or "").strip()
    if not clean:
        return ""
    return _get_fernet().encrypt(clean.encode("utf-8")).decode("utf-8")


def decrypt_text(ciphertext: str) -> str:
    clean = (ciphertext or "").strip()
    if not clean:
        return ""
    try:
        return _get_fernet().decrypt(clean.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return ""


def compute_delivery_code_hmac(order_id: str, code: str) -> str:
    """Keyed HMAC-SHA256 for 4-digit delivery verification code bound to order_id."""
    msg = f"{str(order_id)}:{(code or '').strip()}".encode()
    return hmac.new(_get_hmac_key(), msg, hashlib.sha256).hexdigest()


def verify_delivery_code_hmac(order_id: str, supplied_code: str, expected_hmac: str) -> bool:
    """Constant-time verification of supplied 4-digit delivery code."""
    if not expected_hmac or not supplied_code:
        return False
    candidate = compute_delivery_code_hmac(order_id, supplied_code)
    return hmac.compare_digest(candidate, expected_hmac)


def verify_meta_webhook_signature(raw_body: bytes, signature_header: str, app_secret: str) -> bool:
    """Constant-time Meta X-Hub-Signature-256 HMAC verification over raw request bytes."""
    secret = (app_secret or "").strip()
    header = (signature_header or "").strip()
    if not secret or not header.startswith("sha256="):
        return False
    supplied_hex = header[7:].strip().lower()
    if len(supplied_hex) != 64:
        return False
    expected_hex = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest().lower()
    return hmac.compare_digest(supplied_hex, expected_hex)


def redact_pii(text: str) -> str:
    """Strip phone-like digit runs from diagnostic/audit text before logging."""
    return _DIGIT_RUN_RE.sub("[REDACTED]", str(text or ""))
