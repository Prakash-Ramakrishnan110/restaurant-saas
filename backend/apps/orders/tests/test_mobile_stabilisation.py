from __future__ import annotations

import uuid

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Membership, User
from apps.audit.models import AuditLog
from apps.menu.models import MenuCategory, MenuItem
from apps.orders.consumers import (
    ROLE_ALLOWED_EVENTS,
    _consume_ws_ticket_sync,
    issue_ws_ticket,
    sanitize_event_payload,
)
from apps.orders.models import BillInvoice, PaymentMethod
from apps.orders.upi_utils import (
    build_upi_payment_uri,
    format_paise_rupees_exact,
    neutralize_csv_cell,
    validate_upi_id,
)
from apps.tenants.models import Branch, Tenant
from apps.venues.models import DiningTable, Section, ServiceArea, TableSession


@pytest.fixture
def stabilisation_env(db):
    tenant = Tenant.objects.create(name="Spice House", slug="spice-house-stab")
    branch = Branch.objects.create(
        tenant=tenant,
        name="Main Outlet",
        upi_id="spice.house@okicici",
        require_upi_reference=True,
    )
    branch2 = Branch.objects.create(
        tenant=tenant,
        name="Second Outlet",
        upi_id="spice.two@okicici",
        require_upi_reference=True,
    )
    owner = User.objects.create_user(email="owner-stab@spice.test", password="StrongPassword!123")
    manager = User.objects.create_user(
        email="manager-stab@spice.test", password="StrongPassword!123"
    )
    cashier = User.objects.create_user(
        email="cashier-stab@spice.test", password="StrongPassword!123"
    )
    cashier2 = User.objects.create_user(
        email="cashier2-stab@spice.test", password="StrongPassword!123"
    )
    waiter = User.objects.create_user(email="waiter-stab@spice.test", password="StrongPassword!123")

    m_owner = Membership.objects.create(tenant=tenant, user=owner, role="OWNER", is_active=True)
    m_manager = Membership.objects.create(
        tenant=tenant, user=manager, role="BRANCH_MANAGER", is_active=True
    )
    m_manager.branches.add(branch)
    m_cashier = Membership.objects.create(
        tenant=tenant, user=cashier, role="CASHIER", is_active=True
    )
    m_cashier.branches.add(branch)
    m_cashier2 = Membership.objects.create(
        tenant=tenant, user=cashier2, role="CASHIER", is_active=True
    )
    m_cashier2.branches.add(branch)
    m_waiter = Membership.objects.create(tenant=tenant, user=waiter, role="WAITER", is_active=True)
    m_waiter.branches.add(branch)

    cat = MenuCategory.objects.create(tenant=tenant, name="Mains", sort_order=1)
    dosa = MenuItem.objects.create(
        tenant=tenant, category=cat, name="Masala Dosa", base_price_paise=12500
    )
    coffee = MenuItem.objects.create(
        tenant=tenant, category=cat, name="Filter Coffee", base_price_paise=4500
    )
    area = ServiceArea.objects.create(tenant=tenant, branch=branch, name="Dining")
    section = Section.objects.create(
        tenant=tenant, branch=branch, service_area=area, name="Main Hall"
    )
    table = DiningTable.objects.create(
        tenant=tenant, branch=branch, section=section, label="T4", capacity=4, status="OCCUPIED"
    )
    session = TableSession.objects.create(
        tenant=tenant, branch=branch, table=table, status="OPEN", guest_count=4, session_code="S401"
    )

    area2 = ServiceArea.objects.create(tenant=tenant, branch=branch2, name="Dining 2")
    sec2 = Section.objects.create(tenant=tenant, branch=branch2, service_area=area2, name="Hall 2")
    table2 = DiningTable.objects.create(
        tenant=tenant, branch=branch2, section=sec2, label="B2T1", capacity=4, status="OCCUPIED"
    )
    session_b2 = TableSession.objects.create(
        tenant=tenant,
        branch=branch2,
        table=table2,
        status="OPEN",
        guest_count=2,
        session_code="S402",
    )

    other_tenant = Tenant.objects.create(name="Other Cafe", slug="other-cafe-stab")
    other_branch = Branch.objects.create(tenant=other_tenant, name="Other Branch")
    other_user = User.objects.create_user(
        email="other-stab@other.test", password="StrongPassword!123"
    )
    Membership.objects.create(tenant=other_tenant, user=other_user, role="OWNER", is_active=True)

    return {
        "tenant": tenant,
        "branch": branch,
        "branch2": branch2,
        "owner": owner,
        "manager": manager,
        "cashier": cashier,
        "cashier2": cashier2,
        "waiter": waiter,
        "m_owner": m_owner,
        "m_manager": m_manager,
        "m_cashier": m_cashier,
        "m_cashier2": m_cashier2,
        "m_waiter": m_waiter,
        "dosa": dosa,
        "coffee": coffee,
        "table": table,
        "session": session,
        "session_b2": session_b2,
        "other_tenant": other_tenant,
        "other_branch": other_branch,
        "other_user": other_user,
    }


