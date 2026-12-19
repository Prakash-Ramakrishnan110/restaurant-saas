from __future__ import annotations

import json
import logging
import threading
from typing import Any

from django.conf import settings
from django.db.models import Q

logger = logging.getLogger(__name__)

_firebase_lock = threading.Lock()
_firebase_app: Any = None


def _get_firebase_app() -> Any | None:
    global _firebase_app
    if _firebase_app is not None:
        return _firebase_app
    raw_json = (getattr(settings, "FIREBASE_SERVICE_ACCOUNT_JSON", "") or "").strip()
    if not raw_json:
        return None
    with _firebase_lock:
        if _firebase_app is not None:
            return _firebase_app
        try:
            import firebase_admin
            from firebase_admin import credentials

            if firebase_admin._apps:
                _firebase_app = firebase_admin.get_app()
                return _firebase_app
            cred_dict = json.loads(raw_json)
            cred = credentials.Certificate(cred_dict)
            _firebase_app = firebase_admin.initialize_app(cred)
            return _firebase_app
        except Exception as exc:
            logger.warning("firebase_init_failed err=%s", exc)
            return None


def is_fcm_configured() -> bool:
    return bool((getattr(settings, "FIREBASE_SERVICE_ACCOUNT_JSON", "") or "").strip())


def is_webpush_configured() -> bool:
    pub = (getattr(settings, "VAPID_PUBLIC_KEY", "") or "").strip()
    priv = (getattr(settings, "VAPID_PRIVATE_KEY", "") or "").strip()
    return bool(pub and priv)


def _send_fcm_tokens(tokens: list[str], title: str, body: str, route: str) -> int:
    if not tokens:
        return 0
    app = _get_firebase_app()
    if not app:
        return 0
    try:
        from firebase_admin import messaging

        sent_count = 0
        # Send in batches of up to 500
        for i in range(0, len(tokens), 500):
            batch = tokens[i : i + 500]
            msg = messaging.MulticastMessage(
                notification=messaging.Notification(title=title, body=body),
                data={"route": route, "title": title, "body": body},
                android=messaging.AndroidConfig(
                    priority="high",
                    notification=messaging.AndroidNotification(
                        sound="waiter_bell",
                        channel_id="servemyfood_staff_alerts_v3",
                    ),
                ),
                tokens=batch,
            )
            resp = messaging.send_each_for_multicast(msg, app=app)
            sent_count += resp.success_count
            # Clean up unregistered tokens
            dead_tokens: list[str] = []
            for idx, r in enumerate(resp.responses):
                if not r.success and r.exception is not None:
                    code = getattr(r.exception, "code", "") or ""
                    if "UNREGISTERED" in str(code).upper() or "NOT_FOUND" in str(code).upper():
                        dead_tokens.append(batch[idx])
            if dead_tokens:
                from apps.accounts.models import StaffDevice

                StaffDevice.objects.filter(push_token__in=dead_tokens).update(push_token=None)
        return sent_count
    except Exception as exc:
        logger.warning("fcm_send_failed err=%s", exc)
        return 0


def _send_webpush_subscriptions(
    subs: list[Any], title: str, body: str, route: str, tag: str
) -> int:
    if not subs or not is_webpush_configured():
        return 0
    priv = (getattr(settings, "VAPID_PRIVATE_KEY", "") or "").strip()
    claims_sub = (
        getattr(settings, "VAPID_SUBJECT", "") or "mailto:support@fusionengine.in"
    ).strip()
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        return 0

    payload = json.dumps({"title": title, "body": body, "route": route, "tag": tag})
    sent_count = 0
    dead_ids: list[Any] = []
    for sub in subs:
        try:
            webpush(
                subscription_info={
                    "endpoint": sub.endpoint,
                    "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
                },
                data=payload,
                vapid_private_key=priv,
                vapid_claims={"sub": claims_sub},
                ttl=120,
            )
            sent_count += 1
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            if status_code in (404, 410):
                dead_ids.append(sub.id)
        except Exception as exc:
            logger.warning("webpush_send_failed err=%s", exc)

    if dead_ids:
        from apps.accounts.models import WebPushSubscription

        WebPushSubscription.objects.filter(id__in=dead_ids).update(is_active=False)
    return sent_count


def _deliver_for_user_ids(
    user_ids: list[Any], title: str, body: str, route: str, tag: str
) -> dict[str, int]:
    if not user_ids:
        return {"fcm_sent": 0, "webpush_sent": 0}
    from apps.accounts.models import StaffDevice, WebPushSubscription

    fcm_sent = 0
    if is_fcm_configured():
        tokens = list(
            StaffDevice.objects.filter(
                user_id__in=user_ids,
                revoked_at__isnull=True,
                push_enabled=True,
                push_token__isnull=False,
            )
            .exclude(push_token="")
            .values_list("push_token", flat=True)
            .distinct()
        )
        fcm_sent = _send_fcm_tokens(tokens, title, body, route)

    webpush_sent = 0
    if is_webpush_configured():
        subs = list(
            WebPushSubscription.objects.filter(user_id__in=user_ids, is_active=True)
        )
        webpush_sent = _send_webpush_subscriptions(subs, title, body, route, tag)

    return {"fcm_sent": fcm_sent, "webpush_sent": webpush_sent}


def dispatch_branch_staff_push(
    *,
    branch: Any,
    title: str,
    body: str,
    route: str = "/orders/live",
    roles: tuple[str, ...] = ("WAITER", "CASHIER", "KITCHEN", "BRANCH_MANAGER", "OWNER"),
    tag: str = "servemyfood-staff-alert",
) -> None:
    """Fire-and-forget background push (FCM + WebPush) to active staff in the given branch."""
    if not branch or (not is_fcm_configured() and not is_webpush_configured()):
        return

    branch_id = getattr(branch, "id", None)
    tenant_id = getattr(branch, "tenant_id", None)
    if not branch_id or not tenant_id:
        return

    def _worker() -> None:
        try:
            from apps.accounts.models import Membership

            user_ids = list(
                Membership.objects.filter(
                    tenant_id=tenant_id,
                    is_active=True,
                    role__in=roles,
                )
                .filter(Q(branches__id=branch_id) | Q(branches__isnull=True))
                .values_list("user_id", flat=True)
                .distinct()
            )
            _deliver_for_user_ids(user_ids, title, body, route, tag)
        except Exception as exc:
            logger.warning("dispatch_branch_staff_push_error err=%s", exc)

    threading.Thread(target=_worker, daemon=True).start()


def send_test_push_to_user(user: Any) -> dict[str, Any]:
    """Synchronously send a test notification to the user's active devices & browser subscriptions."""
    fcm_ready = is_fcm_configured()
    web_ready = is_webpush_configured()
    if not fcm_ready and not web_ready:
        return {
            "delivered": False,
            "configured": False,
            "message": "Push alerts are not configured yet (add FIREBASE_SERVICE_ACCOUNT_JSON or VAPID keys).",
        }
    res = _deliver_for_user_ids(
        [user.id],
        "ServeMyFood Test Alert",
        "Background alerts are working on this phone!",
        "/orders/ready",
        "servemyfood-test-alert",
    )
    total = res["fcm_sent"] + res["webpush_sent"]
    return {
        "delivered": total > 0,
        "configured": True,
        "fcm_sent": res["fcm_sent"],
        "webpush_sent": res["webpush_sent"],
        "message": "Test notification sent!" if total > 0 else "No active device or browser subscription found.",
    }
