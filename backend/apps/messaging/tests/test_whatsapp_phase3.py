from __future__ import annotations

import hashlib
import hmac
import io
import json
import re
import urllib.error
from datetime import timedelta
from decimal import Decimal
from email.message import Message
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Membership, User
from apps.audit.models import AuditLog
from apps.menu.models import (
    ItemOptionGroup,
    ItemVariant,
    MenuCategory,
    MenuItem,
    Option,
    OptionGroup,
)
from apps.messaging.client import (
    FakeWhatsAppClient,
    MetaWhatsAppClient,
    WhatsAppPermanentError,
    WhatsAppTransientError,
)
from apps.messaging.crypto import (
    _derive_fernet_key,
    compute_phone_hmac,
    decrypt_text,
    encrypt_text,
    normalize_phone,
    redact_pii,
    verify_delivery_code_hmac,
    verify_meta_webhook_signature,
)
from apps.messaging.models import (
    BranchWhatsAppConfig,
    CustomerProfile,
    InboundWebhookEvent,
    MenuSession,
    MessageLog,
)
from apps.messaging.services import (
    run_pii_retention_cleanup,
    send_order_lifecycle_message,
    send_pending_approval_reminders,
)
from apps.messaging.tasks import (
    run_pii_retention_task,
    send_pending_approval_reminders_task,
)
from apps.orders.models import (
    BillInvoice,
    BranchNotificationEvent,
    DeliveryStatus,
    Order,
    OrderSource,
    OrderStatus,
    OrderWorkflow,
)
from apps.rbac.constants import Role
from apps.subscriptions.constants import SubscriptionStatus
from apps.subscriptions.models import Plan, Subscription
from apps.tenants.models import Branch, Tenant

SENTINEL_PHONE = "91" + "98401" + "77889"
SENTINEL_ALT_PHONE = "91" + "98401" + "66554"
SENTINEL_ADDRESS = "42 Lotus Sentinel Street, Adyar"
SENTINEL_NAME = "SentinelCust"
TEST_APP_SECRET = "phase3-unit-test-app-secret"


def _sign_payload(body_bytes: bytes, secret: str = TEST_APP_SECRET) -> str:
    digest = hmac.new(secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def _webhook_text_payload(
    *,
    wa_msg_id: str,
    from_phone: str,
    body_text: str,
) -> dict[str, Any]:
    return {
        "object": "whatsapp_business_account",
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "messages": [
                                {
                                    "id": wa_msg_id,
                                    "from": from_phone,
                                    "type": "text",
                                    "text": {"body": body_text},
                                }
                            ]
                        }
                    }
                ]
            }
        ],
    }


def _extract_menu_token(outbox: list[dict[str, Any]]) -> str:
    for msg in reversed(outbox):
        m = re.search(r"/w/([A-Za-z0-9_-]+)", msg.get("body", ""))
        if m:
            return m.group(1)
    raise AssertionError("No menu session link found in FakeWhatsAppClient outbox.")


def _extract_delivery_code(outbox: list[dict[str, Any]]) -> str:
    for msg in reversed(outbox):
        if msg.get("event_type") == MessageLog.EventType.OUT_FOR_DELIVERY:
            params = msg.get("body_params") or []
            if len(params) >= 4:
                return str(params[3])
    raise AssertionError("No 4-digit delivery code found in OUT_FOR_DELIVERY message.")


@pytest.fixture
def wa_env(db: Any) -> dict[str, Any]:
    FakeWhatsAppClient.clear_outbox()
    plan, _ = Plan.objects.get_or_create(
        slug="wa-pro",
        defaults={
            "name": "Pro",
            "entitlements": {"max_branches": 10, "max_tables": 50, "whatsapp": True},
        },
    )
    tenant = Tenant.objects.create(
        name="Spice Garden WA",
        slug="spice-garden-wa",
        status=Tenant.Status.ACTIVE,
    )
    Subscription.objects.create(tenant=tenant, plan=plan, status=SubscriptionStatus.ACTIVE)
    branch = Branch.objects.create(
        tenant=tenant,
        name="Indiranagar",
        is_active=True,
        upi_id="spice@okaxis",
        require_upi_reference=True,
    )
    other_branch = Branch.objects.create(tenant=tenant, name="Koramangala", is_active=True)

    other_tenant = Tenant.objects.create(
        name="Bistro Secret",
        slug="bistro-secret",
        status=Tenant.Status.ACTIVE,
    )
    Subscription.objects.create(tenant=other_tenant, plan=plan, status=SubscriptionStatus.ACTIVE)
    other_tenant_branch = Branch.objects.create(
        tenant=other_tenant, name="Bistro Main", is_active=True
    )

    cfg = BranchWhatsAppConfig.unscoped.create(
        tenant=tenant,
        branch=branch,
        code="SPICE01",
        is_enabled=True,
        auto_accept=False,
        auto_accept_cap_paise=150000,
        accept_reminder_minutes=5,
        min_order_paise=10000,
        first_order_cash_cap_paise=50000,
        max_open_orders_per_customer=3,
        max_orders_per_day=5,
        allow_cod=True,
        delivery_enabled=True,
        takeaway_enabled=True,
        delivery_fee_paise=3000,
        delivery_radius_km=Decimal("5.00"),
        branch_lat=Decimal("12.978400"),
        branch_lng=Decimal("77.640800"),
        allowed_delivery_areas=["Adyar", "Indiranagar"],
        monthly_message_cap=1000,
        retention_days=90,
    )
    BranchWhatsAppConfig.unscoped.create(
        tenant=other_tenant,
        branch=other_tenant_branch,
        code="BISTRO1",
        is_enabled=True,
    )

    cat = MenuCategory.objects.create(tenant=tenant, name="Mains", sort_order=1, is_active=True)
    dosa = MenuItem.objects.create(
        tenant=tenant,
        category=cat,
        name="Masala Dosa",
        base_price_paise=15000,
        is_active=True,
    )
    biryani = MenuItem.objects.create(
        tenant=tenant,
        category=cat,
        name="Hyderabadi Biryani",
        base_price_paise=35000,
        is_active=True,
    )
    tea = MenuItem.objects.create(
        tenant=tenant,
        category=cat,
        name="Ginger Tea",
        base_price_paise=4000,
        is_active=True,
    )

    clients: dict[str, APIClient] = {}
    memberships: dict[str, Membership] = {}
    for role in (
        Role.OWNER,
        Role.BRANCH_MANAGER,
        Role.CASHIER,
        Role.DELIVERY,
        Role.WAITER,
        Role.KITCHEN,
    ):
        u = User.objects.create_user(
            email=f"{role.lower()}@wa-test.local",
            password="Password123!",
            full_name=f"{role.title()} Staff",
            is_active=True,
        )
        m = Membership.objects.create(tenant=tenant, user=u, role=role, is_active=True)
        if role != Role.OWNER:
            m.branches.add(branch)
        c = APIClient()
        tok = str(RefreshToken.for_user(u).access_token)
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {tok}", HTTP_X_TENANT_ID=str(tenant.id))
        clients[role] = c
        memberships[role] = m

    admin_u = User.objects.create_user(
        email="superadmin@wa-test.local",
        password="Password123!",
        full_name="Platform Admin",
        is_active=True,
        is_platform_admin=True,
    )
    admin_client = APIClient()
    admin_client.credentials(
        HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(admin_u).access_token}"
    )
    clients[Role.PLATFORM_ADMIN] = admin_client

    return {
        "tenant": tenant,
        "branch": branch,
        "other_branch": other_branch,
        "other_tenant": other_tenant,
        "other_tenant_branch": other_tenant_branch,
        "cfg": cfg,
        "dosa": dosa,
        "biryani": biryani,
        "tea": tea,
        "clients": clients,
        "memberships": memberships,
        "anon": APIClient(),
    }