def _client_for(user: User, tenant: Tenant) -> APIClient:
    token = str(RefreshToken.for_user(user).access_token)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    client.defaults["HTTP_X_TENANT_ID"] = str(tenant.id)
    return client


@pytest.mark.django_db
def test_s1_security_headers_on_health_public_and_api(stabilisation_env):
    env = stabilisation_env
    anon = APIClient()
    waiter_client = _client_for(env["waiter"], env["tenant"])

    paths_and_clients = [
        (anon, "/health/"),
        (anon, "/api/v1/orders/public/menu/nonexistent-token/"),
        (waiter_client, f"/api/v1/table-sessions/{env['session'].id}/bill/?by=seat"),
    ]
    for client, path in paths_and_clients:
        resp = client.get(path)
        assert resp.headers.get("X-Content-Type-Options") == "nosniff"
        assert resp.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
        assert resp.headers.get("X-Frame-Options") == "DENY"
        assert "camera=()" in resp.headers.get("Permissions-Policy", "")
        assert "default-src 'self'" in resp.headers.get("Content-Security-Policy-Report-Only", "")
        assert "max-age=31536000" in resp.headers.get("Strict-Transport-Security", "")


@pytest.mark.django_db
def test_s2_seat_number_validation_bill_by_seat_isolation_and_queries(
    stabilisation_env, django_assert_max_num_queries
):
    env = stabilisation_env
    waiter_client = _client_for(env["waiter"], env["tenant"])

    # Invalid seat_number (0, 5, -1, text) rejected with 400
    for bad_seat in (0, 5, -1, "two"):
        res_bad = waiter_client.post(
            "/api/v1/orders/",
            {
                "table_session_id": str(env["session"].id),
                "items": [
                    {
                        "menu_item_id": str(env["dosa"].id),
                        "quantity": 1,
                        "seat_number": bad_seat,
                    }
                ],
            },
            format="json",
        )
        assert res_bad.status_code == 400

    # Empty session ?by=seat returns 0 paise and empty seat_subtotals
    empty_bill = waiter_client.get(f"/api/v1/table-sessions/{env['session'].id}/bill/?by=seat")
    assert empty_bill.status_code == 200
    assert empty_bill.json()["subtotal_paise"] == 0
    assert empty_bill.json()["seat_subtotals"] == []

    # Prep note length limits: 101 chars on item note and 301 chars on order note rejected
    res_long_item = waiter_client.post(
        "/api/v1/orders/",
        {
            "table_session_id": str(env["session"].id),
            "items": [
                {
                    "menu_item_id": str(env["dosa"].id),
                    "quantity": 1,
                    "seat_number": 1,
                    "notes": "x" * 101,
                }
            ],
        },
        format="json",
    )
    assert res_long_item.status_code == 400

    res_long_order = waiter_client.post(
        "/api/v1/orders/",
        {
            "table_session_id": str(env["session"].id),
            "notes": "y" * 301,
            "items": [{"menu_item_id": str(env["dosa"].id), "quantity": 1, "seat_number": None}],
        },
        format="json",
    )
    assert res_long_order.status_code == 400

    # Valid seat 1 + seat 2 + shared (null) item
    res_ok = waiter_client.post(
        "/api/v1/orders/",
        {
            "table_session_id": str(env["session"].id),
            "notes": "Serve hot",
            "items": [
                {
                    "menu_item_id": str(env["dosa"].id),
                    "quantity": 1,
                    "seat_number": 1,
                    "notes": "Less oil",
                },
                {
                    "menu_item_id": str(env["coffee"].id),
                    "quantity": 2,
                    "seat_number": 2,
                    "notes": "Half sugar",
                },
                {
                    "menu_item_id": str(env["coffee"].id),
                    "quantity": 1,
                    "seat_number": None,
                },
            ],
        },
        format="json",
    )
    assert res_ok.status_code == 201

    # Query count bounded & server-computed ?by=seat sums equal subtotal_paise
    with django_assert_max_num_queries(14):
        bill_res = waiter_client.get(f"/api/v1/table-sessions/{env['session'].id}/bill/?by=seat")
    assert bill_res.status_code == 200
    data = bill_res.json()
    assert data["subtotal_paise"] == 12500 + 9000 + 4500
    seats = data["seat_subtotals"]
    assert sum(s["subtotal_paise"] for s in seats) == data["subtotal_paise"]
    assert [s["label"] for s in seats] == ["Customer 1", "Customer 2", "Table"]

    # Branch isolation: waiter assigned to branch1 cannot access branch2 session bill
    other_branch_res = waiter_client.get(
        f"/api/v1/table-sessions/{env['session_b2'].id}/bill/?by=seat"
    )
    assert other_branch_res.status_code in (403, 404)

    # Cross-tenant isolation: foreign ID in URL returns 404
    other_client = _client_for(env["other_user"], env["other_tenant"])
    cross_res = other_client.get(f"/api/v1/table-sessions/{env['session'].id}/bill/?by=seat")
    assert cross_res.status_code == 404
    rand_res = other_client.get(f"/api/v1/table-sessions/{uuid.uuid4()}/bill/?by=seat")
    assert rand_res.status_code == 404


