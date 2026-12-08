from __future__ import annotations

import json
import logging
import time
import urllib.error
import urllib.request
import uuid
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from apps.messaging.crypto import compute_phone_hmac

logger = logging.getLogger(__name__)

FAKE_OUTBOX_CACHE_KEY = "smf:wa:fake_outbox"


class WhatsAppPermanentError(Exception):
    """Non-retryable client error (e.g. Meta 400/401/403)."""

    def __init__(self, status_code: int, code: str = "WA_PERMANENT_ERROR") -> None:
        super().__init__(f"WhatsApp API error {status_code} ({code})")
        self.status_code = status_code
        self.code = code


class WhatsAppTransientError(Exception):
    """Retryable transport or rate-limit error (HTTP 429 or 5xx)."""

    def __init__(self, status_code: int, code: str = "WA_TRANSIENT_ERROR") -> None:
        super().__init__(f"WhatsApp API transient error {status_code} ({code})")
        self.status_code = status_code
        self.code = code


@dataclass(frozen=True)
class SendResult:
    wa_message_id: str
    backend: str
    status: str = "SENT"


class WhatsAppClient(ABC):
    """Abstract WhatsApp Cloud API client interface."""

    @abstractmethod
    def send_session_text(
        self,
        to_phone: str,
        body: str,
        *,
        event_type: str = "",
        branch_code: str = "",
    ) -> SendResult:
        """Send freeform session text inside an active 24h customer window."""

    @abstractmethod
    def send_template(
        self,
        to_phone: str,
        template_name: str,
        language_code: str,
        body_params: list[str],
        *,
        event_type: str = "",
        branch_code: str = "",
    ) -> SendResult:
        """Send an approved Meta Utility template message."""


class FakeWhatsAppClient(WhatsAppClient):
    """Deterministic fake client used in tests, seeds, and local dev (zero network calls)."""

    _outbox: deque[dict[str, Any]] = deque(maxlen=200)
    _injected_errors: deque[Exception] = deque()

    @classmethod
    def _redis_client(cls) -> Any:
        try:
            import redis

            url = str(getattr(settings, "REDIS_URL", "") or "").strip()
            if url:
                return redis.Redis.from_url(url, socket_connect_timeout=1, socket_timeout=1)
        except Exception:
            pass
        return None

    @classmethod
    def clear_outbox(cls) -> None:
        cls._outbox.clear()
        cls._injected_errors.clear()
        r = cls._redis_client()
        if r is not None:
            try:
                r.delete(FAKE_OUTBOX_CACHE_KEY)
            except Exception:
                pass
        try:
            cache.delete(FAKE_OUTBOX_CACHE_KEY)
        except Exception:
            pass

    @classmethod
    def get_outbox(cls) -> list[dict[str, Any]]:
        r = cls._redis_client()
        if r is not None:
            try:
                raw_list = r.lrange(FAKE_OUTBOX_CACHE_KEY, 0, 199)
                return [json.loads(item.decode("utf-8")) for item in raw_list]
            except Exception:
                pass
        if cls._outbox:
            return list(cls._outbox)
        try:
            cached = cache.get(FAKE_OUTBOX_CACHE_KEY)
            if isinstance(cached, list):
                return list(cached)
        except Exception:
            pass
        return []

    @classmethod
    def push_error(cls, exc: Exception) -> None:
        cls._injected_errors.append(exc)

    def _record(self, payload: dict[str, Any]) -> SendResult:
        if self._injected_errors:
            raise self._injected_errors.popleft()
        msg_id = f"wamid.fake.{uuid.uuid4().hex[:24]}"
        entry = {
            **payload,
            "wa_message_id": msg_id,
            "created_at": timezone.now().isoformat(),
        }
        FakeWhatsAppClient._outbox.append(entry)
        r = self._redis_client()
        if r is not None:
            try:
                r.rpush(FAKE_OUTBOX_CACHE_KEY, json.dumps(entry))
                r.ltrim(FAKE_OUTBOX_CACHE_KEY, -200, -1)
                r.expire(FAKE_OUTBOX_CACHE_KEY, 3600)
            except Exception:
                pass
        try:
            existing = cache.get(FAKE_OUTBOX_CACHE_KEY)
            entries = list(existing) if isinstance(existing, list) else []
            entries.append(entry)
            cache.set(FAKE_OUTBOX_CACHE_KEY, entries[-200:], timeout=3600)
        except Exception:
            pass
        return SendResult(wa_message_id=msg_id, backend="fake", status="SENT")

    def send_session_text(
        self,
        to_phone: str,
        body: str,
        *,
        event_type: str = "",
        branch_code: str = "",
    ) -> SendResult:
        phone_hmac = compute_phone_hmac(to_phone)
        return self._record(
            {
                "kind": "text",
                "phone_hmac_prefix": phone_hmac[:12],
                "event_type": event_type,
                "branch_code": branch_code,
                "body": body,
                "template_name": "",
                "body_params": [],
            }
        )

    def send_template(
        self,
        to_phone: str,
        template_name: str,
        language_code: str,
        body_params: list[str],
        *,
        event_type: str = "",
        branch_code: str = "",
    ) -> SendResult:
        phone_hmac = compute_phone_hmac(to_phone)
        return self._record(
            {
                "kind": "template",
                "phone_hmac_prefix": phone_hmac[:12],
                "event_type": event_type,
                "branch_code": branch_code,
                "template_name": template_name,
                "language_code": language_code,
                "body_params": list(body_params),
                "body": " | ".join(str(p) for p in body_params),
            }
        )