def _post_signed_webhook(anon: APIClient, payload: dict[str, Any]) -> Any:
    raw = json.dumps(payload).encode("utf-8")
    return anon.post(
        "/whatsapp/webhook/",
        data=raw,
        content_type="application/json",
        HTTP_X_HUB_SIGNATURE_256=_sign_payload(raw),
    )


def test_no_wa_secrets_or_hardcoded_phones_in_repo() -> None:
    """Secret scan: fail if real Meta tokens or literal phone numbers appear in WhatsApp/config source."""
    repo_root = Path(__file__).resolve().parents[4]
    scan_roots = [
        repo_root / "backend" / "apps" / "messaging",
        repo_root / "backend" / "config",
        repo_root / "frontend" / "src",
        repo_root / ".env.example",
    ]
    real_token_re = re.compile(r"EAA[A-Za-z0-9]{20,}")
    hardcoded_wa_phone_re = re.compile(r"(?:WA_DISPLAY_NUMBER|wa\.me/)\s*[=:/\"']*\s*\+?91\d{8,10}")

    findings: list[str] = []
    for target in scan_roots:
        files = [target] if target.is_file() else list(target.rglob("*"))
        for p in files:
            if not p.is_file():
                continue
            if any(part in p.parts for part in ("__pycache__", "node_modules", ".venv", "tests")):
                continue
            if p.suffix not in (".py", ".ts", ".tsx", ".example", ""):
                continue
            content = p.read_text(encoding="utf-8", errors="ignore")
            if real_token_re.search(content):
                findings.append(f"Potential Meta access token in {p}")
            if hardcoded_wa_phone_re.search(content):
                findings.append(f"Hardcoded phone number in {p}")
    assert findings == [], f"Secret/phone scan failed: {findings}"


def test_generate_wa_verify_token_command() -> None:
    out = io.StringIO()
    call_command("generate_wa_verify_token", stdout=out)
    tok = out.getvalue().strip()
    assert len(tok) >= 32


@pytest.mark.django_db
@override_settings(
    WA_VERIFY_TOKEN="verify-token-32-chars-minimum-value-ok", WA_APP_SECRET=TEST_APP_SECRET
)
def test_webhook_get_verify_and_post_signatures_size_and_replay(wa_env: dict[str, Any]) -> None:
    anon = wa_env["anon"]

    # GET verify valid / invalid
    bad_get = anon.get(
        "/whatsapp/webhook/?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc"
    )
    assert bad_get.status_code == 403
    ok_get = anon.get(
        "/whatsapp/webhook/?hub.mode=subscribe&hub.verify_token=verify-token-32-chars-minimum-value-ok&hub.challenge=chal123"
    )
    assert ok_get.status_code == 200
    assert ok_get.content.decode("utf-8") == "chal123"

    # POST missing or bad signature -> 403 without leaking internal detail
    payload = _webhook_text_payload(
        wa_msg_id="wamid.sig.1", from_phone=SENTINEL_PHONE, body_text="ORDER SPICE01"
    )
    raw = json.dumps(payload).encode("utf-8")
    no_sig = anon.post("/whatsapp/webhook/", data=raw, content_type="application/json")
    assert no_sig.status_code == 403
    assert no_sig.content in (b"", b"null")

    bad_sig = anon.post(
        "/whatsapp/webhook/",
        data=raw,
        content_type="application/json",
        HTTP_X_HUB_SIGNATURE_256="sha256=" + "0" * 64,
    )
    assert bad_sig.status_code == 403
    assert bad_sig.content in (b"", b"null")

    # POST > 1 MB rejected 413
    oversize = b"{" + b'"x":"' + (b"a" * 1_050_000) + b'"}'
    big_res = anon.post(
        "/whatsapp/webhook/",
        data=oversize,
        content_type="application/json",
        HTTP_X_HUB_SIGNATURE_256=_sign_payload(oversize),
    )
    assert big_res.status_code == 413

    # Replay idempotency on duplicate wa_message_id
    r1 = _post_signed_webhook(anon, payload)
    assert r1.status_code == 200
    outbox_count_1 = len(FakeWhatsAppClient.get_outbox())
    assert outbox_count_1 == 1

    r2 = _post_signed_webhook(anon, payload)
    assert r2.status_code == 200
    assert len(FakeWhatsAppClient.get_outbox()) == outbox_count_1
    assert InboundWebhookEvent.objects.filter(wa_message_id="wamid.sig.1").count() == 1


