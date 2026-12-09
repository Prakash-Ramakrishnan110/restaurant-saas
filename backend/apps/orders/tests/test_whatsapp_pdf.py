from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import patch

from django.test import override_settings

from apps.orders.receipt_pdf import generate_80mm_invoice_pdf
from apps.orders.whatsapp_service import (
    generate_default_offer_banner_png,
    send_whatsapp_bill_receipt,
    send_whatsapp_order_ready,
    send_whatsapp_special_offer,
)


def test_generate_80mm_invoice_pdf_returns_valid_pdf() -> None:
    fake_invoice = SimpleNamespace(
        invoice_number="INV-202612-0030",
        created_at=None,
        table_session=None,
        subtotal_paise=60000,
        discount_paise=5000,
        ac_charge_paise=0,
        cgst_paise=5200,
        sgst_paise=5200,
        tax_paise=10400,
        total_paise=65400,
        payment_method="UPI",
        is_settled=True,
        snapshot_lines=[
            {"item_name": "Ambur Chicken Biryani", "quantity": 2, "subtotal_paise": 52000},
            {"item_name": "Curd Rice", "quantity": 1, "subtotal_paise": 8000},
        ],
    )
    pdf_bytes = generate_80mm_invoice_pdf(
        fake_invoice,
        restaurant_name="PP Restaurant",
        branch_name="PP Main",
        gstin="33AAAAA0000A1Z5",
        cashier_name="Prakash",
        token_number=101,
        payment_reference="1234",
        loyalty_summary="Loyalty Points: 120 | Stamps: 3/5",
        review_qr_url="https://g.page/r/example/review",
        review_qr_label="Scan to review PP",
        receipt_footer_text="Thank you for visiting PP!",
    )
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 1000


class _FakeResp:
    def __init__(self, payload: dict[str, object]) -> None:
        self._raw = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._raw

    def __enter__(self) -> _FakeResp:
        return self

    def __exit__(self, *args: object) -> None:
        return None


@override_settings(
    WHATSAPP_ACCESS_TOKEN="test-token",
    WHATSAPP_PHONE_NUMBER_ID="1234567890",
)
def test_send_whatsapp_bill_receipt_attaches_80mm_pdf() -> None:
    calls: list[str] = []

    def fake_urlopen(req, timeout=12):
        calls.append(req.full_url)
        if req.full_url.endswith("/media"):
            return _FakeResp({"id": "media-999"})
        return _FakeResp({"messages": [{"id": "wamid.123"}]})

    with patch("urllib.request.urlopen", side_effect=fake_urlopen):
        res = send_whatsapp_bill_receipt(
            phone="9876543210",
            restaurant_name="PP",
            invoice_number="INV-202612-0030",
            amount_rupees="654.00",
            pdf_bytes=b"%PDF-1.4\nfake",
            pdf_caption="Full 80mm receipt",
        )

    assert res["sent"] is True
    assert res["pdf_attached"] is True
    assert res["document_message_id"] == "wamid.123"
    assert len(calls) == 2  # media upload + single document message


@override_settings(
    WHATSAPP_ACCESS_TOKEN="test-token",
    WHATSAPP_PHONE_NUMBER_ID="1234567890",
)
def test_send_whatsapp_order_ready() -> None:
    with patch(
        "urllib.request.urlopen", return_value=_FakeResp({"messages": [{"id": "wamid.rdy"}]})
    ):
        res = send_whatsapp_order_ready(
            phone="9876543210",
            guest_name="Prakash",
            order_number="ORD-101",
            restaurant_name="PP",
        )
    assert res["sent"] is True
    assert res["message_id"] == "wamid.rdy"


@override_settings(
    WHATSAPP_ACCESS_TOKEN="test-token",
    WHATSAPP_PHONE_NUMBER_ID="1234567890",
)
def test_send_whatsapp_special_offer_with_banner_image() -> None:
    png_bytes = generate_default_offer_banner_png("PP Restaurant", "Flat 20% OFF today!")
    assert png_bytes.startswith(b"\x89PNG")

    calls: list[str] = []

    def fake_urlopen(req, timeout=12):
        calls.append(req.full_url)
        if req.full_url.endswith("/media"):
            return _FakeResp({"id": "img-media-1"})
        return _FakeResp({"messages": [{"id": "wamid.off1"}]})

    with patch("urllib.request.urlopen", side_effect=fake_urlopen):
        res = send_whatsapp_special_offer(
            phone="9876543210",
            restaurant_name="PP Restaurant",
            offer_text="Flat 20% OFF today!",
        )

    assert res["sent"] is True
    assert res["image_attached"] is True
    assert len(calls) == 2  # media upload + template with image header
