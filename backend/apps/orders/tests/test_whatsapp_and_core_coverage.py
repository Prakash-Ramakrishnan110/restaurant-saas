from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status

from apps.accounts.models import Membership, User
from apps.inventory.tests.test_p3_inventory import inv_env  # noqa: F401
from apps.orders.models import BillInvoice, Customer, Order, OrderStatus, OrderWorkflow


@pytest.mark.django_db
@override_settings(
    WHATSAPP_ACCESS_TOKEN="test-token",
    WHATSAPP_PHONE_NUMBER_ID="1234567890",
)
def test_order_and_invoice_whatsapp_and_pdf_actions(
    inv_env: dict[str, Any],  # noqa: F811
) -> None:
    tenant = inv_env["tenant"]
    branch = inv_env["branch"]
    owner_client = inv_env["clients"]["OWNER"]

    # Delivery riders fallback & DELIVERY role prioritization
    r_empty = owner_client.get("/api/v1/orders/delivery-riders/")
    assert r_empty.status_code == status.HTTP_200_OK
    assert len(r_empty.json()) >= 1

    rider_user = User.objects.create_user(
        email="rider-cov@spicevault.test",
        password="Password123!",
        full_name="Karthik Coverage",
        is_active=True,
    )
    rider_user.must_change_password = False
    rider_user.save(update_fields=["must_change_password"])
    Membership.objects.create(tenant=tenant, user=rider_user, role="DELIVERY", is_active=True)

    r_del = owner_client.get("/api/v1/orders/delivery-riders/")
    assert r_del.status_code == status.HTTP_200_OK
    assert any(row["role"] == "DELIVERY" for row in r_del.json())

    # Order without phone -> 400, then send-ready-whatsapp succeeds
    order_no_phone = Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        order_number="ORD-WA-001",
        order_workflow=OrderWorkflow.COUNTER_TOKEN,
        status=OrderStatus.READY,
        guest_label="Selvam",
    )
    bad_ready = owner_client.post(
        f"/api/v1/orders/{order_no_phone.id}/send-ready-whatsapp/", {}, format="json"
    )
    assert bad_ready.status_code == status.HTTP_400_BAD_REQUEST

    with patch(
        "apps.orders.whatsapp_service.send_whatsapp_order_ready",
        return_value={"sent": True, "message_id": "wamid.test1"},
    ):
        ok_ready = owner_client.post(
            f"/api/v1/orders/{order_no_phone.id}/send-ready-whatsapp/",
            {"phone": "9876543210"},
            format="json",
        )
        assert ok_ready.status_code == status.HTTP_200_OK
        assert ok_ready.json()["sent"] is True

    # Invoice receipt-pdf & send-whatsapp
    inv = BillInvoice.objects.create(
        tenant=tenant,
        branch=branch,
        invoice_number="INV-WA-001",
        subtotal_paise=40000,
        total_paise=40000,
        snapshot_lines=[{"item_name": "Mini Idli", "quantity": 2, "subtotal_paise": 40000}],
        is_settled=True,
    )
    pdf_resp = owner_client.get(f"/api/v1/orders/invoices/{inv.id}/receipt-pdf/")
    assert pdf_resp.status_code == status.HTTP_200_OK
    assert pdf_resp["Content-Type"] == "application/pdf"
    assert pdf_resp.content.startswith(b"%PDF-")

    assert (
        owner_client.post(
            f"/api/v1/orders/invoices/{inv.id}/send-whatsapp/", {}, format="json"
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    with patch(
        "apps.orders.whatsapp_service.send_whatsapp_bill_receipt",
        return_value={"sent": True, "pdf_attached": True, "document_message_id": "wamid.doc1"},
    ):
        inv_wa = owner_client.post(
            f"/api/v1/orders/invoices/{inv.id}/send-whatsapp/",
            {"phone": "9876543210"},
            format="json",
        )
        assert inv_wa.status_code == status.HTTP_200_OK
        assert inv_wa.json()["sent"] is True


@pytest.mark.django_db
@override_settings(
    WHATSAPP_ACCESS_TOKEN="test-token",
    WHATSAPP_PHONE_NUMBER_ID="1234567890",
)
def test_customer_send_whatsapp_offer_json_and_multipart(
    inv_env: dict[str, Any],  # noqa: F811
) -> None:
    tenant = inv_env["tenant"]
    owner_client = inv_env["clients"]["OWNER"]

    cust = Customer.objects.create(tenant=tenant, name="Meena", phone="9123456789")

    assert (
        owner_client.post(
            "/api/v1/orders/customers/send-whatsapp-offer/",
            {"offer_text": ""},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            "/api/v1/orders/customers/send-whatsapp-offer/",
            {"offer_text": "Flat 20% OFF"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    with patch(
        "apps.orders.whatsapp_service.send_whatsapp_special_offer",
        return_value={"sent": True, "image_attached": True},
    ) as mock_offer:
        res_json = owner_client.post(
            "/api/v1/orders/customers/send-whatsapp-offer/",
            {
                "offer_text": "Diwali Special 20% OFF",
                "phone": "9876543210",
                "customer_ids": [str(cust.id)],
            },
            format="json",
        )
        assert res_json.status_code == status.HTTP_200_OK
        assert res_json.json()["sent_count"] == 2
        assert mock_offer.call_count == 2

        banner = SimpleUploadedFile("banner.png", b"\x89PNG\r\n\x1a\n", content_type="image/png")
        res_multi = owner_client.post(
            "/api/v1/orders/customers/send-whatsapp-offer/",
            {
                "offer_text": "Pongal Combo",
                "customer_ids": f'["{cust.id}"]',
                "image": banner,
            },
            format="multipart",
        )
        assert res_multi.status_code == status.HTTP_200_OK
        assert res_multi.json()["sent_count"] == 1


@pytest.mark.django_db
def test_health_and_tts_endpoints(inv_env: dict[str, Any]) -> None:  # noqa: F811
    owner_client = inv_env["clients"]["OWNER"]

    health = owner_client.get("/api/v1/health/")
    assert health.status_code == status.HTTP_200_OK
    assert "database_info" in health.json()

    assert owner_client.get("/api/v1/tts/?text=").status_code == status.HTTP_400_BAD_REQUEST

    with patch("apps.core.views.synthesize_tts_mp3", side_effect=RuntimeError("offline")):
        assert (
            owner_client.get("/api/v1/tts/?text=Order%20Ready&lang=UNKNOWN&rate=bad").status_code
            == status.HTTP_503_SERVICE_UNAVAILABLE
        )

    with patch("apps.core.views.synthesize_tts_mp3", return_value=b""):
        assert (
            owner_client.get("/api/v1/tts/?text=Order%20Ready").status_code
            == status.HTTP_503_SERVICE_UNAVAILABLE
        )

    with patch("apps.core.views.synthesize_tts_mp3", return_value=b"ID3-fake-mp3-bytes"):
        ok_tts = owner_client.get("/api/v1/tts/?text=Order%20Ready&lang=TA&rate=1.1")
        assert ok_tts.status_code == status.HTTP_200_OK
        assert ok_tts["Content-Type"] == "audio/mpeg"
        assert ok_tts.content == b"ID3-fake-mp3-bytes"
