import uuid

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Membership, User
from apps.menu.models import FoodType, MenuCategory, MenuItem
from apps.orders.models import Order, OrderItem, OrderSource, OrderStatus, OrderWorkflow
from apps.tenants.models import Branch, Tenant
from apps.venues.models import DiningTable, Section, SessionStatus, TableSession


@pytest.mark.django_db
def test_top_items_roles_and_isolation():
    tenant_a = Tenant.objects.create(name="Spice A", slug="spice-a-top")
    branch_a = Branch.objects.create(tenant=tenant_a, name="Main A")
    tenant_b = Tenant.objects.create(name="Spice B", slug="spice-b-top")
    branch_b = Branch.objects.create(tenant=tenant_b, name="Main B")

    cat = MenuCategory.objects.create(tenant=tenant_a, name="Tiffin")
    dosa = MenuItem.objects.create(
        tenant=tenant_a,
        category=cat,
        name="Masala Dosa",
        food_type=FoodType.VEG,
        base_price_paise=9000,
    )
    order = Order.objects.create(
        tenant=tenant_a,
        branch=branch_a,
        order_number="ORD-TOP-1",
        source=OrderSource.STAFF,
        order_workflow=OrderWorkflow.TABLE_SERVICE,
        status=OrderStatus.SERVED,
        placed_at=timezone.now(),
    )
    OrderItem.objects.create(
        order=order,
        menu_item=dosa,
        item_name=dosa.name,
        quantity=4,
        unit_price_paise=9000,
    )

    roles = [
        "OWNER",
        "BRANCH_MANAGER",
        "CASHIER",
        "WAITER",
        "KITCHEN",
        "INVENTORY_MANAGER",
    ]
    for idx, role in enumerate(roles):
        user = User.objects.create_user(
            email=f"top{idx}@example.com", password="Password123!", full_name=f"User {idx}"
        )
        Membership.objects.create(user=user, tenant=tenant_a, role=role)
        client = APIClient()
        client.force_authenticate(user=user)
        resp = client.get(
            f"/api/v1/menu/top-items/?branch={branch_a.id}",
            HTTP_X_TENANT_ID=str(tenant_a.id),
        )
        assert resp.status_code == 200
        assert resp.json()["items"][0]["menu_item_id"] == str(dosa.id)
        assert resp.json()["items"][0]["count"] == 4

        # Cross-tenant branch ID vs random UUID must return identical 400 INVALID_REFERENCE
        foreign_resp = client.get(
            f"/api/v1/menu/top-items/?branch={branch_b.id}",
            HTTP_X_TENANT_ID=str(tenant_a.id),
        )
        random_resp = client.get(
            f"/api/v1/menu/top-items/?branch={uuid.uuid4()}",
            HTTP_X_TENANT_ID=str(tenant_a.id),
        )
        assert foreign_resp.status_code == 400
        assert random_resp.status_code == 400
        assert foreign_resp.json()["error"]["code"] == "INVALID_REFERENCE"
        assert random_resp.json()["error"]["code"] == "INVALID_REFERENCE"


@pytest.mark.django_db
def test_table_serializer_summary_fields():
    tenant = Tenant.objects.create(name="Table Sum", slug="table-sum")
    branch = Branch.objects.create(tenant=tenant, name="Main")
    sec = Section.objects.create(branch=branch, name="Hall")
    table = DiningTable.objects.create(branch=branch, section=sec, label="T4", capacity=4)
    session = TableSession.objects.create(
        tenant=tenant,
        branch=branch,
        table=table,
        guest_count=3,
        status=SessionStatus.OPEN,
    )
    Order.objects.create(
        tenant=tenant,
        branch=branch,
        table_session=session,
        order_number="ORD-T4-1",
        source=OrderSource.STAFF,
        order_workflow=OrderWorkflow.TABLE_SERVICE,
        status=OrderStatus.READY,
    )

    user = User.objects.create_user(
        email="waiter_sum@example.com", password="Password123!", full_name="Waiter"
    )
    Membership.objects.create(user=user, tenant=tenant, role="WAITER")
    client = APIClient()
    client.force_authenticate(user=user)
    resp = client.get("/api/v1/tables/", HTTP_X_TENANT_ID=str(tenant.id))
    assert resp.status_code == 200
    rows = resp.json().get("results", resp.json())
    row = next(r for r in rows if r["id"] == str(table.id))
    assert row["guest_count"] == 3
    assert row["ready_orders_count"] == 1
    assert row["occupied_since"] is not None
