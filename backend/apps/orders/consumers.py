from __future__ import annotations

import asyncio
import secrets
from typing import Any, cast

from asgiref.sync import async_to_sync, sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.layers import get_channel_layer
from django.core.cache import cache
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import Membership, User
from apps.core.context import reset_current_tenant, set_current_tenant
from apps.tenants.models import Branch

CANONICAL_STREAM_EVENTS = {
    "order.created",
    "order.status_changed",
    "order.token_called",
    "table.updated",
    "menu.availability_changed",
    "stock.alert",
}

ROLE_ALLOWED_EVENTS: dict[str, set[str]] = {
    "OWNER": set(CANONICAL_STREAM_EVENTS),
    "BRANCH_MANAGER": set(CANONICAL_STREAM_EVENTS),
    "MANAGER": set(CANONICAL_STREAM_EVENTS),
    "WAITER": {
        "order.created",
        "order.status_changed",
        "order.token_called",
        "table.updated",
        "menu.availability_changed",
    },
    "CASHIER": {
        "order.created",
        "order.status_changed",
        "order.token_called",
        "table.updated",
    },
    "KITCHEN": {
        "order.created",
        "order.status_changed",
        "menu.availability_changed",
    },
}

SAFE_PAYLOAD_KEYS = {
    "order_id",
    "order_number",
    "table_id",
    "table_label",
    "session_id",
    "status",
    "branch_id",
    "token_number",
    "item_id",
    "is_available",
    "request_type",
}

MAX_CONNECTIONS_PER_USER = 5
WS_TICKET_TTL_SECONDS = 30
ACTIVE_USER_CONNECTIONS: dict[str, set[str]] = {}


def sanitize_event_payload(payload: dict[str, Any] | None) -> dict[str, Any]:
    """Strip PII, customer names, prep notes, and prices from WebSocket broadcast payloads."""
    if not isinstance(payload, dict):
        return {}
    return {k: v for k, v in payload.items() if k in SAFE_PAYLOAD_KEYS}


def issue_ws_ticket(user_id: Any, tenant_id: Any, branch_id: Any, role: str) -> str:
    """Issue a short-lived, single-use opaque ticket for WebSocket authentication."""
    ticket = secrets.token_urlsafe(32)
    cache.set(
        f"ws_ticket:{ticket}",
        {
            "user_id": str(user_id),
            "tenant_id": str(tenant_id),
            "branch_id": str(branch_id),
            "role": str(role).upper(),
        },
        timeout=WS_TICKET_TTL_SECONDS,
    )
    return ticket


def _authenticate_branch_stream_sync(token_str: str, branch_id: str) -> tuple[int, str | None]:
    """Validate JWT access token and verify tenant/branch access (helper for token validation tests)."""
    if not token_str:
        return 4401, None
    try:
        access = AccessToken(cast(Any, token_str))
        user_id = access.get("user_id")
        if not user_id:
            return 4401, None
        user = User.objects.filter(id=user_id, is_active=True).first()
        if user is None:
            return 4401, None
    except Exception:
        return 4401, None

    branch = None
    membership = None
    for candidate_membership in Membership.objects.filter(
        user=user,
        is_active=True,
    ).select_related("tenant"):
        tok = set_current_tenant(candidate_membership.tenant)
        try:
            found_branch = Branch.objects.filter(id=branch_id, is_active=True).first()
            if found_branch is not None:
                branch = found_branch
                membership = candidate_membership
                break
        finally:
            reset_current_tenant(tok)

    if branch is None or membership is None:
        return 4403, None

    if (
        membership.role != "OWNER"
        and membership.branches.exists()
        and not membership.branches.filter(id=branch.id).exists()
    ):
        return 4403, None

    return 200, f"branch_{branch.tenant_id}_{branch.id}"


def _consume_ws_ticket_sync(
    ticket: str, requested_branch_id: str
) -> tuple[int, dict[str, str] | None]:
    """Atomically consume a one-time WS ticket and verify active user, membership, and branch."""
    if not ticket:
        return 4401, None
    cache_key = f"ws_ticket:{ticket}"
    record = cache.get(cache_key)
    if not isinstance(record, dict):
        return 4401, None
    # Single-use: delete immediately so ticket cannot be replayed
    cache.delete(cache_key)

    if str(record.get("branch_id")) != str(requested_branch_id):
        return 4403, None

    user_id = record.get("user_id")
    tenant_id_raw = record.get("tenant_id")
    if not user_id or not tenant_id_raw:
        return 4401, None
    tenant_id = str(tenant_id_raw)
    user = User.objects.filter(id=str(user_id), is_active=True).first()
    if user is None:
        return 4401, None

    membership = (
        Membership.objects.filter(user=user, tenant_id=tenant_id, is_active=True)
        .select_related("tenant")
        .first()
    )
    if membership is None:
        return 4403, None

    token = set_current_tenant(membership.tenant)
    try:
        branch = Branch.objects.filter(id=requested_branch_id, is_active=True).first()
        if branch is None:
            return 4403, None
        if (
            membership.role != "OWNER"
            and membership.branches.exists()
            and not membership.branches.filter(id=branch.id).exists()
        ):
            return 4403, None
        group_name = f"branch_{branch.tenant_id}_{branch.id}"
        return 200, {
            "group_name": group_name,
            "user_id": str(user.id),
            "tenant_id": str(branch.tenant_id),
            "branch_id": str(branch.id),
            "role": str(membership.role).upper(),
        }
    finally:
        reset_current_tenant(token)


