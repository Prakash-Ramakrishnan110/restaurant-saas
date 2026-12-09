import pytest
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.core.context import set_current_tenant
from apps.tenants.models import Branch
from apps.tenants.services import create_tenant_with_defaults
from apps.venues.constants import AreaType, QRTargetType
from apps.venues.models import DiningTable, QRCode, Section, ServiceArea
from apps.venues.services import apply_preset


@pytest.mark.django_db
def test_menu_categories_items_and_qr_are_isolated_per_branch() -> None:
    tenant, owner, _ = create_tenant_with_defaults(
        name="Multi Menu Brand",
        slug="multi-menu-brand",
        owner_email="owner@multimenu.com",
        owner_full_name="Menu Owner",
    )
    assert isinstance(owner, User)
    owner.must_change_password = False
    owner.save(update_fields=["must_change_password"])
    set_current_tenant(tenant)

    b1 = Branch.unscoped.create(
        tenant=tenant, name="Indiranagar Dining", venue_profile=Branch.VenueProfile.CASUAL_DINING
    )
    apply_preset(b1, Branch.VenueProfile.CASUAL_DINING)
    b2 = Branch.unscoped.create(
        tenant=tenant, name="Dharmapuri Tea", venue_profile=Branch.VenueProfile.QUICK_SERVICE
    )
    apply_preset(b2, Branch.VenueProfile.QUICK_SERVICE)

    client = APIClient()
    token = str(RefreshToken.for_user(owner).access_token)
    client.credentials(
        HTTP_AUTHORIZATION=f"Bearer {token}",
        HTTP_X_TENANT_ID=str(tenant.id),
    )

    # Same category name allowed across different branches
    r_cat1 = client.post(
        "/api/v1/menu/categories/",
        {"name": "Beverages", "branch_id": str(b1.id), "sort_order": 1},
        format="json",
    )
    assert r_cat1.status_code == status.HTTP_201_CREATED
    cat1_id = r_cat1.data["id"]

    r_cat2 = client.post(
        "/api/v1/menu/categories/",
        {"name": "Beverages", "branch_id": str(b2.id), "sort_order": 1},
        format="json",
    )
    assert r_cat2.status_code == status.HTTP_201_CREATED
    cat2_id = r_cat2.data["id"]

    # Create distinct items per branch
    r_item1 = client.post(
        "/api/v1/menu/items/",
        {
            "category": cat1_id,
            "name": "Mutton Biryani",
            "base_price_paise": 35000,
            "branch_id": str(b1.id),
        },
        format="json",
    )
    assert r_item1.status_code == status.HTTP_201_CREATED

    r_item2 = client.post(
        "/api/v1/menu/items/",
        {
            "category": cat2_id,
            "name": "Masala Chai",
            "base_price_paise": 2000,
            "branch_id": str(b2.id),
        },
        format="json",
    )
    assert r_item2.status_code == status.HTTP_201_CREATED

    # Branch 1 only sees Mutton Biryani
    res_b1 = client.get(f"/api/v1/menu/items/?branch_id={b1.id}")
    assert res_b1.status_code == status.HTTP_200_OK
    b1_names = [it["name"] for it in (res_b1.data.get("results") or res_b1.data)]
    assert "Mutton Biryani" in b1_names
    assert "Masala Chai" not in b1_names

    # Branch 2 only sees Masala Chai
    res_b2 = client.get(f"/api/v1/menu/items/?branch_id={b2.id}")
    assert res_b2.status_code == status.HTTP_200_OK
    b2_names = [it["name"] for it in (res_b2.data.get("results") or res_b2.data)]
    assert "Masala Chai" in b2_names
    assert "Mutton Biryani" not in b2_names

    # Public QR menu for Branch 2 only shows Masala Chai
    area2 = ServiceArea.unscoped.create(
        tenant=tenant, branch=b2, name="Counter", area_type=AreaType.COUNTER
    )
    qr2 = QRCode.unscoped.create(
        tenant=tenant,
        branch=b2,
        target_type=QRTargetType.COUNTER,
        service_area=area2,
        public_token="tok-dharmapuri-tea",
        is_active=True,
    )
    guest = APIClient()
    res_qr2 = guest.get(f"/api/v1/public/qr/{qr2.public_token}/menu/")
    assert res_qr2.status_code == status.HTTP_200_OK
    qr2_items = [it["name"] for cat in res_qr2.data["categories"] for it in cat["items"]]
    assert qr2_items == ["Masala Chai"]

    # Public QR menu for Branch 1 only shows Mutton Biryani
    area1 = ServiceArea.unscoped.create(
        tenant=tenant, branch=b1, name="Dining", area_type=AreaType.DINING
    )
    sec1 = Section.unscoped.create(tenant=tenant, branch=b1, service_area=area1, name="Main")
    tbl1 = DiningTable.unscoped.create(
        tenant=tenant, branch=b1, section=sec1, label="T1", capacity=4
    )
    qr1 = QRCode.unscoped.create(
        tenant=tenant,
        branch=b1,
        target_type=QRTargetType.TABLE,
        table=tbl1,
        public_token="tok-indiranagar-dine",
        is_active=True,
    )
    res_qr1 = guest.get(f"/api/v1/public/qr/{qr1.public_token}/menu/")
    assert res_qr1.status_code == status.HTTP_200_OK
    qr1_items = [it["name"] for cat in res_qr1.data["categories"] for it in cat["items"]]
    assert qr1_items == ["Mutton Biryani"]