def test_s3_upi_validation_uri_and_csv_neutralization():
    assert validate_upi_id("shop.1_2-a@okicici") == "shop.1_2-a@okicici"
    assert validate_upi_id("") == ""
    for invalid in ("no-at-symbol", "has space@upi", "a" * 55 + "@okicici", "@bank"):
        with pytest.raises(ValidationError):
            validate_upi_id(invalid)

    assert format_paise_rupees_exact(105) == "1.05"
    assert format_paise_rupees_exact(12500) == "125.00"

    uri = build_upi_payment_uri(
        upi_id="spice.house@okicici",
        payee_name="Main Outlet & Grill!",
        amount_paise=21505,
        transaction_ref="S401-Table T4",
    )
    assert uri.startswith("upi://pay?")
    assert "pa=spice.house%40okicici" in uri
    assert "am=215.05" in uri
    assert "cu=INR" in uri
    assert "CustomerName" not in uri

    assert neutralize_csv_cell("=SUM(A1)") == "'=SUM(A1)"
    assert neutralize_csv_cell("+1234") == "'+1234"
    assert neutralize_csv_cell("-500") == "'-500"
    assert neutralize_csv_cell("@cmd") == "'@cmd"
    assert neutralize_csv_cell("UTR9988") == "UTR9988"


