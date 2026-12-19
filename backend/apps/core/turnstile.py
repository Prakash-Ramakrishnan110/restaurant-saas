from __future__ import annotations

import json
import logging
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings

logger = logging.getLogger(__name__)

SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def is_turnstile_enabled() -> bool:
    """Return True when a Cloudflare Turnstile secret key is configured."""
    return bool(getattr(settings, "TURNSTILE_SECRET_KEY", "").strip())


def verify_turnstile_token(token: str | None, remote_ip: str | None = None) -> bool:
    """Verify a Cloudflare Turnstile token against Cloudflare's siteverify API.

    If TURNSTILE_SECRET_KEY is not configured, verification is skipped (returns True)
    so local dev and unconfigured environments keep working smoothly.
    When configured, missing/invalid tokens and verification errors fail closed.
    """
    secret = getattr(settings, "TURNSTILE_SECRET_KEY", "").strip()
    if not secret:
        return True

    clean_token = (token or "").strip()
    if not clean_token:
        return False

    payload: dict[str, str] = {
        "secret": secret,
        "response": clean_token,
    }
    if remote_ip:
        payload["remoteip"] = remote_ip

    encoded = urllib.parse.urlencode(payload).encode("utf-8")
    req = urllib.request.Request(
        SITEVERIFY_URL,
        data=encoded,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            if bool(body.get("success")):
                return True
            logger.warning(
                "turnstile_verification_failed error_codes=%s",
                body.get("error-codes", []),
            )
            return False
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        logger.warning("turnstile_verification_error err=%s", exc)
        return False
