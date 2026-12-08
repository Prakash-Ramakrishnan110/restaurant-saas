from __future__ import annotations

import io
import json
import sys
import types
import urllib.error
import uuid
from datetime import timedelta
from email.message import Message
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import (
    APIException,
    AuthenticationFailed,
    NotFound,
    PermissionDenied,
    Throttled,
    ValidationError,
)
from rest_framework.test import APIClient

from apps.accounts.models import Membership
from apps.core.exceptions import BusinessRuleError, custom_exception_handler
from apps.core.tts import synthesize_tts_mp3
from apps.inventory.tests.test_p3_inventory import inv_env  # noqa: F401
from apps.menu.models import (
    ItemVariant,
    MenuCategory,
    MenuItem,
    MenuTranslation,
    Option,
    OptionGroup,
)
from apps.menu.translation_service import (
    LLMProvider,
    publish_all_translations,
    sync_tamil_name_field,
)
from apps.orders.models import (
    Customer,
    NextVisitCoupon,
    NextVisitCouponStatus,
    Order,
    OrderStatus,
    OrderWorkflow,
)
from apps.orders.whatsapp_service import (
    _send_whatsapp_template,
    normalize_whatsapp_phone,
    send_whatsapp_out_for_delivery,
    send_whatsapp_special_offer,
)
from apps.tenants.models import Tenant
from apps.venues.models import DiningTable, Section, ServiceArea, TableSession


class _FakeUrllibResp:
    def __init__(self, body: bytes) -> None:
        self._body = body

    def read(self, _limit: int | None = None) -> bytes:
        return self._body

    def __enter__(self) -> _FakeUrllibResp:
        return self

    def __exit__(self, *args: object) -> None:
        return None


