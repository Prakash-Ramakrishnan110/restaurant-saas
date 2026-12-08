from __future__ import annotations

from typing import Any

import pytest
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Membership, User
from apps.core.context import set_current_tenant
from apps.rbac.constants import Role
from apps.subscriptions.constants import SubscriptionStatus
from apps.subscriptions.models import Plan, PlanChangeRequest, Subscription
from apps.tenants.models import Branch, BusinessSettings, Tenant


@pytest.fixture
def sub_env():
    set_current_tenant(None)
    starter = Plan.objects.create(
        name="Starter Plan",
        slug="starter-sub-test",
        price_paise=99900,
        entitlements={"max_branches": 1, "max_tables": 10},
    )
    growth = Plan.objects.create(
        name="Growth Plan",
        slug="growth-sub-test",
        price_paise=199900,
        entitlements={"max_branches": 3, "max_tables": 40, "loyalty_stamps": True},
    )
    tenant = Tenant.objects.create(
        name="Saravana Cafe",
        slug="saravana-sub-test",
        status=Tenant.Status.ACTIVE,
        business_type=Tenant.BusinessType.RESTAURANT,
    )
    BusinessSettings.objects.create(tenant=tenant, invoice_prefix="SC-")
    Subscription.objects.create(tenant=tenant, plan=starter, status=SubscriptionStatus.ACTIVE)
    Branch.unscoped.create(tenant=tenant, name="SC Main", is_active=True)

    owner = User.objects.create_user(
        email="owner@saravanasub.test", password="Password123!", full_name="Owner SC"
    )
    owner.must_change_password = False
    owner.save(update_fields=["must_change_password"])
    Membership.objects.create(tenant=tenant, user=owner, role=Role.OWNER, is_active=True)

    outsider = User.objects.create_user(
        email="outsider@saravanasub.test", password="Password123!", full_name="Outsider"
    )
    outsider.must_change_password = False
    outsider.save(update_fields=["must_change_password"])

    admin = User.objects.create_user(
        email="admin@saravanasub.test",
        password="Password123!",
        full_name="Platform Admin",
        is_platform_admin=True,
        is_superuser=True,
    )
    admin.must_change_password = False
    admin.save(update_fields=["must_change_password"])

    def make_client(u: User, with_tenant: bool = True) -> APIClient:
        c = APIClient()
        token = str(RefreshToken.for_user(u).access_token)
        if with_tenant:
            c.credentials(HTTP_AUTHORIZATION=f"Bearer {token}", HTTP_X_TENANT_ID=str(tenant.id))
        else:
            c.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return c

    yield {
        "starter": starter,
        "growth": growth,
        "tenant": tenant,
        "owner_client": make_client(owner, True),
        "outsider_client": make_client(outsider, True),
        "admin_client": make_client(admin, False),
    }
    set_current_tenant(None)


