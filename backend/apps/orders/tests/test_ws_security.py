from __future__ import annotations

import asyncio

import pytest
from channels.testing import WebsocketCommunicator
from django.core.cache import cache

from apps.accounts.models import Membership, User
from apps.orders.consumers import (
    ACTIVE_USER_CONNECTIONS,
    BranchStreamConsumer,
    issue_ws_ticket,
)
from apps.tenants.models import Branch, Tenant


def _make_comm(branch_id: str, query: str = "") -> WebsocketCommunicator:
    path = f"/ws/v1/branch/{branch_id}/stream/{query}"
    comm = WebsocketCommunicator(BranchStreamConsumer.as_asgi(), path)
    comm.scope["url_route"] = {"kwargs": {"branch_id": branch_id}}
    comm.scope["query_string"] = query.lstrip("?").encode("utf-8")
    return comm


@pytest.mark.django_db(transaction=True)
def test_ws_security_url_token_rejected_ticket_auth_roles_limits_and_privacy():
    cache.clear()
    ACTIVE_USER_CONNECTIONS.clear()

    tenant_a = Tenant.objects.create(name="WS Tenant A", slug="ws-tenant-a")
    branch_a = Branch.objects.create(tenant=tenant_a, name="Branch A")
    tenant_b = Tenant.objects.create(name="WS Tenant B", slug="ws-tenant-b")
    branch_b = Branch.objects.create(tenant=tenant_b, name="Branch B")

    kitchen_u = User.objects.create_user(email="ws-kitchen@a.test", password="StrongPassword!123")
    Membership.objects.create(tenant=tenant_a, user=kitchen_u, role="KITCHEN", is_active=True)

    owner_u = User.objects.create_user(email="ws-owner@a.test", password="StrongPassword!123")
    Membership.objects.create(tenant=tenant_a, user=owner_u, role="OWNER", is_active=True)

    async def run_scenarios():
        # 1. URL ?token= rejected immediately (4401)
        bad_comm = _make_comm(str(branch_a.id), "?token=leaked-jwt")
        connected, _ = await bad_comm.connect()
        assert connected is True
        msg = await bad_comm.receive_output(timeout=2)
        assert msg["type"] == "websocket.close" and msg["code"] == 4401

        # 2. Cross-tenant / wrong-branch ticket rejected (4403)
        t_cross = issue_ws_ticket(owner_u.id, tenant_a.id, branch_a.id, "OWNER")
        cross_comm = _make_comm(str(branch_b.id))
        await cross_comm.connect()
        await cross_comm.send_json_to({"type": "auth", "ticket": t_cross})
        close_msg = await cross_comm.receive_output(timeout=2)
        assert close_msg["type"] == "websocket.close" and close_msg["code"] == 4403

        # 3. Role filtering & payload privacy (sentinel PII stripped)
        t_kitchen = issue_ws_ticket(kitchen_u.id, tenant_a.id, branch_a.id, "KITCHEN")
        k_comm = _make_comm(str(branch_a.id))
        await k_comm.connect()
        await k_comm.send_json_to({"type": "auth", "ticket": t_kitchen})
        connected_evt = await k_comm.receive_json_from(timeout=2)
        assert connected_evt["type"] == "connected"

        # Send disallowed event (stock.alert) via channel layer -> kitchen must NOT receive
        from channels.layers import get_channel_layer

        channel_layer = get_channel_layer()
        group_name = f"branch_{tenant_a.id}_{branch_a.id}"
        await channel_layer.group_send(
            group_name,
            {"type": "branch.event", "event_type": "stock.alert", "payload": {"item_id": "1"}},
        )
        assert await k_comm.receive_nothing(timeout=0.2)

        # Send allowed event with sentinel PII -> only safe keys delivered
        await channel_layer.group_send(
            group_name,
            {
                "type": "branch.event",
                "event_type": "order.created",
                "payload": {
                    "order_id": "ord-42",
                    "table_label": "T4",
                    "customer_name": "SENTINEL_CUSTOMER",
                    "notes": "SENTINEL_PREP_NOTE",
                    "total_paise": 99900,
                },
            },
        )
        evt = await k_comm.receive_json_from(timeout=2)
        assert evt["type"] == "order.created"
        assert evt["payload"] == {"order_id": "ord-42", "table_label": "T4"}
        await k_comm.disconnect()

        # 4. 6th concurrent connection for same user refused with 4429
        open_comms = []
        for _ in range(5):
            tk = issue_ws_ticket(owner_u.id, tenant_a.id, branch_a.id, "OWNER")
            c = _make_comm(str(branch_a.id))
            await c.connect()
            await c.send_json_to({"type": "auth", "ticket": tk})
            assert (await c.receive_json_from(timeout=2))["type"] == "connected"
            open_comms.append(c)

        tk6 = issue_ws_ticket(owner_u.id, tenant_a.id, branch_a.id, "OWNER")
        c6 = _make_comm(str(branch_a.id))
        await c6.connect()
        await c6.send_json_to({"type": "auth", "ticket": tk6})
        close6 = await c6.receive_output(timeout=2)
        assert close6["type"] == "websocket.close" and close6["code"] == 4429

        for c in open_comms:
            await c.disconnect()

        # 5. Reconnect storm leaves zero leaked connection entries
        for _ in range(8):
            tk = issue_ws_ticket(owner_u.id, tenant_a.id, branch_a.id, "OWNER")
            c = _make_comm(str(branch_a.id))
            await c.connect()
            await c.send_json_to({"type": "auth", "ticket": tk})
            assert (await c.receive_json_from(timeout=2))["type"] == "connected"
            await c.disconnect()
        assert str(owner_u.id) not in ACTIVE_USER_CONNECTIONS

    asyncio.run(run_scenarios())
