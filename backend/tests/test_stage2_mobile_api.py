import uuid

import pytest
from django.utils import timezone

from apps.accounts.models import Membership, User
from apps.menu.models import FoodType, MenuCategory, MenuItem
from apps.orders.models import Order, OrderItem, OrderSource, OrderStatus, OrderWorkflow
from apps.subscriptions.constants import SubscriptionStatus
from apps.subscriptions.models import Plan, Subscription
from apps.tenants.models import Branch, Tenant
from apps.venues.models import DiningTable, Section, SessionStatus, TableSession
from apps.venues.tests.conftest import make_client


@pytest.mark.django_db
def test_top_items_roles_and_isolation():
    plan = Plan.objects.create(name="Top Plan", slug="top-plan", price_paise=10000)
    tenant_a = Tenant.objects.create(
        name="Spice A", slug="spice-a-top", status=Tenant.Status.ACTIVE
    )
    Subscription.objects.create(tenant=tenant_a, plan=plan, status=SubscriptionStatus.ACTIVE)
    branch_a = Branch.objects.create(tenant=tenant_a, name="Main A")
    tenant_b = Tenant.objects.create(
        name="Spice B", slug="spice-b-top", status=Tenant.Status.ACTIVE
    )
    Subscription.objects.create(tenant=tenant_b, plan=plan, status=SubscriptionStatus.ACTIVE)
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
        subtotal_paise=36000,
    )

    roles = [
        "OWNER",
        "BRANCH_MANAGER",
        "CASHIER",
        "WAITER",
        "KITCHEN",
    ]
    for idx, role in enumerate(roles):
        user = User.objects.create_user(
            email=f"top{idx}@example.com", password="Password123!", full_name=f"User {idx}"
        )
        user.must_change_password = False
        user.save(update_fields=["must_change_password"])
        Membership.objects.create(user=user, tenant=tenant_a, role=role)
        client = make_client(user, tenant_a)
        resp = client.get(f"/api/v1/menu/top-items/?branch={branch_a.id}")
        assert resp.status_code == 200
        assert resp.json()["items"][0]["menu_item_id"] == str(dosa.id)
        assert resp.json()["items"][0]["count"] == 4

        # Cross-tenant branch ID vs random UUID must return identical 400 INVALID_REFERENCE
        foreign_resp = client.get(f"/api/v1/menu/top-items/?branch={branch_b.id}")
        random_resp = client.get(f"/api/v1/menu/top-items/?branch={uuid.uuid4()}")
        assert foreign_resp.status_code == 400
        assert random_resp.status_code == 400
        assert foreign_resp.json()["error"]["code"] == "INVALID_REFERENCE"
        assert random_resp.json()["error"]["code"] == "INVALID_REFERENCE"


@pytest.mark.django_db
def test_table_serializer_summary_fields():
    plan = Plan.objects.create(name="Sum Plan", slug="sum-plan", price_paise=10000)
    tenant = Tenant.objects.create(name="Table Sum", slug="table-sum", status=Tenant.Status.ACTIVE)
    Subscription.objects.create(tenant=tenant, plan=plan, status=SubscriptionStatus.ACTIVE)
    from apps.core.context import set_current_tenant

    set_current_tenant(tenant)
    branch = Branch.objects.create(tenant=tenant, name="Main")
    from apps.venues.models import ServiceArea

    area = ServiceArea.objects.create(tenant=tenant, branch=branch, name="Main")
    sec = Section.objects.create(tenant=tenant, branch=branch, service_area=area, name="Hall")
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
    user.must_change_password = False
    user.save(update_fields=["must_change_password"])
    Membership.objects.create(user=user, tenant=tenant, role="WAITER")
    client = make_client(user, tenant)
    resp = client.get("/api/v1/tables/")
    assert resp.status_code == 200
    rows = resp.json().get("results", resp.json())
    row = next(r for r in rows if r["id"] == str(table.id))
    assert row["guest_count"] == 3
    assert row["ready_orders_count"] == 1
    assert row["occupied_since"] is not None
