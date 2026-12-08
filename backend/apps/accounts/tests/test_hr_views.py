from __future__ import annotations

from typing import Any

import pytest
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.hr_views import _compute_earned_pay
from apps.accounts.models import Membership, StaffAdvance, User
from apps.core.context import set_current_tenant
from apps.orders.models import DailyExpense
from apps.rbac.constants import Role
from apps.subscriptions.constants import SubscriptionStatus
from apps.subscriptions.models import Plan, Subscription
from apps.tenants.models import Branch, BusinessSettings, Tenant


@pytest.fixture
def hr_env():
    set_current_tenant(None)
    plan = Plan.objects.create(
        name="HR Pro",
        slug="hr-pro-test",
        price_paise=299900,
        entitlements={"max_branches": 5, "max_tables": 50},
    )
    tenant = Tenant.objects.create(
        name="Buhari Kitchen",
        slug="buhari-hr-test",
        status=Tenant.Status.ACTIVE,
        business_type=Tenant.BusinessType.RESTAURANT,
    )
    BusinessSettings.objects.create(tenant=tenant, invoice_prefix="BH-")
    Subscription.objects.create(tenant=tenant, plan=plan, status=SubscriptionStatus.ACTIVE)
    branch = Branch.unscoped.create(tenant=tenant, name="BH Main", is_active=True)

    owner = User.objects.create_user(
        email="owner@buharihr.test", password="Password123!", full_name="Owner Buhari"
    )
    owner.must_change_password = False
    owner.save(update_fields=["must_change_password"])
    owner_m = Membership.objects.create(tenant=tenant, user=owner, role=Role.OWNER, is_active=True)

    chef = User.objects.create_user(
        email="chef@buharihr.test", password="Password123!", full_name="Chef Mani"
    )
    chef.must_change_password = False
    chef.save(update_fields=["must_change_password"])
    chef_m = Membership.objects.create(
        tenant=tenant,
        user=chef,
        role=Role.KITCHEN,
        is_active=True,
        monthly_salary_paise=1500000,
        wage_type="MONTHLY",
    )
    chef_m.branches.add(branch)

    def make_client(u: User) -> APIClient:
        c = APIClient()
        token = str(RefreshToken.for_user(u).access_token)
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {token}", HTTP_X_TENANT_ID=str(tenant.id))
        return c

    set_current_tenant(tenant)
    yield {
        "tenant": tenant,
        "branch": branch,
        "owner_m": owner_m,
        "chef_m": chef_m,
        "owner_client": make_client(owner),
        "chef_client": make_client(chef),
    }
    set_current_tenant(None)


@pytest.mark.django_db
def test_compute_earned_pay_wage_modes(hr_env: dict[str, Any]) -> None:
    chef_m: Membership = hr_env["chef_m"]

    # MONTHLY prorates absent days
    chef_m.wage_type = "MONTHLY"
    chef_m.monthly_salary_paise = 3000000
    assert (
        _compute_earned_pay(chef_m, present=20, half_days=2, absent_days=2, days_in_month=30)
        == 2700000
    )

    # WEEKLY & DAILY pay per day worked
    chef_m.wage_type = "WEEKLY"
    chef_m.monthly_salary_paise = 70000
    assert (
        _compute_earned_pay(chef_m, present=6, half_days=2, absent_days=0, days_in_month=30)
        == 70000
    )

    chef_m.wage_type = "DAILY"
    chef_m.monthly_salary_paise = 50000
    assert (
        _compute_earned_pay(chef_m, present=10, half_days=2, absent_days=1, days_in_month=30)
        == 550000
    )


