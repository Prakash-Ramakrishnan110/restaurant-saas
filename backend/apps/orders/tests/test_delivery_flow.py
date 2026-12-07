from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest
from django.test import override_settings
from rest_framework import status

from apps.accounts.models import Membership, User
from apps.inventory.tests.test_p3_inventory import inv_env  # noqa: F401
from apps.orders.models import DeliveryStatus, Order, OrderStatus, OrderWorkflow
from apps.tenants.models import BusinessSettings


@pytest.mark.django_db
@override_settings(
    WHATSAPP_ACCESS_TOKEN="test-token",
    WHATSAPP_PHONE_NUMBER_ID="1234567890",
)
def test_delivery_assign_start_and_complete_flow(inv_env: dict[str, Any]) -> None:  # noqa: F811
    tenant = inv_env["tenant"]
    branch = inv_env["branch"]
    owner_client = inv_env["clients"]["OWNER"]

    # Per-business delivery toggle defaults to False
    biz, _ = BusinessSettings.objects.get_or_create(tenant=tenant)
    assert biz.delivery_enabled is False

    # Create a DELIVERY rider
    rider_user = User.objects.create_user(
        email="rider1@spicevault.test",
        password="Password123!",
        full_name="Karthik Rider",
        is_active=True,
    )
    rider_user.must_change_password = False
    rider_user.save(update_fields=["must_change_password"])
    rider_membership = Membership.objects.create(
        tenant=tenant, user=rider_user, role="DELIVERY", is_active=True
    )

    order = Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        order_number="ORD-DEL-001",
        order_workflow=OrderWorkflow.DELIVERY,
        status=OrderStatus.READY,
        guest_label="Arun",
        guest_phone="9876543210",
        delivery_address="12 Gandhi Road, Chennai",
    )

    # 1. Assign rider
    assign_resp = owner_client.post(
        f"/api/v1/orders/{order.id}/assign-rider/",
        {"rider_id": str(rider_membership.id)},
        format="json",
    )
    assert assign_resp.status_code == status.HTTP_200_OK
    assign_data = assign_resp.json()
    assert assign_data["delivery_status"] == DeliveryStatus.ASSIGNED
    assert assign_data["assigned_rider_name"] == "Karthik Rider"
    otp = assign_data["delivery_otp"]
    assert len(otp) == 4

    # 2. Start delivery (triggers Out for Delivery WhatsApp)
    with patch("apps.orders.whatsapp_service.send_whatsapp_out_for_delivery") as mock_wa:
        start_resp = owner_client.post(
            f"/api/v1/orders/{order.id}/start-delivery/", {}, format="json"
        )
        assert start_resp.status_code == status.HTTP_200_OK
        assert start_resp.json()["delivery_status"] == DeliveryStatus.OUT_FOR_DELIVERY
        mock_wa.assert_called_once()

    # 3. Wrong OTP rejected
    bad_otp = owner_client.post(
        f"/api/v1/orders/{order.id}/complete-delivery/",
        {"otp": "0000" if otp != "0000" else "9999"},
        format="json",
    )
    assert bad_otp.status_code == status.HTTP_400_BAD_REQUEST

    # 4. Correct OTP + COD collected completes delivery
    done_resp = owner_client.post(
        f"/api/v1/orders/{order.id}/complete-delivery/",
        {"otp": otp, "cod_collected_paise": 45000},
        format="json",
    )
    assert done_resp.status_code == status.HTTP_200_OK
    done_data = done_resp.json()
    assert done_data["delivery_status"] == DeliveryStatus.DELIVERED
    assert done_data["status"] == OrderStatus.COMPLETED
    assert done_data["cod_collected_paise"] == 45000

    # 5. Delivery queue summary
    q_resp = owner_client.get("/api/v1/orders/delivery-queue/")
    assert q_resp.status_code == status.HTTP_200_OK
    q_data = q_resp.json()
    assert q_data["summary"]["delivered_count"] == 1
    assert q_data["summary"]["cod_collected_paise"] == 45000