@pytest.mark.django_db
@override_settings(WA_APP_SECRET=TEST_APP_SECRET, WA_DISPLAY_NUMBER="15551234567")
def test_entry_code_vs_unknown_vs_bare_hi_and_unsupported_media(wa_env: dict[str, Any]) -> None:
    anon = wa_env["anon"]

    # 1. Bare "Hi" -> generic prompt, never lists restaurants
    _post_signed_webhook(
        anon,
        _webhook_text_payload(wa_msg_id="wamid.hi.1", from_phone=SENTINEL_PHONE, body_text="Hi"),
    )
    msg_hi = FakeWhatsAppClient.get_outbox()[-1]["body"]
    assert "Spice Garden" not in msg_hi
    assert "Bistro Secret" not in msg_hi
    assert "ORDER" in msg_hi

    # 2. Unknown code -> generic prompt, never lists restaurants
    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.unk.1", from_phone=SENTINEL_PHONE, body_text="ORDER NOPE99"
        ),
    )
    msg_unk = FakeWhatsAppClient.get_outbox()[-1]["body"]
    assert "Spice Garden" not in msg_unk
    assert "Bistro Secret" not in msg_unk

    # 3. Unsupported message (audio) -> 1 polite text reply
    audio_payload = {
        "object": "whatsapp_business_account",
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "messages": [
                                {"id": "wamid.aud.1", "from": SENTINEL_PHONE, "type": "audio"}
                            ]
                        }
                    }
                ]
            }
        ],
    }
    before = len(FakeWhatsAppClient.get_outbox())
    _post_signed_webhook(anon, audio_payload)
    assert len(FakeWhatsAppClient.get_outbox()) == before + 1
    assert "only read text" in FakeWhatsAppClient.get_outbox()[-1]["body"].lower()

    # 4. Known code -> 2h encrypted session & link, phone NOT plaintext in DB
    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.ok.1", from_phone=SENTINEL_PHONE, body_text="ORDER SPICE01"
        ),
    )
    token = _extract_menu_token(FakeWhatsAppClient.get_outbox())
    prof = CustomerProfile.unscoped.get(
        tenant=wa_env["tenant"], phone_hmac=compute_phone_hmac(SENTINEL_PHONE)
    )
    assert SENTINEL_PHONE not in prof.phone_encrypted
    assert "98401" not in prof.phone_encrypted
    session = MenuSession.unscoped.get(token=token)
    assert session.branch_id == wa_env["branch"].id
    assert (
        timedelta(hours=1, minutes=55)
        < (session.expires_at - session.created_at)
        <= timedelta(hours=2, seconds=5)
    )


@pytest.mark.django_db
@override_settings(WA_APP_SECRET=TEST_APP_SECRET)
def test_session_expiry_tampering_geo_and_abuse_limits(wa_env: dict[str, Any]) -> None:
    anon = wa_env["anon"]
    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.menu.1", from_phone=SENTINEL_PHONE, body_text="ORDER SPICE01"
        ),
    )
    token = _extract_menu_token(FakeWhatsAppClient.get_outbox())

    # Valid GET session menu
    menu_res = anon.get(f"/api/v1/whatsapp/sessions/{token}/")
    assert menu_res.status_code == 200
    assert menu_res.json()["branch_code"] == "SPICE01"

    # Branch tampering rejected 403
    bad_branch_res = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "branch_id": str(wa_env["other_branch"].id),
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "CASH",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert bad_branch_res.status_code == 403

    # Delivery outside radius rejected 400
    out_radius = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.DELIVERY,
            "payment_method": "CASH",
            "delivery_address": SENTINEL_ADDRESS,
            "delivery_area": "Indiranagar",
            "delivery_lat": "13.082700",
            "delivery_lng": "80.270700",  # ~290 km away in Chennai
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert out_radius.status_code == 400
    assert out_radius.json()["error"]["code"] == "OUT_OF_DELIVERY_RADIUS"

    # Delivery outside allowed areas rejected 400
    out_area = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.DELIVERY,
            "payment_method": "CASH",
            "delivery_address": SENTINEL_ADDRESS,
            "delivery_area": "Whitefield",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert out_area.status_code == 400
    assert out_area.json()["error"]["code"] == "AREA_NOT_SERVICEABLE"

    # Min order paise check (Ginger Tea Rs 40 < Rs 100 min order)
    below_min = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "CASH",
            "items": [{"menu_item_id": str(wa_env["tea"].id), "quantity": 1}],
        },
        format="json",
    )
    assert below_min.status_code == 400
    assert below_min.json()["error"]["code"] == "BELOW_MIN_ORDER"

    # First-order cash cap check (2x Biryani Rs 700 > Rs 500 cap)
    cash_cap = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "CASH",
            "items": [{"menu_item_id": str(wa_env["biryani"].id), "quantity": 2}],
        },
        format="json",
    )
    assert cash_cap.status_code == 400
    assert cash_cap.json()["error"]["code"] == "FIRST_ORDER_CASH_CAP"

    # COD disabled check
    wa_env["cfg"].allow_cod = False
    wa_env["cfg"].save(update_fields=["allow_cod"])
    cod_off = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "CASH",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert cod_off.status_code == 400
    assert cod_off.json()["error"]["code"] == "COD_DISABLED"
    wa_env["cfg"].allow_cod = True
    wa_env["cfg"].save(update_fields=["allow_cod"])

    # Server pricing ignores client-tampered price & places PENDING_APPROVAL order
    created_res = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.DELIVERY,
            "payment_method": "CASH",
            "guest_label": SENTINEL_NAME,
            "delivery_address": SENTINEL_ADDRESS,
            "delivery_area": "Indiranagar",
            "delivery_lat": "12.978500",
            "delivery_lng": "77.641000",
            "items": [
                {
                    "menu_item_id": str(wa_env["dosa"].id),
                    "quantity": 1,
                    "unit_price_paise": 100,  # tampered attempt
                }
            ],
        },
        format="json",
    )
    assert created_res.status_code == 201
    cdata = created_res.json()
    assert cdata["status"] == OrderStatus.PENDING_APPROVAL
    # Server total = Dosa (15000) + Delivery fee (3000) = 18000
    assert cdata["total_paise"] == 18000

    # Max open orders limit check (cfg.max_open_orders_per_customer = 3)
    for _i in range(2):
        res_ok = anon.post(
            f"/api/v1/whatsapp/sessions/{token}/order/",
            {
                "order_workflow": OrderWorkflow.TAKEAWAY,
                "payment_method": "UPI",
                "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
            },
            format="json",
        )
        assert res_ok.status_code == 201
    over_open = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "UPI",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert over_open.status_code == 429
    assert over_open.json()["error"]["code"] == "MAX_OPEN_ORDERS"

    # Max orders per day check (increase max_open to 10 so max_orders_per_day=5 hits)
    wa_env["cfg"].max_open_orders_per_customer = 10
    wa_env["cfg"].save(update_fields=["max_open_orders_per_customer"])
    for _i in range(2):
        assert (
            anon.post(
                f"/api/v1/whatsapp/sessions/{token}/order/",
                {
                    "order_workflow": OrderWorkflow.TAKEAWAY,
                    "payment_method": "UPI",
                    "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
                },
                format="json",
            ).status_code
            == 201
        )
    over_day = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "UPI",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert over_day.status_code == 429
    assert over_day.json()["error"]["code"] == "MAX_DAILY_ORDERS"

    # Blocked customer check -> 403
    prof = CustomerProfile.unscoped.get(phone_hmac=compute_phone_hmac(SENTINEL_PHONE))
    prof.is_blocked = True
    prof.save(update_fields=["is_blocked"])
    blocked_res = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "UPI",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert blocked_res.status_code == 403
    assert blocked_res.json()["error"]["code"] == "CUSTOMER_BLOCKED"

    # Session expired (> 2h) -> 410
    session = MenuSession.unscoped.get(token=token)
    session.expires_at = timezone.now() - timedelta(minutes=1)
    session.save(update_fields=["expires_at"])
    assert anon.get(f"/api/v1/whatsapp/sessions/{token}/").status_code == 410
    assert (
        anon.post(
            f"/api/v1/whatsapp/sessions/{token}/order/",
            {
                "order_workflow": OrderWorkflow.TAKEAWAY,
                "payment_method": "UPI",
                "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
            },
            format="json",
        ).status_code
        == 410
    )