@pytest.mark.django_db
def test_customer_coupons_loyalty_and_waiter_activity(
    inv_env: dict[str, Any],  # noqa: F811
) -> None:
    tenant = inv_env["tenant"]
    branch = inv_env["branch"]
    owner_client = inv_env["clients"]["OWNER"]

    # 1. Invalid phone on issue-coupon -> 400
    assert (
        owner_client.post(
            "/api/v1/orders/customers/issue-coupon/", {"phone": "123"}, format="json"
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # 2. Valid issue-coupon creates customer + coupon, repeat updates name
    res1 = owner_client.post(
        "/api/v1/orders/customers/issue-coupon/",
        {"phone": "+91 9876543210", "name": "Lakshmi"},
        format="json",
    )
    assert res1.status_code == status.HTTP_201_CREATED
    code1 = res1.json()["code"]

    res2 = owner_client.post(
        "/api/v1/orders/customers/issue-coupon/",
        {"phone": "9876543210", "name": "Lakshmi R"},
        format="json",
    )
    assert res2.status_code == status.HTTP_201_CREATED
    code2 = res2.json()["code"]

    # 3. Offer disabled -> 400
    biz = tenant.business_settings
    biz.next_visit_offer_enabled = False
    biz.save(update_fields=["next_visit_offer_enabled"])
    assert (
        owner_client.post(
            "/api/v1/orders/customers/issue-coupon/",
            {"phone": "9876543210", "name": "Lakshmi"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    biz.next_visit_offer_enabled = True
    biz.save(update_fields=["next_visit_offer_enabled"])

    # 4. List coupons & lookup by empty / code / phone / missing
    coupons_list = owner_client.get("/api/v1/orders/customers/coupons/")
    assert coupons_list.status_code == status.HTTP_200_OK
    assert len(coupons_list.json()) >= 2

    assert owner_client.get("/api/v1/orders/customers/lookup-coupon/").json()["found"] is False
    assert (
        owner_client.get(f"/api/v1/orders/customers/lookup-coupon/?code={code1}").json()["found"]
        is True
    )
    assert (
        owner_client.get("/api/v1/orders/customers/lookup-coupon/?phone=%2B91%209876543210").json()[
            "found"
        ]
        is True
    )
    assert (
        owner_client.get("/api/v1/orders/customers/lookup-coupon/?code=NOPE000").json()["found"]
        is False
    )

    # 5. Redeem coupon: empty -> 400, missing -> 404, valid -> 200, replay -> 400, expired -> 400
    assert (
        owner_client.post(
            "/api/v1/orders/customers/redeem-coupon/", {"code": ""}, format="json"
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            "/api/v1/orders/customers/redeem-coupon/", {"code": "UNKNOWN9"}, format="json"
        ).status_code
        == status.HTTP_404_NOT_FOUND
    )
    redeem_ok = owner_client.post(
        "/api/v1/orders/customers/redeem-coupon/", {"code": code1}, format="json"
    )
    assert redeem_ok.status_code == status.HTTP_200_OK
    assert redeem_ok.json()["redeemed"] is True

    assert (
        owner_client.post(
            "/api/v1/orders/customers/redeem-coupon/", {"code": code1}, format="json"
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    c2_obj = NextVisitCoupon.objects.get(code=code2)
    c2_obj.expires_at = timezone.now() - timedelta(days=1)
    c2_obj.save(update_fields=["expires_at"])
    assert (
        owner_client.post(
            "/api/v1/orders/customers/redeem-coupon/", {"code": code2}, format="json"
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    c2_obj.refresh_from_db()
    assert c2_obj.status == NextVisitCouponStatus.EXPIRED

    # 6. Customer loyalty validation branches
    cust = Customer.objects.get(tenant=tenant, phone="9876543210")
    assert (
        owner_client.post(
            f"/api/v1/orders/customers/{cust.id}/loyalty/",
            {"action": "EARN", "points": -5},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    earn_ok = owner_client.post(
        f"/api/v1/orders/customers/{cust.id}/loyalty/",
        {"action": "EARN", "spend_paise": 50000, "points": 25},
        format="json",
    )
    assert earn_ok.status_code == status.HTTP_200_OK
    assert (
        owner_client.post(
            f"/api/v1/orders/customers/{cust.id}/loyalty/",
            {"action": "REDEEM", "points": 0},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            f"/api/v1/orders/customers/{cust.id}/loyalty/",
            {"action": "INVALID"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # 7. WaiterActivityView with open session + active order
    waiter_m = (
        Membership.objects.filter(tenant=tenant, role="WAITER", is_active=True).first()
        or Membership.objects.filter(tenant=tenant, is_active=True).first()
    )
    assert waiter_m is not None
    sa = ServiceArea.objects.create(tenant=tenant, branch=branch, name="Hall A")
    sec = Section.objects.create(tenant=tenant, branch=branch, service_area=sa, name="S1")
    tbl = DiningTable.objects.create(
        tenant=tenant, branch=branch, section=sec, label="W1", capacity=4
    )
    sess = TableSession.objects.create(
        tenant=tenant,
        branch=branch,
        table=tbl,
        session_code="SES-W1",
        status="OPEN",
        guest_count=2,
        opened_by=waiter_m,
    )
    Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        table_session=sess,
        placed_by=waiter_m,
        order_number="ORD-WAITER-1",
        tracking_token="tok-waiter-1",
        order_workflow=OrderWorkflow.TABLE_SERVICE,
        status=OrderStatus.PLACED,
    )
    act_res = owner_client.get("/api/v1/orders/waiter-activity/")
    assert act_res.status_code == status.HTTP_200_OK
    assert len(act_res.json()["waiters"]) >= 1


@pytest.mark.django_db
def test_public_claim_coupon_and_public_news_feed(
    inv_env: dict[str, Any],  # noqa: F811
) -> None:
    tenant = inv_env["tenant"]
    branch = inv_env["branch"]
    anon_client = APIClient()

    cancelled_ord = Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        order_number="ORD-CANC-CP",
        tracking_token="tok-canc-cp-1",
        order_workflow=OrderWorkflow.COUNTER_TOKEN,
        status=OrderStatus.CANCELLED,
    )
    assert (
        anon_client.post(
            f"/api/v1/public/orders/{cancelled_ord.tracking_token}/claim-coupon/",
            {"phone": "9876543210", "consent": True},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    ord1 = Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        order_number="ORD-OK-CP-1",
        tracking_token="tok-ok-cp-1",
        order_workflow=OrderWorkflow.COUNTER_TOKEN,
        status=OrderStatus.COMPLETED,
    )
    # Invalid phone, missing consent, invalid birthday
    assert (
        anon_client.post(
            f"/api/v1/public/orders/{ord1.tracking_token}/claim-coupon/",
            {"phone": "123", "consent": True},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        anon_client.post(
            f"/api/v1/public/orders/{ord1.tracking_token}/claim-coupon/",
            {"phone": "9876543210", "consent": False},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        anon_client.post(
            f"/api/v1/public/orders/{ord1.tracking_token}/claim-coupon/",
            {"phone": "9876543210", "consent": True, "birthday": "bad-date"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Valid claim -> 201, replay -> 200
    claim_res = anon_client.post(
        f"/api/v1/public/orders/{ord1.tracking_token}/claim-coupon/",
        {
            "phone": "+91 9876543210",
            "name": "Kavya",
            "consent": True,
            "birthday": "1995-05-15",
        },
        format="json",
    )
    assert claim_res.status_code == status.HTTP_201_CREATED
    replay_res = anon_client.post(
        f"/api/v1/public/orders/{ord1.tracking_token}/claim-coupon/",
        {"phone": "9876543210", "consent": True},
        format="json",
    )
    assert replay_res.status_code == status.HTTP_200_OK
    assert replay_res.json()["code"] == claim_res.json()["code"]

    # Second order with same phone updates existing customer
    ord2 = Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        order_number="ORD-OK-CP-2",
        tracking_token="tok-ok-cp-2",
        order_workflow=OrderWorkflow.COUNTER_TOKEN,
        status=OrderStatus.COMPLETED,
    )
    claim2 = anon_client.post(
        f"/api/v1/public/orders/{ord2.tracking_token}/claim-coupon/",
        {"phone": "9876543210", "name": "Kavya S", "consent": True},
        format="json",
    )
    assert claim2.status_code == status.HTTP_201_CREATED

    # PublicNewsFeedView RSS parse + cache + fallback
    cache.delete("public_news_v1:en:top")
    cache.delete("public_news_v1:ta:sports")
    rss_xml = (
        b"<rss><channel>"
        b"<item><title></title></item>"
        b"<item><title><b>Chennai Metro Expansion</b> - The Hindu</title>"
        b"<link>https://example.com/news1</link><pubDate>Mon, 01 Dec 2026</pubDate></item>"
        b"<item><title>Idli Breakfast Boom - Times of India</title>"
        b"<source>Times of India</source><link>http://insecure.local</link></item>"
        b"</channel></rss>"
    )
    with patch("urllib.request.urlopen", return_value=_FakeUrllibResp(rss_xml)):
        r_ok = anon_client.get("/api/v1/public/news/?lang=xx&category=bad")
        assert r_ok.status_code == status.HTTP_200_OK
        assert r_ok.json()["is_fallback"] is False
        assert len(r_ok.json()["items"]) == 2
        # Cache hit on repeat
        r_cached = anon_client.get("/api/v1/public/news/?lang=en&category=top")
        assert r_cached.status_code == status.HTTP_200_OK

    with patch("urllib.request.urlopen", side_effect=OSError("offline")):
        r_fb = anon_client.get("/api/v1/public/news/?lang=ta&category=sports")
        assert r_fb.status_code == status.HTTP_200_OK
        assert r_fb.json()["is_fallback"] is True


@pytest.mark.django_db
def test_tts_cleanup_command_combos_and_out_for_delivery_wa(
    inv_env: dict[str, Any],  # noqa: F811
    tmp_path: Path,
) -> None:
    tenant = inv_env["tenant"]
    owner_client = inv_env["clients"]["OWNER"]

    # 1. Edge TTS synthesis with fake edge_tts module + disk/Redis caching
    assert synthesize_tts_mp3("   ") == b""
    cache.clear()

    class _FakeCommunicate:
        def __init__(self, text: str, voice: str, rate: str) -> None:
            self.text = text

        async def stream(self):
            yield {"type": "audio", "data": b"MP3_HDR"}
            yield {"type": "WordBoundary", "data": b"ignored"}
            yield {"type": "audio", "data": bytearray(b"_BODY")}

    fake_edge_tts = types.SimpleNamespace(Communicate=_FakeCommunicate)
    with override_settings(MEDIA_ROOT=str(tmp_path)):
        with patch.dict(sys.modules, {"edge_tts": fake_edge_tts}):
            out1 = synthesize_tts_mp3("Order 5 ready", "TA", 1.1)
            assert out1 == b"MP3_HDR_BODY"
            # Hit cache
            assert synthesize_tts_mp3("Order 5 ready", "TA", 1.1) == b"MP3_HDR_BODY"
            # Clear cache -> hit disk file
            cache.clear()
            assert synthesize_tts_mp3("Order 5 ready", "TA", 1.1) == b"MP3_HDR_BODY"

    # Empty stream branch
    class _EmptyCommunicate:
        def __init__(self, text: str, voice: str, rate: str) -> None:
            pass

        async def stream(self):
            if False:
                yield {}

    cache.clear()
    with override_settings(MEDIA_ROOT=str(tmp_path / "empty")):
        with patch.dict(
            sys.modules, {"edge_tts": types.SimpleNamespace(Communicate=_EmptyCommunicate)}
        ):
            assert synthesize_tts_mp3("Quiet", "EN", 1.0) == b""

    # 2. Combo serializer create & update validation
    cat = MenuCategory.objects.create(tenant=tenant, name="Combos")
    i1 = MenuItem.objects.create(
        tenant=tenant, category=cat, name="Idli (2 Pcs)", base_price_paise=4000
    )
    i2 = MenuItem.objects.create(
        tenant=tenant, category=cat, name="Filter Coffee", base_price_paise=3000
    )

    bad_unknown = owner_client.post(
        "/api/v1/menu/items/",
        {
            "category": str(cat.id),
            "name": "Morning Combo",
            "base_price_paise": 6000,
            "is_combo": True,
            "combo_components": [{"item_id": str(uuid.uuid4()), "quantity": 1}],
        },
        format="json",
    )
    assert bad_unknown.status_code == status.HTTP_400_BAD_REQUEST

    bad_single = owner_client.post(
        "/api/v1/menu/items/",
        {
            "category": str(cat.id),
            "name": "Morning Single Combo",
            "base_price_paise": 6000,
            "is_combo": True,
            "combo_components": [{"item_id": str(i1.id), "quantity": 1}],
        },
        format="json",
    )
    assert bad_single.status_code == status.HTTP_400_BAD_REQUEST

    combo_ok = owner_client.post(
        "/api/v1/menu/items/",
        {
            "category": str(cat.id),
            "name": "Breakfast Combo",
            "base_price_paise": 6000,
            "is_combo": True,
            "combo_components": [
                {"item_id": str(i1.id), "quantity": 2},
                {"item_id": str(i2.id), "quantity": 1},
            ],
        },
        format="json",
    )
    assert combo_ok.status_code == status.HTTP_201_CREATED
    combo_id = combo_ok.json()["id"]
    assert len(combo_ok.json()["combo_items"]) == 2
    assert combo_ok.json()["combo_compare_price_paise"] == 11000

    combo_patch = owner_client.patch(
        f"/api/v1/menu/items/{combo_id}/",
        {
            "combo_components": [
                {"item_id": str(i1.id), "quantity": 1},
                {"item_id": str(i2.id), "quantity": 2},
            ]
        },
        format="json",
    )
    assert combo_patch.status_code == status.HTTP_200_OK

    # 3. send_whatsapp_out_for_delivery (missing creds & mocked success)
    with override_settings(WHATSAPP_ACCESS_TOKEN="", WHATSAPP_PHONE_NUMBER_ID=""):
        with pytest.raises(BusinessRuleError):
            send_whatsapp_out_for_delivery(
                phone="9876543210",
                order_number="ORD-D1",
                restaurant_name="Spice",
                rider_name="Karthik",
            )

    with override_settings(WHATSAPP_ACCESS_TOKEN="tkn", WHATSAPP_PHONE_NUMBER_ID="12345"):
        ok_payload = json.dumps({"messages": [{"id": "wamid.ofd1"}]}).encode("utf-8")
        with patch("urllib.request.urlopen", return_value=_FakeUrllibResp(ok_payload)):
            ofd_ok = send_whatsapp_out_for_delivery(
                phone="9876543210",
                order_number="ORD-D1",
                restaurant_name="Spice",
                rider_name="Karthik",
            )
            assert ofd_ok["sent"] is True

    # 4. cleanup_test_tenants management command (both delete with mocked cursor & already-clean paths)
    Tenant.objects.create(name="Temp Cleanup", slug="tmp-cleanup-xyz")
    fake_cursor = MagicMock()
    fake_cursor.__enter__.return_value = fake_cursor
    fake_cursor.fetchall.return_value = [("orders_stamp_programs",)]
    fake_conn = MagicMock()
    fake_conn.cursor.return_value = fake_cursor
    with patch("apps.core.management.commands.cleanup_test_tenants.connection", fake_conn):
        call_command("cleanup_test_tenants")
    assert fake_cursor.execute.call_count >= 5

    Tenant.objects.filter(slug="tmp-cleanup-xyz").delete()
    with patch(
        "apps.core.management.commands.cleanup_test_tenants.Tenant.objects.exclude",
        return_value=[],
    ):
        call_command("cleanup_test_tenants")

    # 5. Gemini translation error / fence / padding edge branches
    prov = LLMProvider(
        provider_name="gemini",
        api_key="test-key",
        model="gemini-2.0-flash",
    )
    assert prov.translate_batch([], "ta") == []
    no_key = LLMProvider(provider_name="gemini", api_key="")
    with pytest.raises(BusinessRuleError):
        no_key.translate_batch(["Idli"], "ta")
    other_prov = LLMProvider(provider_name="custom", api_key="k")
    with pytest.raises(BusinessRuleError):
        other_prov.translate_batch(["Idli"], "ta")

    fenced_resp = json.dumps(
        {"candidates": [{"content": {"parts": [{"text": '```json\n["இட்லி"]\n```'}]}}]}
    ).encode("utf-8")
    with patch("urllib.request.urlopen", return_value=_FakeUrllibResp(fenced_resp)):
        out_ta = prov.translate_batch(["Idli", "Vada"], "ta")
        assert out_ta == ["இட்லி", ""]

    with patch(
        "urllib.request.urlopen",
        side_effect=urllib.error.HTTPError("https://x", 500, "err", Message(), io.BytesIO(b"fail")),
    ):
        with pytest.raises(BusinessRuleError):
            prov.translate_batch(["Idli"], "ta")

    with patch(
        "urllib.request.urlopen",
        side_effect=urllib.error.HTTPError("https://x", 404, "nf", Message(), io.BytesIO(b"nf")),
    ):
        with pytest.raises(BusinessRuleError):
            prov.translate_batch(["Idli"], "ta")

    with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("down")):
        with pytest.raises(BusinessRuleError):
            prov.translate_batch(["Idli"], "ta")

    bad_json = json.dumps({"candidates": [{"content": {"parts": [{"text": "{}"}]}}]}).encode(
        "utf-8"
    )
    with patch("urllib.request.urlopen", return_value=_FakeUrllibResp(bad_json)):
        with pytest.raises(BusinessRuleError):
            prov.translate_batch(["Idli"], "ta")


@pytest.mark.django_db
def test_order_transitions_whatsapp_fallbacks_and_exception_handler(
    inv_env: dict[str, Any],  # noqa: F811
) -> None:
    tenant = inv_env["tenant"]
    branch = inv_env["branch"]
    owner_client = inv_env["clients"]["OWNER"]

    # 1. OrderViewSet.transition (missing -> 400, PLACED -> PREPARING -> READY -> COMPLETED)
    ord_t = Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        order_number="ORD-TRN-1",
        tracking_token="tok-trn-1",
        order_workflow=OrderWorkflow.COUNTER_TOKEN,
        status=OrderStatus.PLACED,
    )
    assert (
        owner_client.post(f"/api/v1/orders/{ord_t.id}/transition/", {}, format="json").status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            f"/api/v1/orders/{ord_t.id}/transition/", {"status": "PREPARING"}, format="json"
        ).status_code
        == status.HTTP_200_OK
    )
    assert (
        owner_client.post(
            f"/api/v1/orders/{ord_t.id}/transition/", {"status": "READY"}, format="json"
        ).status_code
        == status.HTTP_200_OK
    )
    comp_res = owner_client.post(
        f"/api/v1/orders/{ord_t.id}/transition/", {"status": "COMPLETED"}, format="json"
    )
    assert comp_res.status_code == status.HTTP_200_OK
    assert comp_res.json()["status"] == OrderStatus.COMPLETED

    # 2. Report delay & sound defaults & list query params (including date filter)
    assert (
        owner_client.get(
            f"/api/v1/orders/?branch_id={branch.id}&workflow=COUNTER_TOKEN&date={timezone.localdate().isoformat()}"
        ).status_code
        == status.HTTP_200_OK
    )
    assert owner_client.get("/api/v1/reports/orders-delay/").status_code == status.HTTP_200_OK
    assert owner_client.get("/api/v1/events/sound-defaults/").status_code == status.HTTP_200_OK

    # 3. WhatsApp phone normalization, HTTP/URL failures & offer image fallback
    assert normalize_whatsapp_phone("09876543210") == "919876543210"
    with override_settings(WHATSAPP_ACCESS_TOKEN="tkn", WHATSAPP_PHONE_NUMBER_ID="12345"):
        err_json = json.dumps({"error": {"message": "Template rejected"}}).encode("utf-8")
        with patch(
            "urllib.request.urlopen",
            side_effect=urllib.error.HTTPError(
                "https://wa", 400, "bad", Message(), io.BytesIO(err_json)
            ),
        ):
            with pytest.raises(BusinessRuleError):
                _send_whatsapp_template(
                    phone="9876543210", template_name="demo", body_parameters=["a"]
                )

        with patch("urllib.request.urlopen", side_effect=OSError("net down")):
            with pytest.raises(BusinessRuleError):
                _send_whatsapp_template(
                    phone="9876543210", template_name="demo", body_parameters=["a"]
                )

        # Header upload fails -> falls back to text-only template
        def fake_offer_open(req, timeout=12):
            if req.full_url.endswith("/media"):
                raise OSError("upload failed")
            return _FakeUrllibResp(json.dumps({"messages": [{"id": "wamid.txt1"}]}).encode("utf-8"))

        with patch("urllib.request.urlopen", side_effect=fake_offer_open):
            fb_res = send_whatsapp_special_offer(
                phone="9876543210", restaurant_name="Spice", offer_text="10% Off"
            )
            assert fb_res["sent"] is True
            assert fb_res["image_attached"] is False

    # 4. custom_exception_handler branches
    class _CustomValExc(ValidationError):
        default_code = "custom_code"

    class _ListApiExc(APIException):
        status_code = 400
        default_code = "list_err"

    class _DictApiExc(APIException):
        status_code = 400
        default_code = "dict_err"

    for exc_obj, expected_code in [
        (_CustomValExc({"x": ["bad"]}), "CUSTOM_CODE"),
        (AuthenticationFailed({"reason": "expired"}), "AUTHENTICATION_FAILED"),
        (PermissionDenied({"reason": "locked"}), "PERMISSION_DENIED"),
        (NotFound({"reason": "missing"}), "NOT_FOUND"),
        (Throttled(wait=15), "RATE_LIMITED"),
        (_ListApiExc(["one", "two"]), "LIST_ERR"),
        (_DictApiExc({"a": "b"}), "DICT_ERR"),
        (APIException("plain msg"), "ERROR"),
    ]:
        handled = custom_exception_handler(exc_obj, {})
        assert handled is not None
        assert handled.data["error"]["code"] == expected_code

    # 5. publish_all_translations + sync_tamil_name_field for all entity types
    cat_tr = MenuCategory.objects.create(tenant=tenant, name="Tiffin Tr")
    item_tr = MenuItem.objects.create(
        tenant=tenant, category=cat_tr, name="Masala Dosa Tr", base_price_paise=12000
    )
    var_tr = ItemVariant.objects.create(item=item_tr, name="Large", price_paise=14000)
    og_tr = OptionGroup.objects.create(tenant=tenant, name="Addons")
    opt_tr = Option.objects.create(group=og_tr, name="Extra Ghee", price_delta_paise=1500)
    sync_tamil_name_field(
        tenant=tenant, entity_type="CATEGORY", entity_id=cat_tr.id, field="description", text="x"
    )
    for etype, eid, txt in [
        (MenuTranslation.EntityType.CATEGORY, cat_tr.id, "டிபன்"),
        (MenuTranslation.EntityType.ITEM, item_tr.id, "மசாலா தோசை"),
        (MenuTranslation.EntityType.VARIANT, var_tr.id, "பெரியது"),
        (MenuTranslation.EntityType.OPTION_GROUP, og_tr.id, "சேர்க்கை"),
        (MenuTranslation.EntityType.OPTION, opt_tr.id, "நெய்"),
    ]:
        MenuTranslation.objects.create(
            tenant=tenant,
            entity_type=etype,
            entity_id=eid,
            language="ta",
            field="name",
            text=txt,
            status=MenuTranslation.Status.DRAFT,
        )
    MenuTranslation.objects.create(
        tenant=tenant,
        entity_type=MenuTranslation.EntityType.ITEM,
        entity_id=item_tr.id,
        language="ta",
        field="description",
        text="   ",
        status=MenuTranslation.Status.DRAFT,
    )
    pub_res = publish_all_translations(tenant=tenant, language="ta", reviewer=inv_env["owner"])
    assert pub_res["published_count"] == 5