class MetaWhatsAppClient(WhatsAppClient):
    """Production Meta WhatsApp Cloud API v22.0 client with bounded backoff retries."""

    MAX_ATTEMPTS = 3
    TIMEOUT_SECONDS = 8

    def _post(self, payload: dict[str, Any]) -> SendResult:
        access_token = str(getattr(settings, "WA_ACCESS_TOKEN", "") or "").strip()
        phone_number_id = str(getattr(settings, "WA_PHONE_NUMBER_ID", "") or "").strip()
        api_version = str(getattr(settings, "WHATSAPP_API_VERSION", "v22.0") or "v22.0").strip()
        if not access_token or not phone_number_id:
            raise WhatsAppPermanentError(400, "WA_CREDENTIALS_MISSING")

        url = f"https://graph.facebook.com/{api_version}/{phone_number_id}/messages"
        body_bytes = json.dumps(payload).encode("utf-8")

        for attempt in range(1, self.MAX_ATTEMPTS + 1):
            req = urllib.request.Request(
                url,
                data=body_bytes,
                method="POST",
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": "application/json",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=self.TIMEOUT_SECONDS) as resp:  # nosec B310
                    parsed = json.loads(resp.read().decode("utf-8") or "{}")
                    messages = parsed.get("messages") or []
                    msg_id = str(messages[0].get("id", "")) if messages else ""
                    return SendResult(wa_message_id=msg_id, backend="meta", status="SENT")
            except urllib.error.HTTPError as exc:
                status_code = int(getattr(exc, "code", 500) or 500)
                if status_code == 429 or 500 <= status_code <= 599:
                    if attempt < self.MAX_ATTEMPTS:
                        time.sleep(min(2.0, 0.25 * (2 ** (attempt - 1))))
                        continue
                    raise WhatsAppTransientError(status_code) from exc
                raise WhatsAppPermanentError(status_code) from exc
            except urllib.error.URLError as exc:
                if attempt < self.MAX_ATTEMPTS:
                    time.sleep(min(2.0, 0.25 * (2 ** (attempt - 1))))
                    continue
                raise WhatsAppTransientError(503, "WA_NETWORK_ERROR") from exc

        raise WhatsAppTransientError(503, "WA_MAX_RETRIES")

    def send_session_text(
        self,
        to_phone: str,
        body: str,
        *,
        event_type: str = "",
        branch_code: str = "",
    ) -> SendResult:
        return self._post(
            {
                "messaging_product": "whatsapp",
                "recipient_type": "individual",
                "to": to_phone,
                "type": "text",
                "text": {"preview_url": False, "body": body},
            }
        )

    def send_template(
        self,
        to_phone: str,
        template_name: str,
        language_code: str,
        body_params: list[str],
        *,
        event_type: str = "",
        branch_code: str = "",
    ) -> SendResult:
        components = []
        if body_params:
            components.append(
                {
                    "type": "body",
                    "parameters": [{"type": "text", "text": str(p)} for p in body_params],
                }
            )
        return self._post(
            {
                "messaging_product": "whatsapp",
                "recipient_type": "individual",
                "to": to_phone,
                "type": "template",
                "template": {
                    "name": template_name,
                    "language": {"code": language_code or "en_US"},
                    "components": components,
                },
            }
        )


def get_whatsapp_client() -> WhatsAppClient:
    backend = str(getattr(settings, "WA_CLIENT_BACKEND", "fake") or "fake").strip().lower()
    if backend == "meta":
        return MetaWhatsAppClient()
    return FakeWhatsAppClient()