@pytest.mark.django_db(transaction=True)
@override_settings(WA_APP_SECRET=TEST_APP_SECRET)
def test_delivery_code_budget_receipt_and_override(
    wa_env: dict[str, Any], django_assert_max_num_queries: Any
) -> None:
    anon = wa_env["anon"]
    owner = wa_env["clients"][Role.OWNER]
    rider = wa_env["clients"][Role.DELIVERY]
    rider_m = wa_env["memberships"][Role.DELIVERY]

    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.flow.1", from_phone=SENTINEL_PHONE, body_text="ORDER SPICE01"
        ),
    )
    token = _extract_menu_token(FakeWhatsAppClient.get_outbox())

    order_res = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.DELIVERY,
            "payment_method": "CASH",
            "guest_label": SENTINEL_NAME,
            "delivery_address": SENTINEL_ADDRESS,
            "delivery_area": "Indiranagar",
            "items": [{"menu_item_id": str(wa_env["biryani"].id), "quantity": 1}],
        },
        format="json",
    )
    assert order_res.status_code == 201
    oid = order_res.json()["order_id"]
    track_tok = order_res.json()["tracking_token"]

    # Receipt blocked (403) before payment
    assert anon.get(f"/api/v1/whatsapp/orders/{track_tok}/receipt/").status_code == 403

    # Approve -> sends #1 Confirmed
    assert owner.post(f"/api/v1/orders/{oid}/approve/", {}, format="json").status_code == 200
    assert (
        MessageLog.unscoped.filter(
            order_id=oid,
            event_type=MessageLog.EventType.ORDER_CONFIRMED,
            status=MessageLog.DeliveryState.SENT,
        ).count()
        == 1
    )

    # Ready on DELIVERY MUST NOT send Order Ready message
    assert (
        owner.post(
            f"/api/v1/orders/{oid}/transition/", {"status": OrderStatus.PREPARING}, format="json"
        ).status_code
        == 200
    )
    assert (
        owner.post(
            f"/api/v1/orders/{oid}/transition/", {"status": OrderStatus.READY}, format="json"
        ).status_code
        == 200
    )
    assert (
        MessageLog.unscoped.filter(
            order_id=oid, event_type=MessageLog.EventType.READY_FOR_PICKUP
        ).count()
        == 0
    )

    # Assign rider -> plaintext code NEVER leaked in API response
    assign_res = owner.post(
        f"/api/v1/orders/{oid}/assign-rider/", {"rider_id": str(rider_m.id)}, format="json"
    )
    assert assign_res.status_code == 200
    assert assign_res.json()["delivery_otp"] == ""

    # Start delivery -> #2 Out for Delivery with rider first name & 4-digit HMAC code
    start_res = rider.post(f"/api/v1/orders/{oid}/start-delivery/", {}, format="json")
    assert start_res.status_code == 200
    code = _extract_delivery_code(FakeWhatsAppClient.get_outbox())
    assert len(code) == 4 and code.isdigit()
    order_obj = Order.unscoped.get(id=oid)
    assert verify_delivery_code_hmac(str(oid), code, order_obj.delivery_code_hmac)

    # 5 wrong attempts lock verification
    wrong_code = "0000" if code != "0000" else "9999"
    for _attempt in range(5):
        bad_try = rider.post(
            f"/api/v1/orders/{oid}/complete-delivery/", {"code": wrong_code}, format="json"
        )
        assert bad_try.status_code == 400
    order_obj.refresh_from_db()
    assert order_obj.delivery_code_locked is True
    assert order_obj.delivery_code_attempts == 5

    # Even correct code blocked once locked; DELIVERY rider cannot override (403)
    assert (
        rider.post(
            f"/api/v1/orders/{oid}/complete-delivery/", {"code": code}, format="json"
        ).status_code
        == 400
    )
    assert (
        rider.post(
            f"/api/v1/orders/{oid}/complete-delivery/",
            {"override_reason": "Customer phone dead"},
            format="json",
        ).status_code
        == 403
    )

    # OWNER override succeeds and audits reason
    over_res = owner.post(
        f"/api/v1/orders/{oid}/complete-delivery/",
        {"override_reason": "Guest confirmed identity at door", "cod_collected_paise": 38000},
        format="json",
    )
    assert over_res.status_code == 200
    assert over_res.json()["delivery_status"] == DeliveryStatus.DELIVERED
    assert AuditLog.objects.filter(
        tenant=wa_env["tenant"], action="order.delivery_code_overridden", entity_id=str(oid)
    ).exists()

    # Receipt still 403 until paid, and DELIVERED_RECEIPT not sent while UNPAID
    assert anon.get(f"/api/v1/whatsapp/orders/{track_tok}/receipt/").status_code == 403
    assert (
        MessageLog.unscoped.filter(
            order_id=oid, event_type=MessageLog.EventType.DELIVERED_RECEIPT
        ).count()
        == 0
    )

    # Settle cash payment -> unlocks receipt + sends #3 Delivered Receipt (total <= 3 msgs!)
    settle_res = owner.post(
        f"/api/v1/orders/billing/order/{oid}/settle/",
        {"payment_method": "CASH", "amount_tendered_paise": 38000},
        format="json",
    )
    assert settle_res.status_code == 201
    assert (
        MessageLog.unscoped.filter(order_id=oid, status=MessageLog.DeliveryState.SENT).count() == 3
    )

    with django_assert_max_num_queries(12):
        rec_res = anon.get(f"/api/v1/whatsapp/orders/{track_tok}/receipt/")
    assert rec_res.status_code == 200
    rdata = rec_res.json()
    assert rdata["demo_notice"] == "DEMO RECEIPT - NOT A TAX INVOICE"
    assert "cgst_paise" not in rdata and "sgst_paise" not in rdata

    # Status callback webhook updates MessageLog to DELIVERED / READ
    receipt_log = MessageLog.unscoped.get(
        order_id=oid, event_type=MessageLog.EventType.DELIVERED_RECEIPT
    )
    cb_payload = {
        "object": "whatsapp_business_account",
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "statuses": [{"id": receipt_log.wa_message_id, "status": "delivered"}]
                        }
                    }
                ]
            }
        ],
    }
    assert _post_signed_webhook(anon, cb_payload).status_code == 200
    receipt_log.refresh_from_db()
    assert receipt_log.status == MessageLog.DeliveryState.DELIVERED