@pytest.mark.django_db
def test_s3_upi_permissions_reference_guard_audit_report_and_hourly_alert(stabilisation_env):
    env = stabilisation_env
    waiter_client = _client_for(env["waiter"], env["tenant"])
    cashier_client = _client_for(env["cashier"], env["tenant"])
    manager_client = _client_for(env["manager"], env["tenant"])
    owner_client = _client_for(env["owner"], env["tenant"])

    waiter_client.post(
        "/api/v1/orders/",
        {
            "table_session_id": str(env["session"].id),
            "items": [{"menu_item_id": str(env["dosa"].id), "quantity": 1, "seat_number": 1}],
        },
        format="json",
    )

    # Waiter can fetch read-only server UPI QR, cannot settle UPI (403)
    qr_res = waiter_client.get(f"/api/v1/table-sessions/{env['session'].id}/upi-qr/")
    assert qr_res.status_code == 200
    assert qr_res.json()["upi_uri"].startswith("upi://pay?")
    assert (
        waiter_client.post(
            f"/api/v1/orders/billing/session/{env['session'].id}/settle/",
            {"payment_method": "UPI", "payment_reference": "UTR9999"},
            format="json",
        ).status_code
        == 403
    )

    # Cashier settling UPI without 4+ char reference is rejected (400)
    assert (
        cashier_client.post(
            f"/api/v1/orders/billing/session/{env['session'].id}/settle/",
            {"payment_method": "UPI", "payment_reference": "12"},
            format="json",
        ).status_code
        == 400
    )

    # Cashier settling UPI with valid reference succeeds & logs audit
    ok_res = cashier_client.post(
        f"/api/v1/orders/billing/session/{env['session'].id}/settle/",
        {"payment_method": "UPI", "payment_reference": "=UTR4567"},
        format="json",
    )
    assert ok_res.status_code == 201
    assert AuditLog.objects.filter(tenant=env["tenant"], action="upi_manual_confirmed").exists()

    # Branch manager & owner allowed to settle when require_upi_reference=False
    env["branch"].require_upi_reference = False
    env["branch"].save(update_fields=["require_upi_reference"])
    for idx, actor_client in enumerate((manager_client, owner_client), start=1):
        sess = TableSession.objects.create(
            tenant=env["tenant"],
            branch=env["branch"],
            status="OPEN",
            guest_count=1,
            session_code=f"SM{idx}",
        )
        waiter_client.post(
            "/api/v1/orders/",
            {
                "table_session_id": str(sess.id),
                "items": [{"menu_item_id": str(env["coffee"].id), "quantity": 1}],
            },
            format="json",
        )
        res = actor_client.post(
            f"/api/v1/orders/billing/session/{sess.id}/settle/",
            {"payment_method": "UPI", "payment_reference": ""},
            format="json",
        )
        assert res.status_code == 201

    # Hourly alert threshold: 10 unreferenced UPI payments -> 0 alerts; 11 -> 1 alert;
    # separate cashiers counted separately.
    now = timezone.now()
    for i in range(10):
        BillInvoice.objects.create(
            tenant=env["tenant"],
            branch=env["branch"],
            invoice_number=f"INV-C1-{i}",
            total_paise=1000,
            payment_method=PaymentMethod.UPI,
            payment_reference="",
            is_settled=True,
            settled_at=now,
            settled_by=env["m_cashier"],
        )
    for i in range(10):
        BillInvoice.objects.create(
            tenant=env["tenant"],
            branch=env["branch"],
            invoice_number=f"INV-C2-{i}",
            total_paise=1000,
            payment_method=PaymentMethod.UPI,
            payment_reference="",
            is_settled=True,
            settled_at=now,
            settled_by=env["m_cashier2"],
        )
    rep10 = cashier_client.get("/api/v1/orders/billing/upi-manual-report/")
    assert rep10.status_code == 200
    assert rep10.json()["manager_alerts"] == []

    # 11th unreferenced UPI payment for cashier 1 triggers exactly 1 alert
    BillInvoice.objects.create(
        tenant=env["tenant"],
        branch=env["branch"],
        invoice_number="INV-C1-11",
        total_paise=1000,
        payment_method=PaymentMethod.UPI,
        payment_reference="",
        is_settled=True,
        settled_at=now,
        settled_by=env["m_cashier"],
    )
    rep11 = cashier_client.get("/api/v1/orders/billing/upi-manual-report/")
    assert rep11.status_code == 200
    alerts = rep11.json()["manager_alerts"]
    assert len(alerts) == 1
    assert alerts[0]["cashier"] == env["cashier"].email
    assert alerts[0]["unreferenced_count_last_hour"] == 11

    csv_rep = cashier_client.get("/api/v1/orders/billing/upi-manual-report/?export=csv")
    assert csv_rep.status_code == 200
    assert "'=UTR4567" in csv_rep.content.decode("utf-8")


@pytest.mark.django_db
def test_s4_ws_ticket_isolation_single_use_and_payload_privacy(stabilisation_env):
    env = stabilisation_env
    cache.clear()
    waiter_client = _client_for(env["waiter"], env["tenant"])

    t_res = waiter_client.post(
        "/api/v1/orders/ws-ticket/",
        {"branch_id": str(env["branch"].id)},
        format="json",
    )
    assert t_res.status_code == 201
    ticket = t_res.json()["ticket"]

    code1, info1 = _consume_ws_ticket_sync(ticket, str(env["branch"].id))
    assert code1 == 200 and info1 is not None
    assert info1["group_name"] == f"branch_{env['tenant'].id}_{env['branch'].id}"

    # Replay fails (single-use)
    code2, info2 = _consume_ws_ticket_sync(ticket, str(env["branch"].id))
    assert code2 == 4401 and info2 is None

    # Cross-tenant & cross-branch ticket request rejected (403)
    assert (
        waiter_client.post(
            "/api/v1/orders/ws-ticket/",
            {"branch_id": str(env["other_branch"].id)},
            format="json",
        ).status_code
        == 403
    )
    assert (
        waiter_client.post(
            "/api/v1/orders/ws-ticket/",
            {"branch_id": str(env["branch2"].id)},
            format="json",
        ).status_code
        == 403
    )

    # Deactivated user ticket fails consumption
    t_deact = issue_ws_ticket(env["waiter"].id, env["tenant"].id, env["branch"].id, "WAITER")
    env["waiter"].is_active = False
    env["waiter"].save(update_fields=["is_active"])
    code3, _ = _consume_ws_ticket_sync(t_deact, str(env["branch"].id))
    assert code3 == 4401

    assert "stock.alert" not in ROLE_ALLOWED_EVENTS["KITCHEN"]
    assert "stock.alert" in ROLE_ALLOWED_EVENTS["OWNER"]

    cleaned = sanitize_event_payload(
        {
            "order_id": "ord-1",
            "table_label": "T4",
            "customer_name": "SENTINEL_NAME",
            "notes": "SENTINEL_NOTE",
            "total_paise": 99999,
            "phone": "9876543210",
        }
    )
    assert cleaned == {"order_id": "ord-1", "table_label": "T4"}


