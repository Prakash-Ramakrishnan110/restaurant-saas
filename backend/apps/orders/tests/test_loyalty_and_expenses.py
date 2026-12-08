from __future__ import annotations

from typing import Any

import pytest
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Membership, User
from apps.core.context import set_current_tenant
from apps.orders.models import (
    BillInvoice,
    DailyExpense,
    DailyExpenseCategory,
    Order,
    OrderStatus,
    OrderWorkflow,
    PaymentMethod,
    StampProgram,
)
from apps.rbac.constants import Role
from apps.subscriptions.constants import SubscriptionStatus
from apps.subscriptions.models import Plan, Subscription
from apps.tenants.models import Branch, BusinessSettings, Tenant


@pytest.fixture
def loyalty_env():
    set_current_tenant(None)
    plan = Plan.objects.create(
        name="Loyalty Pro",
        slug="loyalty-pro-test",
        price_paise=299900,
        entitlements={"max_branches": 5, "max_tables": 50, "loyalty_stamps": True},
    )
    tenant = Tenant.objects.create(
        name="Madras Roast House",
        slug="madras-roast-test",
        status=Tenant.Status.ACTIVE,
        business_type=Tenant.BusinessType.RESTAURANT,
    )
    BusinessSettings.objects.create(tenant=tenant, invoice_prefix="MRH-")
    Subscription.objects.create(tenant=tenant, plan=plan, status=SubscriptionStatus.ACTIVE)
    branch = Branch.unscoped.create(tenant=tenant, name="MRH Main", is_active=True)

    owner = User.objects.create_user(
        email="owner@madrasroast.test", password="Password123!", full_name="Owner Roast"
    )
    owner.must_change_password = False
    owner.save(update_fields=["must_change_password"])
    Membership.objects.create(tenant=tenant, user=owner, role=Role.OWNER, is_active=True)

    waiter = User.objects.create_user(
        email="waiter@madrasroast.test", password="Password123!", full_name="Waiter Roast"
    )
    waiter.must_change_password = False
    waiter.save(update_fields=["must_change_password"])
    Membership.objects.create(tenant=tenant, user=waiter, role=Role.WAITER, is_active=True)

    def make_client(u: User) -> APIClient:
        c = APIClient()
        token = str(RefreshToken.for_user(u).access_token)
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {token}", HTTP_X_TENANT_ID=str(tenant.id))
        return c

    set_current_tenant(tenant)
    yield {
        "tenant": tenant,
        "branch": branch,
        "plan": plan,
        "owner": owner,
        "waiter": waiter,
        "owner_client": make_client(owner),
        "waiter_client": make_client(waiter),
        "anon_client": APIClient(),
    }
    set_current_tenant(None)


@pytest.mark.django_db
def test_stamp_program_get_and_patch_flow(loyalty_env: dict[str, Any]) -> None:
    owner_client = loyalty_env["owner_client"]
    waiter_client = loyalty_env["waiter_client"]

    # Waiter cannot edit program, but can view
    get_res = owner_client.get("/api/v1/orders/loyalty/program/")
    assert get_res.status_code == status.HTTP_200_OK
    assert get_res.json()["entitled"] is True
    assert get_res.json()["is_enabled"] is False

    forbid_res = waiter_client.patch(
        "/api/v1/orders/loyalty/program/", {"is_enabled": True}, format="json"
    )
    assert forbid_res.status_code == status.HTTP_403_FORBIDDEN

    # Owner configures valid program thresholds
    patch_res = owner_client.patch(
        "/api/v1/orders/loyalty/program/",
        {
            "is_enabled": True,
            "title": "Coffee Club",
            "total_stamps": 8,
            "reward_1_at": 4,
            "reward_1_title": "Free Filter Coffee",
            "reward_2_at": 8,
            "reward_2_title": "Free Meal Box",
            "google_review_url": "https://g.page/r/madras-roast",
            "instagram_url": "https://instagram.com/madrasroast",
            "pass_tagline": "Come back soon!",
        },
        format="json",
    )
    assert patch_res.status_code == status.HTTP_200_OK
    data = patch_res.json()
    assert data["is_enabled"] is True
    assert data["total_stamps"] == 8
    assert data["reward_1_at"] == 4
    assert data["reward_2_at"] == 8

    # Edge clamping: reward_1 > total, clamped to min 2..20
    clamp_res = owner_client.patch(
        "/api/v1/orders/loyalty/program/",
        {"total_stamps": 1, "reward_1_at": 9, "reward_2_at": 15},
        format="json",
    )
    assert clamp_res.status_code == status.HTTP_200_OK
    assert clamp_res.json()["total_stamps"] == 2
    assert clamp_res.json()["reward_1_at"] <= clamp_res.json()["reward_2_at"]