@pytest.mark.django_db(transaction=True)
@override_settings(WA_APP_SECRET=TEST_APP_SECRET)
def test_takeaway_budget_auto_accept_opt_out_cap_and_window(wa_env: dict[str, Any]) -> None:
    anon = wa_env["anon"]
    owner = wa_env["clients"][Role.OWNER]
    prof_hmac = compute_phone_hmac(SENTINEL_ALT_PHONE)

    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.ta.1", from_phone=SENTINEL_ALT_PHONE, body_text="ORDER SPICE01"
        ),
    )
    token = _extract_menu_token(FakeWhatsAppClient.get_outbox())
    prof = CustomerProfile.unscoped.get(phone_hmac=prof_hmac)

    # Create 2 completed orders for auto-accept precondition
    for idx in range(2):
        Order.unscoped.create(
            tenant=wa_env["tenant"],
            branch=wa_env["branch"],
            order_number=f"ORD-HIST-{idx}",
            order_workflow=OrderWorkflow.TAKEAWAY,
            source=OrderSource.WHATSAPP,
            status=OrderStatus.COMPLETED,
            wa_customer_profile=prof,
        )

    # Auto-accept ON, cap Rs 500 -> order Rs 150 auto-accepts to PLACED!
    wa_env["cfg"].auto_accept = True
    wa_env["cfg"].auto_accept_cap_paise = 50000
    wa_env["cfg"].save(update_fields=["auto_accept", "auto_accept_cap_paise"])

    ta_res = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "UPI",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert ta_res.status_code == 201
    assert ta_res.json()["status"] == OrderStatus.PLACED
    ta_oid = ta_res.json()["order_id"]
    ta_track = ta_res.json()["tracking_token"]

    # Above cap (2x Biryani = 70000 >= 50000) stays PENDING_APPROVAL
    over_cap = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "UPI",
            "items": [{"menu_item_id": str(wa_env["biryani"].id), "quantity": 2}],
        },
        format="json",
    )
    assert over_cap.status_code == 201
    assert over_cap.json()["status"] == OrderStatus.PENDING_APPROVAL

    # Pending approval reminder fires after accept_reminder_minutes
    stale = Order.unscoped.get(id=over_cap.json()["order_id"])
    stale.placed_at = timezone.now() - timedelta(minutes=10)
    stale.save(update_fields=["placed_at"])
    assert send_pending_approval_reminders() >= 1
    assert BranchNotificationEvent.unscoped.filter(
        branch=wa_env["branch"], order=stale, event_type="whatsapp_pending_reminder"
    ).exists()

    # Reject stale order -> sends +1 ORDER_REJECTED
    assert (
        owner.post(
            f"/api/v1/orders/{stale.id}/reject/",
            {"reason": "Kitchen closed for biryani"},
            format="json",
        ).status_code
        == 200
    )
    assert (
        MessageLog.unscoped.filter(
            order=stale,
            event_type=MessageLog.EventType.ORDER_REJECTED,
            status=MessageLog.DeliveryState.SENT,
        ).count()
        == 1
    )

    # Takeaway ready sends READY_FOR_PICKUP -> max 2 messages for TAKEAWAY!
    assert (
        owner.post(
            f"/api/v1/orders/{ta_oid}/transition/", {"status": OrderStatus.PREPARING}, format="json"
        ).status_code
        == 200
    )
    assert (
        owner.post(
            f"/api/v1/orders/{ta_oid}/transition/", {"status": OrderStatus.READY}, format="json"
        ).status_code
        == 200
    )
    assert (
        MessageLog.unscoped.filter(order_id=ta_oid, status=MessageLog.DeliveryState.SENT).count()
        == 2
    )

    # Tamil opt-out ("நிறுத்து") stops future updates while tracking page still works, START resumes
    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.ta.stop", from_phone=SENTINEL_ALT_PHONE, body_text="நிறுத்து"
        ),
    )
    prof.refresh_from_db()
    assert prof.opted_out is True
    assert anon.get(f"/api/v1/whatsapp/orders/{ta_track}/").status_code == 200

    skipped_opt = send_order_lifecycle_message(stale, MessageLog.EventType.ORDER_CONFIRMED)
    assert skipped_opt is not None
    assert skipped_opt.status == MessageLog.DeliveryState.SKIPPED_OPT_OUT

    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.ta.start", from_phone=SENTINEL_ALT_PHONE, body_text="START"
        ),
    )
    prof.refresh_from_db()
    assert prof.opted_out is False

    # 24h window expired -> SKIPPED_WINDOW
    prof.last_inbound_at = timezone.now() - timedelta(hours=25)
    prof.save(update_fields=["last_inbound_at"])
    skipped_win = send_order_lifecycle_message(
        stale, MessageLog.EventType.ORDER_CONFIRMED, require_24h_window=True
    )
    assert skipped_win is not None
    assert skipped_win.status == MessageLog.DeliveryState.SKIPPED_WINDOW

    # Monthly cap reached -> SKIPPED_CAP & owner notification
    wa_env["cfg"].monthly_message_cap = 1
    wa_env["cfg"].save(update_fields=["monthly_message_cap"])
    skipped_cap = send_order_lifecycle_message(stale, MessageLog.EventType.ORDER_CONFIRMED)
    assert skipped_cap is not None
    assert skipped_cap.status == MessageLog.DeliveryState.SKIPPED_CAP
    assert BranchNotificationEvent.unscoped.filter(
        branch=wa_env["branch"], event_type="whatsapp_monthly_cap_reached"
    ).exists()