@pytest.mark.django_db
def test_plan_crud_and_permissions(sub_env: dict[str, Any]) -> None:
    admin_client = sub_env["admin_client"]
    owner_client = sub_env["owner_client"]
    starter = sub_env["starter"]

    # Non-admin cannot create/patch/delete plans
    assert (
        owner_client.post(
            "/api/v1/plans/", {"name": "Hack", "slug": "hack", "price_paise": 100}, format="json"
        ).status_code
        == status.HTTP_403_FORBIDDEN
    )

    # Admin validation + duplicate slug
    assert (
        admin_client.post("/api/v1/plans/", {"name": ""}, format="json").status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        admin_client.post(
            "/api/v1/plans/",
            {"name": "Dup", "slug": starter.slug, "price_paise": 100},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Create unused plan -> patch -> delete
    c_res = admin_client.post(
        "/api/v1/plans/",
        {
            "name": "Enterprise",
            "slug": "ent-sub-test",
            "price_paise": 499900,
            "quarterly_discount_percent": 15,
            "yearly_discount_percent": 25,
            "entitlements": {"max_branches": 20},
        },
        format="json",
    )
    assert c_res.status_code == status.HTTP_201_CREATED
    plan_id = c_res.json()["id"]

    p_res = admin_client.patch(
        f"/api/v1/plans/{plan_id}/",
        {"name": "Enterprise Plus", "is_active": True},
        format="json",
    )
    assert p_res.status_code == status.HTTP_200_OK
    assert p_res.json()["name"] == "Enterprise Plus"

    # Deleting a plan in use fails with 400 PLAN_IN_USE
    in_use = admin_client.delete(f"/api/v1/plans/{starter.id}/")
    assert in_use.status_code == status.HTTP_400_BAD_REQUEST
    assert in_use.json()["error"]["code"] == "PLAN_IN_USE"

    # Deleting unused plan succeeds
    assert (
        admin_client.delete(f"/api/v1/plans/{plan_id}/").status_code == status.HTTP_204_NO_CONTENT
    )
    assert admin_client.delete(f"/api/v1/plans/{plan_id}/").status_code == status.HTTP_404_NOT_FOUND


@pytest.mark.django_db
def test_plan_change_request_approve_reject_and_admin_update(sub_env: dict[str, Any]) -> None:
    admin_client = sub_env["admin_client"]
    owner_client = sub_env["owner_client"]
    outsider_client = sub_env["outsider_client"]
    growth = sub_env["growth"]
    tenant = sub_env["tenant"]

    # Outsider cannot request plan change
    assert outsider_client.post(
        "/api/v1/request-change/", {"plan_id": str(growth.id)}, format="json"
    ).status_code in (status.HTTP_400_BAD_REQUEST, status.HTTP_403_FORBIDDEN)

    # Validation checks
    assert (
        owner_client.post("/api/v1/request-change/", {}, format="json").status_code
        == status.HTTP_400_BAD_REQUEST
    )
    assert (
        owner_client.post(
            "/api/v1/request-change/",
            {"plan_id": str(growth.id), "billing_cycle": "INVALID"},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Valid request creation & upsert
    req1 = owner_client.post(
        "/api/v1/request-change/",
        {"plan_id": str(growth.id), "billing_cycle": "QUARTERLY", "note": "Need 3 branches"},
        format="json",
    )
    assert req1.status_code == status.HTTP_201_CREATED
    req_id = req1.json()["id"]

    # Non-admin cannot view or approve requests
    assert owner_client.get("/api/v1/admin/requests/").status_code == status.HTTP_403_FORBIDDEN
    assert (
        owner_client.post(
            f"/api/v1/admin/requests/{req_id}/approve/", {}, format="json"
        ).status_code
        == status.HTTP_403_FORBIDDEN
    )

    # Admin lists & approves
    list_res = admin_client.get("/api/v1/admin/requests/")
    assert list_res.status_code == status.HTTP_200_OK
    assert any(r["id"] == req_id for r in list_res.json())

    app_res = admin_client.post(f"/api/v1/admin/requests/{req_id}/approve/", {}, format="json")
    assert app_res.status_code == status.HTTP_200_OK
    assert app_res.json()["status"] == "APPROVED"

    # Re-approving -> 400 ALREADY_PROCESSED
    assert (
        admin_client.post(
            f"/api/v1/admin/requests/{req_id}/approve/", {}, format="json"
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )

    # Second request -> reject
    req2 = owner_client.post(
        "/api/v1/request-change/",
        {"plan_id": str(growth.id), "billing_cycle": "YEARLY", "note": "Renewal"},
        format="json",
    )
    req2_id = req2.json()["id"]
    rej_res = admin_client.post(
        f"/api/v1/admin/requests/{req2_id}/reject/",
        {"note": "Duplicate"},
        format="json",
    )
    assert rej_res.status_code == status.HTTP_200_OK
    assert PlanChangeRequest.objects.get(id=req2_id).status == "REJECTED"

    # Admin direct tenant subscription update
    upd_res = admin_client.post(
        f"/api/v1/admin/tenants/{tenant.id}/subscription/",
        {
            "plan_id": str(growth.id),
            "billing_cycle": "YEARLY",
            "status": "ACTIVE",
            "extend_days": 30,
            "reason": "Annual renewal",
        },
        format="json",
    )
    assert upd_res.status_code == status.HTTP_200_OK
    assert upd_res.json()["plan_id"] == str(growth.id)

    # Invalid extend_days -> 400
    assert (
        admin_client.post(
            f"/api/v1/admin/tenants/{tenant.id}/subscription/",
            {"status": "ACTIVE", "extend_days": 0},
            format="json",
        ).status_code
        == status.HTTP_400_BAD_REQUEST
    )