@pytest.mark.django_db
def test_public_loyalty_join_card_detail_and_staff_stamp_redeem(
    loyalty_env: dict[str, Any],
) -> None:
    tenant = loyalty_env["tenant"]
    branch = loyalty_env["branch"]
    owner_client = loyalty_env["owner_client"]
    anon_client = loyalty_env["anon_client"]

    # Unknown tenant -> 404
    assert (
        anon_client.get("/api/v1/orders/public/loyalty/unknown-slug/").status_code
        == status.HTTP_404_NOT_FOUND
    )

    # Disabled program -> join blocked
    StampProgram.objects.create(
        tenant=tenant, is_enabled=False, total_stamps=4, reward_1_at=2, reward_2_at=4
    )
    pub_off = anon_client.get(f"/api/v1/orders/public/loyalty/{tenant.slug}/")
    assert pub_off.status_code == status.HTTP_200_OK
    assert pub_off.json()["is_enabled"] is False

    join_off = anon_client.post(
        f"/api/v1/orders/public/loyalty/{tenant.slug}/join/",
        {"phone": "9876543210", "name": "Priya"},
        format="json",
    )
    assert join_off.status_code == status.HTTP_403_FORBIDDEN

    # Enable program
    owner_client.patch(
        "/api/v1/orders/loyalty/program/",
        {"is_enabled": True, "total_stamps": 4, "reward_1_at": 2, "reward_2_at": 4},
        format="json",
    )

    # Bad phone validation
    bad_phone = anon_client.post(
        f"/api/v1/orders/public/loyalty/{tenant.slug}/join/",
        {"phone": "123", "name": "Priya"},
        format="json",
    )
    assert bad_phone.status_code == status.HTTP_400_BAD_REQUEST

    # Valid join + idempotent repeat join
    join_ok = anon_client.post(
        f"/api/v1/orders/public/loyalty/{tenant.slug}/join/",
        {"phone": "9876543210", "name": "Priya"},
        format="json",
    )
    assert join_ok.status_code in (status.HTTP_200_OK, status.HTTP_201_CREATED)
    card_code = join_ok.json()["card"]["card_code"]

    join_again = anon_client.post(
        f"/api/v1/orders/public/loyalty/{tenant.slug}/join/",
        {"phone": "+91 9876543210", "name": "Priya K"},
        format="json",
    )
    assert join_again.status_code == status.HTTP_200_OK
    assert join_again.json()["card"]["card_code"] == card_code

    # Public card detail & 404
    assert (
        anon_client.get("/api/v1/orders/public/loyalty/card/NOPE999/").status_code
        == status.HTTP_404_NOT_FOUND
    )
    card_detail = anon_client.get(f"/api/v1/orders/public/loyalty/card/{card_code}/")
    assert card_detail.status_code == status.HTTP_200_OK
    assert card_detail.json()["card"]["customer_name"] == "Priya"

    # Staff list & search
    list_res = owner_client.get("/api/v1/orders/loyalty/cards/?q=Priya")
    assert list_res.status_code == status.HTTP_200_OK
    assert len(list_res.json()) == 1

    # Staff stamp actions: unknown card -> 404, invalid action -> 400
    assert (
        owner_client.post(
            "/api/v1/orders/loyalty/cards/NOPE999/stamp/", {"action": "STAMP"}, format="json"
        ).status_code
        == status.HTTP_404_NOT_FOUND
    )
    assert (
        owner_client.post(
            f"/api/v1/orders/loyalty/cards/{card_code}/stamp/", {"action": "BAD_ACT"}, format="json"
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Redeem before enough stamps -> 400
    early_redeem = owner_client.post(
        f"/api/v1/orders/loyalty/cards/{card_code}/stamp/", {"action": "REDEEM_1"}, format="json"
    )
    assert early_redeem.status_code == status.HTTP_400_BAD_REQUEST

    # Stamp twice -> reach reward 1 (2 stamps)
    for _ in range(2):
        r = owner_client.post(
            f"/api/v1/orders/loyalty/cards/{card_code}/stamp/",
            {"action": "STAMP", "note": "Counter visit"},
            format="json",
        )
        assert r.status_code == status.HTTP_200_OK

    redeem_1 = owner_client.post(
        f"/api/v1/orders/loyalty/cards/{card_code}/stamp/", {"action": "REDEEM_1"}, format="json"
    )
    assert redeem_1.status_code == status.HTTP_200_OK
    assert redeem_1.json()["reward_1_claimed"] is True

    # Repeat REDEEM_1 -> idempotent 200
    assert (
        owner_client.post(
            f"/api/v1/orders/loyalty/cards/{card_code}/stamp/",
            {"action": "REDEEM_1"},
            format="json",
        ).status_code
        == status.HTTP_200_OK
    )

    # REDEEM_2 before 4 stamps -> 400
    assert (
        owner_client.post(
            f"/api/v1/orders/loyalty/cards/{card_code}/stamp/",
            {"action": "REDEEM_2"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Stamp 2 more times -> reach reward 2 (4 stamps), redeem resets cycle
    for _ in range(2):
        owner_client.post(
            f"/api/v1/orders/loyalty/cards/{card_code}/stamp/", {"action": "STAMP"}, format="json"
        )
    redeem_2 = owner_client.post(
        f"/api/v1/orders/loyalty/cards/{card_code}/stamp/", {"action": "REDEEM_2"}, format="json"
    )
    assert redeem_2.status_code == status.HTTP_200_OK
    assert redeem_2.json()["stamps_count"] == 0
    assert redeem_2.json()["reward_1_claimed"] is False

    # Public order stamp claim
    order = Order.unscoped.create(
        tenant=tenant,
        branch=branch,
        order_number="ORD-LOY-001",
        tracking_token="tok-loy-001",
        order_workflow=OrderWorkflow.COUNTER_TOKEN,
        status=OrderStatus.COMPLETED,
    )
    assert (
        anon_client.post(
            "/api/v1/orders/public/loyalty/order/missing-tok/claim/",
            {"phone": "9876543210"},
            format="json",
        ).status_code
        == status.HTTP_404_NOT_FOUND
    )
    bad_claim = anon_client.post(
        f"/api/v1/orders/public/loyalty/order/{order.tracking_token}/claim/",
        {"phone": "12"},
        format="json",
    )
    assert bad_claim.status_code == status.HTTP_400_BAD_REQUEST

    claim_1 = anon_client.post(
        f"/api/v1/orders/public/loyalty/order/{order.tracking_token}/claim/",
        {"phone": "9876543210", "name": "Priya"},
        format="json",
    )
    assert claim_1.status_code == status.HTTP_200_OK
    assert claim_1.json()["already_claimed"] is False
    assert claim_1.json()["card"]["stamps_count"] == 1

    # Replay claim -> idempotent
    claim_2 = anon_client.post(
        f"/api/v1/orders/public/loyalty/order/{order.tracking_token}/claim/",
        {"phone": "9876543210"},
        format="json",
    )
    assert claim_2.status_code == status.HTTP_200_OK
    assert claim_2.json()["already_claimed"] is True
    assert claim_2.json()["card"]["stamps_count"] == 1


@pytest.mark.django_db
def test_daily_expenses_crud_sales_aggregation_and_permissions(
    loyalty_env: dict[str, Any],
) -> None:
    tenant = loyalty_env["tenant"]
    branch = loyalty_env["branch"]
    owner_client = loyalty_env["owner_client"]
    waiter_client = loyalty_env["waiter_client"]

    today = timezone.localdate()
    BillInvoice.objects.create(
        tenant=tenant,
        branch=branch,
        invoice_number="INV-EXP-1",
        total_paise=125000,
        is_settled=True,
        settled_at=timezone.now(),
    )

    # Waiter cannot access expenses
    assert waiter_client.get("/api/v1/orders/expenses/").status_code == status.HTTP_403_FORBIDDEN

    # Empty title or non-positive amount -> 400
    assert (
        owner_client.post(
            "/api/v1/orders/expenses/",
            {"title": "", "amount_paise": 5000},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            "/api/v1/orders/expenses/",
            {"title": "Milk", "amount_paise": 0},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Create valid Cash + UPI expenses
    c1 = owner_client.post(
        "/api/v1/orders/expenses/",
        {
            "title": "Aavin Milk 10L",
            "amount_paise": 25000,
            "category": DailyExpenseCategory.MILK_DAIRY,
            "payment_method": PaymentMethod.CASH,
            "expense_date": today.isoformat(),
            "note": "Morning vendor",
        },
        format="json",
    )
    assert c1.status_code == status.HTTP_201_CREATED
    exp_id = c1.json()["id"]

    c2 = owner_client.post(
        "/api/v1/orders/expenses/",
        {
            "title": "Onions & Tomatoes",
            "amount_paise": 15000,
            "category": DailyExpenseCategory.VEGETABLES,
            "payment_method": PaymentMethod.UPI,
            "expense_date": today.isoformat(),
        },
        format="json",
    )
    assert c2.status_code == status.HTTP_201_CREATED

    # Summary GET returns exact sales & expenses net profit (no 500 FieldError)
    list_res = owner_client.get(f"/api/v1/orders/expenses/?date={today.isoformat()}")
    assert list_res.status_code == status.HTTP_200_OK
    summary = list_res.json()["summary"]
    assert summary["sales_paise"] == 125000
    assert summary["total_paise"] == 40000
    assert summary["cash_paise"] == 25000
    assert summary["upi_paise"] == 15000
    assert summary["net_profit_paise"] == 85000

    # Delete valid and missing expense
    assert (
        owner_client.delete(
            "/api/v1/orders/expenses/00000000-0000-0000-0000-000000000000/"
        ).status_code
        == status.HTTP_404_NOT_FOUND
    )
    assert (
        owner_client.delete(f"/api/v1/orders/expenses/{exp_id}/").status_code
        == status.HTTP_204_NO_CONTENT
    )
    assert DailyExpense.objects.filter(id=exp_id).count() == 0