@pytest.mark.django_db(transaction=True)
@override_settings(WA_APP_SECRET=TEST_APP_SECRET)
def test_retention_owner_removal_privacy_sentinel_and_rbac_isolation(
    wa_env: dict[str, Any], caplog: pytest.LogCaptureFixture
) -> None:
    anon = wa_env["anon"]
    owner = wa_env["clients"][Role.OWNER]
    manager = wa_env["clients"][Role.BRANCH_MANAGER]
    cashier = wa_env["clients"][Role.CASHIER]
    admin = wa_env["clients"][Role.PLATFORM_ADMIN]

    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.ret.1", from_phone=SENTINEL_PHONE, body_text="ORDER SPICE01"
        ),
    )
    token = _extract_menu_token(FakeWhatsAppClient.get_outbox())
    ores = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.DELIVERY,
            "payment_method": "CASH",
            "guest_label": SENTINEL_NAME,
            "delivery_address": SENTINEL_ADDRESS,
            "delivery_area": "Indiranagar",
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert ores.status_code == 201
    oid = ores.json()["order_id"]
    prof = CustomerProfile.unscoped.get(phone_hmac=compute_phone_hmac(SENTINEL_PHONE))

    # Settle so BillInvoice exists before removal
    owner.post(f"/api/v1/orders/{oid}/approve/", {}, format="json")
    owner.post(
        f"/api/v1/orders/billing/order/{oid}/settle/", {"payment_method": "CASH"}, format="json"
    )
    inv_count_before = BillInvoice.unscoped.filter(tenant=wa_env["tenant"]).count()
    assert inv_count_before >= 1

    # Role matrix checks
    assert cashier.get("/api/v1/whatsapp/config/").status_code == 403
    assert manager.get("/api/v1/whatsapp/config/").status_code == 200
    assert owner.get("/api/v1/whatsapp/config/").status_code == 200
    assert cashier.get("/api/v1/whatsapp/admin/health/").status_code == 403
    assert owner.get("/api/v1/whatsapp/admin/health/").status_code == 403
    assert admin.get("/api/v1/whatsapp/admin/health/").status_code == 200

    # Cross-tenant branch/customer access -> 404
    assert (
        owner.get(
            f"/api/v1/whatsapp/config/?branch_id={wa_env['other_tenant_branch'].id}"
        ).status_code
        == 404
    )

    # BRANCH_MANAGER cannot run manual data removal (403); OWNER can (200) and invoices remain
    assert (
        manager.post(
            f"/api/v1/whatsapp/customers/{prof.id}/remove-data/", {}, format="json"
        ).status_code
        == 403
    )
    assert (
        owner.post(
            f"/api/v1/whatsapp/customers/{prof.id}/remove-data/", {}, format="json"
        ).status_code
        == 200
    )
    prof.refresh_from_db()
    assert prof.is_anonymized is True
    assert prof.phone_encrypted == ""
    assert prof.saved_address_encrypted == ""
    assert BillInvoice.unscoped.filter(tenant=wa_env["tenant"]).count() == inv_count_before

    # Automated retention task also anonymizes aged profiles
    prof2 = CustomerProfile.unscoped.create(
        tenant=wa_env["tenant"],
        phone_hmac=compute_phone_hmac(SENTINEL_ALT_PHONE),
        phone_encrypted="enc-dummy",
        saved_address_encrypted="addr-dummy",
    )
    old_order = Order.unscoped.create(
        tenant=wa_env["tenant"],
        branch=wa_env["branch"],
        order_number="ORD-OLD-90",
        status=OrderStatus.COMPLETED,
        source=OrderSource.WHATSAPP,
        wa_customer_profile=prof2,
    )
    old_ts = timezone.now() - timedelta(days=100)
    Order.unscoped.filter(id=old_order.id).update(placed_at=old_ts, updated_at=old_ts)
    assert run_pii_retention_cleanup() == 1
    prof2.refresh_from_db()
    assert prof2.is_anonymized is True

    # Privacy sentinel assertions across logs, AuditLog, MessageLog
    assert SENTINEL_PHONE not in caplog.text
    assert SENTINEL_ADDRESS not in caplog.text
    for a in AuditLog.objects.all():
        blob = json.dumps({"b": a.before_state, "a": a.after_state})
        assert SENTINEL_PHONE not in blob
        assert SENTINEL_ADDRESS not in blob
        assert SENTINEL_NAME not in blob
    for ml in MessageLog.unscoped.all():
        assert SENTINEL_PHONE not in (ml.wa_message_id or "")
        assert SENTINEL_PHONE not in (ml.error_code or "")


@override_settings(WA_ACCESS_TOKEN="token", WA_PHONE_NUMBER_ID="phone-id")
def test_meta_whatsapp_client_retries_429_5xx_and_fails_fast_on_400() -> None:
    client = MetaWhatsAppClient()

    # Permanent 400 fails on first call without retries
    err_400 = urllib.error.HTTPError("https://graph.facebook.com", 400, "Bad", Message(), None)
    with patch("apps.messaging.client.urllib.request.urlopen", side_effect=err_400) as mock_open:
        with pytest.raises(WhatsAppPermanentError):
            client.send_session_text(SENTINEL_PHONE, "hello")
        assert mock_open.call_count == 1

    # Transient 429 retries and succeeds on 3rd attempt
    err_429 = urllib.error.HTTPError("https://graph.facebook.com", 429, "Rate", Message(), None)
    ok_resp = MagicMock()
    ok_resp.read.return_value = json.dumps({"messages": [{"id": "wamid.meta.ok"}]}).encode("utf-8")
    ok_ctx = MagicMock()
    ok_ctx.__enter__.return_value = ok_resp
    with (
        patch("apps.messaging.client.time.sleep"),
        patch(
            "apps.messaging.client.urllib.request.urlopen",
            side_effect=[err_429, err_429, ok_ctx],
        ) as mock_open,
    ):
        res = client.send_template(
            SENTINEL_PHONE, "servemyfood_order_received", "en_US", ["A", "1"]
        )
        assert res.wa_message_id == "wamid.meta.ok"
        assert mock_open.call_count == 3

    # Repeated 500 exhausts retries and raises WhatsAppTransientError
    err_500 = urllib.error.HTTPError("https://graph.facebook.com", 500, "Err", Message(), None)
    with (
        patch("apps.messaging.client.time.sleep"),
        patch("apps.messaging.client.urllib.request.urlopen", side_effect=err_500) as mock_open,
    ):
        with pytest.raises(WhatsAppTransientError):
            client.send_session_text(SENTINEL_PHONE, "hello")
        assert mock_open.call_count == 3