@pytest.mark.django_db
def test_staff_attendance_and_history(hr_env: dict[str, Any]) -> None:
    owner_client = hr_env["owner_client"]
    chef_client = hr_env["chef_client"]
    chef_m = hr_env["chef_m"]

    today = timezone.localdate()
    month_str = f"{today.year:04d}-{today.month:02d}"

    # Kitchen user lacks STAFF_VIEW -> 403
    assert chef_client.get("/api/v1/staff/attendance/").status_code == status.HTTP_403_FORBIDDEN

    # Invalid date -> 400
    assert (
        owner_client.get("/api/v1/staff/attendance/?date=not-a-date").status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            "/api/v1/staff/attendance/",
            {"date": "bad-date", "entries": []},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Mark attendance
    mark_res = owner_client.post(
        "/api/v1/staff/attendance/",
        {
            "date": today.isoformat(),
            "entries": [
                {"membership_id": str(chef_m.id), "status": "PRESENT", "notes": "On time"},
                {"membership_id": str(chef_m.id), "status": "INVALID"},
            ],
        },
        format="json",
    )
    assert mark_res.status_code == status.HTTP_200_OK
    assert mark_res.json()["updated"] == 1

    # Read day register and monthly history
    day_res = owner_client.get(f"/api/v1/staff/attendance/?date={today.isoformat()}")
    assert day_res.status_code == status.HTTP_200_OK
    assert any(r["membership_id"] == str(chef_m.id) for r in day_res.json()["staff"])

    assert (
        owner_client.get("/api/v1/staff/attendance/history/?month=2026-99").status_code
        == status.HTTP_400_BAD_REQUEST
    )
    hist_res = owner_client.get(f"/api/v1/staff/attendance/history/?month={month_str}")
    assert hist_res.status_code == status.HTTP_200_OK
    chef_row = next(r for r in hist_res.json()["staff"] if r["membership_id"] == str(chef_m.id))
    assert chef_row["present"] == 1


@pytest.mark.django_db
def test_staff_advances_and_payroll_sync(hr_env: dict[str, Any]) -> None:
    owner_client = hr_env["owner_client"]
    chef_m = hr_env["chef_m"]

    today = timezone.localdate()
    month_str = f"{today.year:04d}-{today.month:02d}"

    # Advance validation errors
    assert (
        owner_client.post(
            "/api/v1/staff/advances/",
            {"membership_id": "00000000-0000-0000-0000-000000000000", "amount_paise": 5000},
            format="json",
        ).status_code
        == status.HTTP_404_NOT_FOUND
    )
    assert (
        owner_client.post(
            "/api/v1/staff/advances/",
            {"membership_id": str(chef_m.id), "amount_paise": 0},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            "/api/v1/staff/advances/",
            {"membership_id": str(chef_m.id), "amount_paise": 5000, "date": "bad"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Create advance -> auto-creates DailyExpense
    adv_res = owner_client.post(
        "/api/v1/staff/advances/",
        {
            "membership_id": str(chef_m.id),
            "amount_paise": 100000,
            "date": today.isoformat(),
            "note": "Festival advance",
        },
        format="json",
    )
    assert adv_res.status_code == status.HTTP_201_CREATED
    adv_id = adv_res.json()["id"]
    adv_obj = StaffAdvance.objects.get(id=adv_id)
    assert adv_obj.expense_id is not None

    # Payroll GET & error checks
    assert (
        owner_client.get("/api/v1/staff/payroll/?month=2026-ab").status_code
        == status.HTTP_400_BAD_REQUEST
    )
    pay_get = owner_client.get(f"/api/v1/staff/payroll/?month={month_str}")
    assert pay_get.status_code == status.HTTP_200_OK

    # Payroll POST: mark paid -> syncs DailyExpense, then unmark paid -> removes DailyExpense
    assert (
        owner_client.post(
            "/api/v1/staff/payroll/",
            {"membership_id": "00000000-0000-0000-0000-000000000000", "month": month_str},
            format="json",
        ).status_code
        == status.HTTP_404_NOT_FOUND
    )
    assert (
        owner_client.post(
            "/api/v1/staff/payroll/",
            {"membership_id": str(chef_m.id), "month": "2026-ab"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    pay_post = owner_client.post(
        "/api/v1/staff/payroll/",
        {
            "membership_id": str(chef_m.id),
            "month": month_str,
            "monthly_salary_paise": 1600000,
            "wage_type": "MONTHLY",
            "overtime_paise": 50000,
            "bonus_paise": 25000,
            "payment_method": "UPI",
            "mark_paid": True,
            "notes": "Settled monthly",
        },
        format="json",
    )
    assert pay_post.status_code == status.HTTP_200_OK
    assert pay_post.json()["is_paid"] is True
    assert DailyExpense.objects.filter(title__startswith=f"Salary ({month_str})").exists()

    # Unmark paid deletes auto-synced expense
    unpay = owner_client.post(
        "/api/v1/staff/payroll/",
        {"membership_id": str(chef_m.id), "month": month_str, "mark_paid": False},
        format="json",
    )
    assert unpay.status_code == status.HTTP_200_OK
    assert not DailyExpense.objects.filter(title__startswith=f"Salary ({month_str})").exists()

    # Delete advance -> cleans up expense
    assert (
        owner_client.delete(f"/api/v1/staff/advances/{adv_id}/").status_code
        == status.HTTP_204_NO_CONTENT
    )
    assert (
        owner_client.delete(f"/api/v1/staff/advances/{adv_id}/").status_code
        == status.HTTP_404_NOT_FOUND
    )