@pytest.mark.django_db
def test_qr_kill_switch_pauses_public_ordering_and_service_requests(stabilisation_env):
    from apps.venues.models import BranchCapabilities, QRCode

    env = stabilisation_env
    caps, _ = BranchCapabilities.objects.get_or_create(
        branch=env["branch"], defaults={"tenant": env["tenant"]}
    )
    caps.allows_qr_ordering = False
    caps.save(update_fields=["allows_qr_ordering"])

    qr = QRCode.objects.create(
        tenant=env["tenant"],
        branch=env["branch"],
        target_type="TABLE",
        table=env["table"],
        public_token=f"tok-kill-{uuid.uuid4().hex[:8]}",
        is_active=True,
    )
    anon = APIClient()

    # 1. Public menu forces BROWSE_ONLY and sets qr_ordering_paused=True
    menu_res = anon.get(f"/api/v1/public/qr/{qr.public_token}/menu/")
    assert menu_res.status_code == 200
    menu_data = menu_res.json()
    assert menu_data["qr_ordering_paused"] is True
    assert menu_data["ordering_mode"] == "BROWSE_ONLY"

    # 2. Public order creation blocked with 403 QR_ORDERING_PAUSED
    order_res = anon.post(
        f"/api/v1/public/qr/{qr.public_token}/orders/",
        {"items": [{"menu_item_id": str(env["dosa"].id), "quantity": 1}]},
        format="json",
    )
    assert order_res.status_code == 403
    assert order_res.json()["error"]["code"] == "QR_ORDERING_PAUSED"

    # 3. Public service request blocked with 403 QR_ORDERING_PAUSED
    svc_res = anon.post(
        f"/api/v1/public/qr/{qr.public_token}/service-requests/",
        {"request_type": "CALL_WAITER"},
        format="json",
    )
    assert svc_res.status_code == 403
    assert svc_res.json()["error"]["code"] == "QR_ORDERING_PAUSED"

    # 4. Resuming allows_qr_ordering restores normal menu flag
    caps.allows_qr_ordering = True
    caps.save(update_fields=["allows_qr_ordering"])
    menu_res_resumed = anon.get(f"/api/v1/public/qr/{qr.public_token}/menu/")
    assert menu_res_resumed.status_code == 200
    assert menu_res_resumed.json()["qr_ordering_paused"] is False


def test_public_news_rss_parser_and_fallback():
    from apps.orders.public_news_views import FALLBACK_READS, _parse_rss_xml

    sample_xml = b"""<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel>
      <item>
        <title><b>Chennai Food Fest</b> - The Hindu</title>
        <link>https://example.com/fest</link>
        <pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate>
        <source>The Hindu</source>
      </item>
      <item>
        <title>Unsafe Link Item</title>
        <link>javascript:alert(1)</link>
      </item>
    </channel></rss>"""

    parsed = _parse_rss_xml(sample_xml)
    assert len(parsed) == 2
    assert parsed[0]["title"] == "Chennai Food Fest"
    assert parsed[0]["source"] == "The Hindu"
    assert parsed[0]["url"] == "https://example.com/fest"
    # Non-https URLs are stripped for safety
    assert parsed[1]["url"] == ""
    assert len(FALLBACK_READS["en"]) >= 3
    assert len(FALLBACK_READS["ta"]) >= 3