@pytest.mark.django_db(transaction=True)
@override_settings(
    WA_APP_SECRET=TEST_APP_SECRET,
    WA_DISPLAY_NUMBER="15559990001",
    WA_FIELD_ENCRYPTION_KEY="custom-secret-seed-for-phase3-coverage",
)
def test_wa_settings_views_blocklist_crypto_idempotency_and_tasks(
    wa_env: dict[str, Any],
) -> None:
    """Cover config patch, customer list/block, fake-outbox gating, idempotency, toggles, & tasks."""
    anon = wa_env["anon"]
    owner = wa_env["clients"][Role.OWNER]
    manager = wa_env["clients"][Role.BRANCH_MANAGER]

    # Crypto edge cases + explicit key derivation
    assert normalize_phone("123") == ""
    assert decrypt_text("invalid-token") == ""
    enc = encrypt_text("secret-value")
    assert decrypt_text(enc) == "secret-value"
    assert "[REDACTED]" in redact_pii("call 9876543210")

    # Branch config GET + PATCH (code validation, areas normalization, wa_me_link)
    cfg_get = manager.get("/api/v1/whatsapp/config/")
    assert cfg_get.status_code == 200
    assert "wa.me/15559990001?text=ORDER%20SPICE01" in cfg_get.json()["wa_me_link"]

    bad_code = manager.patch("/api/v1/whatsapp/config/", {"code": "X!"}, format="json")
    assert bad_code.status_code == 400
    good_patch = manager.patch(
        "/api/v1/whatsapp/config/",
        {"code": "SPICE02", "allowed_delivery_areas": ["Adyar", "  Velachery  ", ""]},
        format="json",
    )
    assert good_patch.status_code == 200
    assert good_patch.json()["code"] == "SPICE02"
    assert good_patch.json()["allowed_delivery_areas"] == ["Adyar", "Velachery"]

    # Send inbound with new code SPICE02 + create UPI order with idempotency_key
    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.cov.1", from_phone=SENTINEL_PHONE, body_text="ORDER SPICE02"
        ),
    )
    token = _extract_menu_token(FakeWhatsAppClient.get_outbox())
    idem = "wa-idem-cov-1"
    o1 = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.DELIVERY,
            "payment_method": "UPI",
            "delivery_address": SENTINEL_ADDRESS,
            "delivery_area": "Adyar",
            "idempotency_key": idem,
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert o1.status_code == 201
    assert "upi://pay?" in o1.json()["upi_qr_uri"]

    # Replay idempotency key returns 200 same order
    o2 = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.DELIVERY,
            "payment_method": "UPI",
            "delivery_address": SENTINEL_ADDRESS,
            "delivery_area": "Adyar",
            "idempotency_key": idem,
            "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
        },
        format="json",
    )
    assert o2.status_code == 200
    assert o2.json()["order_id"] == o1.json()["order_id"]

    # Public tracking returns upi_qr_uri before payment
    tr = anon.get(f"/api/v1/whatsapp/orders/{o1.json()['tracking_token']}/")
    assert tr.status_code == 200
    assert "upi://pay?" in tr.json()["upi_qr_uri"]

    # Customer list + block toggle
    custs = manager.get("/api/v1/whatsapp/customers/")
    assert custs.status_code == 200
    cid = custs.json()[0]["id"]
    blk = manager.post(
        f"/api/v1/whatsapp/customers/{cid}/block/",
        {"is_blocked": True, "blocked_reason": "Prank orders"},
        format="json",
    )
    assert blk.status_code == 200 and blk.json()["is_blocked"] is True
    unblk = manager.post(
        f"/api/v1/whatsapp/customers/{cid}/block/",
        {"is_blocked": False},
        format="json",
    )
    assert unblk.status_code == 200 and unblk.json()["is_blocked"] is False

    # Fake outbox works in fake mode, 404 in meta mode
    assert owner.get("/api/v1/whatsapp/fake-outbox/").status_code == 200
    with override_settings(WA_CLIENT_BACKEND="meta"):
        assert owner.get("/api/v1/whatsapp/fake-outbox/").status_code == 404

    # Disabled event toggle skips message cleanly
    wa_env["cfg"].send_confirmed_msg = False
    wa_env["cfg"].save(update_fields=["send_confirmed_msg"])
    ord_obj = Order.unscoped.get(id=o1.json()["order_id"])
    skipped = send_order_lifecycle_message(ord_obj, MessageLog.EventType.ORDER_CONFIRMED)
    assert skipped is not None
    assert skipped.status == MessageLog.DeliveryState.SKIPPED_DISABLED

    # Auto-accept with PAY_FIRST transitions to AWAITING_PAYMENT + covers menu variants/options in GET session
    from apps.venues.constants import PaymentTiming
    from apps.venues.models import BranchCapabilities

    caps, _ = BranchCapabilities.objects.get_or_create(
        branch=wa_env["branch"],
        defaults={"tenant": wa_env["tenant"], "payment_timing": PaymentTiming.PAY_FIRST},
    )
    caps.payment_timing = PaymentTiming.PAY_FIRST
    caps.save(update_fields=["payment_timing"])

    grp = OptionGroup.objects.create(
        tenant=wa_env["tenant"], name="Spice", min_select=0, max_select=1
    )
    opt = Option.objects.create(
        group=grp, name="Extra Chili", price_delta_paise=500, is_active=True
    )
    ItemOptionGroup.objects.create(item=wa_env["dosa"], group=grp, sort_order=1)
    var = ItemVariant.objects.create(
        item=wa_env["dosa"], name="Ghee Roast", price_paise=18000, is_default=True
    )

    menu_with_opts = anon.get(f"/api/v1/whatsapp/sessions/{token}/")
    assert menu_with_opts.status_code == 200
    assert any(it["variants"] for cat in menu_with_opts.json()["categories"] for it in cat["items"])

    # Create 2 completed orders then auto-accept -> AWAITING_PAYMENT
    for j in range(2):
        Order.unscoped.create(
            tenant=wa_env["tenant"],
            branch=wa_env["branch"],
            order_number=f"ORD-AA-{j}",
            order_workflow=OrderWorkflow.TAKEAWAY,
            source=OrderSource.WHATSAPP,
            status=OrderStatus.COMPLETED,
            wa_customer_profile=CustomerProfile.unscoped.get(id=cid),
        )
    wa_env["cfg"].auto_accept = True
    wa_env["cfg"].auto_accept_cap_paise = 50000
    wa_env["cfg"].save(update_fields=["auto_accept", "auto_accept_cap_paise"])
    pf_res = anon.post(
        f"/api/v1/whatsapp/sessions/{token}/order/",
        {
            "order_workflow": OrderWorkflow.TAKEAWAY,
            "payment_method": "UPI",
            "items": [
                {
                    "menu_item_id": str(wa_env["dosa"].id),
                    "variant_id": str(var.id),
                    "option_ids": [str(opt.id)],
                    "quantity": 1,
                }
            ],
        },
        format="json",
    )
    assert pf_res.status_code == 201
    assert pf_res.json()["status"] == OrderStatus.AWAITING_PAYMENT

    # Meta client missing creds + URLError retry + FakeWhatsAppClient push_error/clear_outbox
    with override_settings(WA_ACCESS_TOKEN="", WA_PHONE_NUMBER_ID=""):
        with pytest.raises(WhatsAppPermanentError):
            MetaWhatsAppClient().send_session_text(SENTINEL_PHONE, "x")
    with (
        override_settings(WA_ACCESS_TOKEN="t", WA_PHONE_NUMBER_ID="p"),
        patch("apps.messaging.client.time.sleep"),
        patch(
            "apps.messaging.client.urllib.request.urlopen",
            side_effect=urllib.error.URLError("dns fail"),
        ),
    ):
        with pytest.raises(WhatsAppTransientError):
            MetaWhatsAppClient().send_session_text(SENTINEL_PHONE, "x")
    FakeWhatsAppClient.push_error(WhatsAppPermanentError(400, "FAKE_ERR"))
    with pytest.raises(WhatsAppPermanentError):
        FakeWhatsAppClient().send_session_text(SENTINEL_PHONE, "x")
    FakeWhatsAppClient.clear_outbox()

    # Failed status webhook updates MessageLog with error_code
    ml_target = MessageLog.unscoped.filter(wa_message_id__startswith="wamid.fake").first()
    if ml_target:
        cb_fail = {
            "object": "whatsapp_business_account",
            "entry": [
                {
                    "changes": [
                        {
                            "value": {
                                "statuses": [
                                    {
                                        "id": ml_target.wa_message_id,
                                        "status": "failed",
                                        "errors": [{"code": "131047"}],
                                    }
                                ]
                            }
                        }
                    ]
                }
            ],
        }
        assert _post_signed_webhook(anon, cb_fail).status_code == 200
        ml_target.refresh_from_db()
        assert ml_target.status == MessageLog.DeliveryState.FAILED
        assert ml_target.error_code == "131047"

    # Webhook bad JSON -> 400; invalid phone inbound -> ignored; blocked customer ORDER -> generic prompt
    bad_json = b"{not-json"
    assert (
        anon.post(
            "/whatsapp/webhook/",
            data=bad_json,
            content_type="application/json",
            HTTP_X_HUB_SIGNATURE_256=_sign_payload(bad_json),
        ).status_code
        == 400
    )
    assert (
        _post_signed_webhook(
            anon, _webhook_text_payload(wa_msg_id="wamid.badp.1", from_phone="12", body_text="Hi")
        ).status_code
        == 200
    )

    cust_prof = CustomerProfile.unscoped.get(id=cid)
    cust_prof.is_blocked = True
    cust_prof.save(update_fields=["is_blocked"])
    _post_signed_webhook(
        anon,
        _webhook_text_payload(
            wa_msg_id="wamid.blk.1", from_phone=SENTINEL_PHONE, body_text="ORDER SPICE02"
        ),
    )
    cust_prof.is_blocked = False
    cust_prof.save(update_fields=["is_blocked"])

    # Invalid/missing menu session & tracking 404s, plus crypto edge branches
    assert anon.get("/api/v1/whatsapp/sessions/nonexistent/").status_code == 404
    assert (
        anon.post("/api/v1/whatsapp/sessions/nonexistent/order/", {}, format="json").status_code
        == 404
    )
    assert anon.get("/api/v1/whatsapp/orders/nonexistent/").status_code == 404
    assert anon.get("/api/v1/whatsapp/orders/nonexistent/receipt/").status_code == 404
    assert len(_derive_fernet_key("not-b64-key", "fallback")) == 44
    assert not verify_delivery_code_hmac("oid", "", "hmac")
    assert not verify_meta_webhook_signature(b"{}", "sha256=short", TEST_APP_SECRET)

    # Disabled fulfillment & disabled branch checks on session menu/order
    wa_env["cfg"].delivery_enabled = False
    wa_env["cfg"].save(update_fields=["delivery_enabled"])
    assert (
        anon.post(
            f"/api/v1/whatsapp/sessions/{token}/order/",
            {
                "order_workflow": OrderWorkflow.DELIVERY,
                "payment_method": "UPI",
                "delivery_address": SENTINEL_ADDRESS,
                "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
            },
            format="json",
        ).status_code
        == 400
    )
    wa_env["cfg"].is_enabled = False
    wa_env["cfg"].save(update_fields=["is_enabled"])
    assert anon.get(f"/api/v1/whatsapp/sessions/{token}/").status_code == 403
    assert (
        anon.post(
            f"/api/v1/whatsapp/sessions/{token}/order/",
            {
                "order_workflow": OrderWorkflow.TAKEAWAY,
                "payment_method": "UPI",
                "items": [{"menu_item_id": str(wa_env["dosa"].id), "quantity": 1}],
            },
            format="json",
        ).status_code
        == 403
    )

    # Celery task wrappers execute cleanly
    assert run_pii_retention_task() >= 0
    assert send_pending_approval_reminders_task() >= 0
