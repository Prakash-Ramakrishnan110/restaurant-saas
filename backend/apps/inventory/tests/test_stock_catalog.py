from __future__ import annotations

from decimal import Decimal
from typing import Any

import pytest
from rest_framework import status

from apps.inventory.models import InventoryItem
from apps.inventory.tests.test_p3_inventory import inv_env  # noqa: F401


@pytest.mark.django_db
def test_stock_catalog_list_and_filters(inv_env: dict[str, Any]) -> None:  # noqa: F811
    client = inv_env["clients"]["OWNER"]

    resp = client.get("/api/v1/inventory/catalog/?limit=10")
    assert resp.status_code == status.HTTP_200_OK
    data = resp.json()
    assert data["total_catalog"] == 1495
    assert data["count"] == 1495
    assert len(data["results"]) == 10
    assert "Tea Shop" in data["businesses"]
    assert len(data["categories"]) > 10

    tea_resp = client.get("/api/v1/inventory/catalog/?business=Tea%20Shop&q=tea")
    assert tea_resp.status_code == status.HTTP_200_OK
    tea_data = tea_resp.json()
    assert tea_data["count"] > 0
    assert any("tea" in item["name"].lower() for item in tea_data["results"])


@pytest.mark.django_db
def test_stock_catalog_add_and_idempotency(inv_env: dict[str, Any]) -> None:  # noqa: F811
    owner = inv_env["clients"]["OWNER"]
    cashier = inv_env["clients"]["CASHIER"]
    tenant = inv_env["tenant"]

    # Permission check
    forbidden = cashier.post("/api/v1/inventory/catalog/FE-INV-000001/add/", {})
    assert forbidden.status_code == status.HTTP_403_FORBIDDEN

    # Add from Universal Master
    created = owner.post(
        "/api/v1/inventory/catalog/FE-INV-000001/add/",
        {"reorder_level": "500"},
        format="json",
    )
    assert created.status_code == status.HTTP_201_CREATED
    body = created.json()
    assert body["name"] == "Onion"
    assert body["base_unit"] == "g"
    assert Decimal(body["reorder_level"]) == Decimal("500.000")

    # Idempotent repeat add returns 200
    repeat = owner.post("/api/v1/inventory/catalog/FE-INV-000001/add/", {}, format="json")
    assert repeat.status_code == status.HTTP_200_OK
    assert InventoryItem.unscoped.filter(tenant=tenant, name="Onion").count() == 1

    # Add from Gap Catalogue (includes Tamil name)
    gap_resp = owner.post("/api/v1/inventory/catalog/GAP-0001/add/", {}, format="json")
    assert gap_resp.status_code == status.HTTP_201_CREATED
    gap_body = gap_resp.json()
    assert gap_body["name"] == "Gum Paste"
    assert gap_body["name_ta"] != ""