def _is_user_still_active_sync(user_id: str, tenant_id: str) -> bool:
    return Membership.objects.filter(
        user_id=user_id,
        tenant_id=tenant_id,
        is_active=True,
        user__is_active=True,
    ).exists()


_consume_ws_ticket = sync_to_async(_consume_ws_ticket_sync)
_is_user_still_active = sync_to_async(_is_user_still_active_sync)


class BranchStreamConsumer(AsyncJsonWebsocketConsumer):
    """Tenant & branch-scoped real-time stream using first-message ticket auth (no URL tokens)."""

    group_name: str | None = None
    user_id: str | None = None
    tenant_id: str | None = None
    branch_id: str = ""
    role: str = ""
    authenticated: bool = False
    _auth_timeout_task: asyncio.Task[Any] | None = None
    _liveness_task: asyncio.Task[Any] | None = None

    async def connect(self) -> None:
        url_route = self.scope.get("url_route", {})
        kwargs = url_route.get("kwargs", {})
        self.branch_id = str(kwargs.get("branch_id", ""))

        # Reject any URL query-string token to prevent token leakage in logs/proxies
        raw_qs = self.scope.get("query_string", b"").decode("utf-8", errors="ignore")
        if "token=" in raw_qs.lower():
            await self.accept()
            await self.close(code=4401)
            return

        await self.accept()
        self._auth_timeout_task = asyncio.create_task(self._enforce_auth_timeout())

    async def _enforce_auth_timeout(self) -> None:
        await asyncio.sleep(5)
        if not self.authenticated:
            await self.close(code=4401)

    async def _liveness_loop(self) -> None:
        while self.authenticated and self.user_id and self.tenant_id:
            await asyncio.sleep(30)
            still_active = await _is_user_still_active(self.user_id, self.tenant_id)
            if not still_active:
                await self.close(code=4401)
                return

    async def disconnect(self, close_code: int) -> None:
        for task in (self._auth_timeout_task, self._liveness_task):
            if task is not None and not task.done():
                task.cancel()
        if self.user_id and self.user_id in ACTIVE_USER_CONNECTIONS:
            ACTIVE_USER_CONNECTIONS[self.user_id].discard(self.channel_name)
            if not ACTIVE_USER_CONNECTIONS[self.user_id]:
                ACTIVE_USER_CONNECTIONS.pop(self.user_id, None)
        if self.group_name and self.channel_layer is not None:
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive_json(self, content: dict[str, Any], **kwargs: Any) -> None:
        msg_type = content.get("type")
        if not self.authenticated:
            if msg_type != "auth":
                await self.close(code=4401)
                return
            ticket = str(content.get("ticket") or "")
            code, info = await _consume_ws_ticket(ticket, self.branch_id)
            if code != 200 or not info:
                await self.close(code=code)
                return

            uid = info["user_id"]
            conns = ACTIVE_USER_CONNECTIONS.setdefault(uid, set())
            if len(conns) >= MAX_CONNECTIONS_PER_USER:
                await self.close(code=4429)
                return
            conns.add(self.channel_name)

            self.authenticated = True
            self.group_name = info["group_name"]
            self.user_id = uid
            self.tenant_id = info["tenant_id"]
            self.role = info["role"]
            if self._auth_timeout_task and not self._auth_timeout_task.done():
                self._auth_timeout_task.cancel()
            if self.channel_layer is not None:
                await self.channel_layer.group_add(self.group_name, self.channel_name)
            self._liveness_task = asyncio.create_task(self._liveness_loop())
            await self.send_json(
                {
                    "type": "connected",
                    "branch_id": self.branch_id,
                    "ts": timezone.now().isoformat(),
                }
            )
            return

        if msg_type == "ping":
            if self.user_id and self.tenant_id:
                still_active = await _is_user_still_active(self.user_id, self.tenant_id)
                if not still_active:
                    await self.close(code=4401)
                    return
            await self.send_json({"type": "pong", "ts": timezone.now().isoformat()})

    async def branch_event(self, event: dict[str, Any]) -> None:
        if not self.authenticated:
            return
        event_type = str(event.get("event_type", "update"))
        allowed = ROLE_ALLOWED_EVENTS.get(self.role, set())
        if event_type not in allowed:
            return
        await self.send_json(
            {
                "type": event_type,
                "payload": sanitize_event_payload(event.get("payload")),
                "ts": event.get("ts", timezone.now().isoformat()),
            }
        )


def broadcast_branch_event(
    tenant_id: Any,
    branch_id: Any,
    event_type: str,
    payload: dict[str, Any],
) -> None:
    """Broadcasts a sanitized canonical branch event over Django Channels."""
    if event_type not in CANONICAL_STREAM_EVENTS:
        return
    try:
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        group_name = f"branch_{tenant_id}_{branch_id}"
        async_to_sync(channel_layer.group_send)(
            group_name,
            {
                "type": "branch.event",
                "event_type": event_type,
                "payload": sanitize_event_payload(payload),
                "ts": timezone.now().isoformat(),
            },
        )
    except Exception:
        pass
