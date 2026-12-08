import datetime as dt
from datetime import time, timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone

from apps.accounts.hr_views import _compute_earned_pay
from apps.accounts.models import Membership, StaffAttendance, StaffPayrollRecord
from apps.menu.models import MenuCategory, MenuItem
from apps.orders.models import DailyExpense, OrderSource, OrderWorkflow, PaymentMethod
from apps.orders.services import (
    calculate_bill,
    create_order,
    get_current_meal_time,
    is_happy_hour_active,
)
from apps.tenants.models import Branch, BusinessSettings, Tenant
from apps.venues.constants import QRTargetType, TableStatus, TableType
from apps.venues.models import (
    DiningTable,
    QRCode,
    Section,
    ServiceArea,
    TableSession,
)
from apps.venues.tests.conftest import make_client


@pytest.mark.django_db
def test_payroll_weekly_overtime_and_payment_mode(venue_test_setup):
    tenant = venue_test_setup["tenant_a"]
    owner = venue_test_setup["owner_a"]
    waiter = venue_test_setup["waiter_a1"]
    membership = Membership.objects.get(user=waiter, tenant=tenant)
    owner_membership = Membership.objects.get(user=owner, tenant=tenant)
    client = make_client(owner, tenant)

    # 1. Verify WEEKLY earned pay calculation helper
    membership.wage_type = "WEEKLY"
    membership.monthly_salary_paise = 700000  # ₹7,000 / week => ₹1,000 / day
    membership.save(update_fields=["wage_type", "monthly_salary_paise"])

    assert (
        _compute_earned_pay(membership, present=0, half_days=0, absent_days=0, days_in_month=30)
        == 700000
    )
    assert (
        _compute_earned_pay(membership, present=7, half_days=0, absent_days=0, days_in_month=30)
        == 700000
    )
    assert (
        _compute_earned_pay(membership, present=3, half_days=1, absent_days=0, days_in_month=30)
        == 350000
    )

    # 2. Mark 4 days present in 2026-12 so base_pay = 4 * 100000 = 400000
    for day in range(1, 5):
        StaffAttendance.objects.create(
            tenant=tenant,
            membership=membership,
            date=dt.datetime(2026, 12, day).date(),
            status=StaffAttendance.AttendanceStatus.PRESENT,
            marked_by=owner_membership,
        )

    # 3. POST /api/v1/staff/payroll/ with WEEKLY, overtime_paise=50000 (₹500), bonus=10000 (₹100), UPI, mark_paid=True
    res = client.post(
        "/api/v1/staff/payroll/",
        {
            "membership_id": str(membership.id),
            "month": "2026-12",
            "wage_type": "WEEKLY",
            "monthly_salary_paise": 700000,
            "overtime_paise": 50000,
            "bonus_paise": 10000,
            "payment_method": "UPI",
            "mark_paid": True,
        },
        format="json",
    )
    assert res.status_code == 200, res.data
    assert res.data["net_pay_paise"] == 460000
    assert res.data["is_paid"] is True

    rec = StaffPayrollRecord.objects.get(membership=membership, month="2026-12")
    assert rec.overtime_paise == 50000
    assert rec.payment_method == "UPI"
    assert rec.salary_expense_id is not None

    exp = DailyExpense.unscoped.get(id=rec.salary_expense_id)
    assert exp.amount_paise == 460000
    assert exp.payment_method == PaymentMethod.UPI

    # 4. GET /api/v1/staff/payroll/?month=2026-12 returns overtime_paise, wage_type, payment_method
    get_res = client.get("/api/v1/staff/payroll/?month=2026-12")
    assert get_res.status_code == 200
    staff_row = next(s for s in get_res.data["payroll"] if s["membership_id"] == str(membership.id))
    assert staff_row["wage_type"] == "WEEKLY"
    assert staff_row["overtime_paise"] == 50000
    assert staff_row["payment_method"] == "UPI"
    assert staff_row["net_pay_paise"] == 460000

    # 5. Test BANK payment mode mapping to DailyExpense
    res_bank = client.post(
        "/api/v1/staff/payroll/",
        {
            "membership_id": str(membership.id),
            "month": "2026-12",
            "payment_method": "BANK",
            "mark_paid": True,
        },
        format="json",
    )
    assert res_bank.status_code == 200
    exp.refresh_from_db()
    assert exp.payment_method == PaymentMethod.CARD


@pytest.mark.django_db
def test_table_reservations_crud_seat_and_cancel(venue_test_setup):
    tenant = venue_test_setup["tenant_a"]
    owner = venue_test_setup["owner_a"]
    branch = venue_test_setup["branch_a1"]
    table = venue_test_setup["table_a1_1"]
    client = make_client(owner, tenant)

    reserved_for = (timezone.now() + timedelta(hours=2)).isoformat()
    create_res = client.post(
        "/api/v1/reservations/",
        {
            "branch": str(branch.id),
            "table": str(table.id),
            "guest_name": "Arun Kumar",
            "guest_phone": "9876543210",
            "party_size": 4,
            "reserved_for": reserved_for,
            "notes": "Window table",
        },
        format="json",
    )
    assert create_res.status_code == 201, create_res.data
    res_id = create_res.data["id"]
    assert create_res.data["status"] == "CONFIRMED"

    # List reservations
    list_res = client.get("/api/v1/reservations/")
    assert list_res.status_code == 200
    rows = list_res.data["results"] if isinstance(list_res.data, dict) else list_res.data
    assert any(r["id"] == res_id for r in rows)

    # Seat reservation -> status SEATED and table OCCUPIED
    seat_res = client.post(f"/api/v1/reservations/{res_id}/seat/")
    assert seat_res.status_code == 200, seat_res.data
    assert seat_res.data["status"] == "SEATED"
    table.refresh_from_db()
    assert table.status == TableStatus.OCCUPIED

    # Create another reservation and cancel it
    create_res_2 = client.post(
        "/api/v1/reservations/",
        {
            "branch": str(branch.id),
            "guest_name": "Priya",
            "guest_phone": "9123456789",
            "party_size": 2,
            "reserved_for": reserved_for,
        },
        format="json",
    )
    assert create_res_2.status_code == 201
    res2_id = create_res_2.data["id"]
    cancel_res = client.post(f"/api/v1/reservations/{res2_id}/cancel/")
    assert cancel_res.status_code == 200
    assert cancel_res.data["status"] == "CANCELLED"


@pytest.mark.django_db
def test_happy_hour_active_and_bill_discount():
    tenant = Tenant.objects.create(name="HH Cafe", slug="hh-cafe", business_type="CAFE")
    biz = BusinessSettings.unscoped.create(
        tenant=tenant,
        happy_hour_enabled=True,
        happy_hour_label="Festive 20% Off",
        happy_hour_discount_percent=20,
        happy_hour_start_time=time(15, 0),
        happy_hour_end_time=time(18, 0),
        happy_hour_days=["SAT"],
    )

    # Saturday 16:00 local -> active
    sat_4pm = timezone.make_aware(dt.datetime(2026, 12, 5, 16, 0, 0))
    with patch("apps.orders.services.timezone.localtime", return_value=sat_4pm):
        assert is_happy_hour_active(biz) is True

    # Saturday 19:00 local -> inactive (outside time window)
    sat_7pm = timezone.make_aware(dt.datetime(2026, 12, 5, 19, 0, 0))
    with patch("apps.orders.services.timezone.localtime", return_value=sat_7pm):
        assert is_happy_hour_active(biz) is False

    # Sunday 16:00 local -> inactive (outside days)
    sun_4pm = timezone.make_aware(dt.datetime(2026, 12, 6, 16, 0, 0))
    with patch("apps.orders.services.timezone.localtime", return_value=sun_4pm):
        assert is_happy_hour_active(biz) is False

    # Test calculate_bill applies 20% discount automatically during active Happy Hour
    branch = Branch.unscoped.create(tenant=tenant, name="Main")
    area = ServiceArea.unscoped.create(tenant=tenant, branch=branch, name="Main")
    sec = Section.unscoped.create(tenant=tenant, branch=branch, service_area=area, name="Indoor")
    table = DiningTable.unscoped.create(
        tenant=tenant,
        branch=branch,
        section=sec,
        label="T1",
        table_type=TableType.TABLE,
        capacity=4,
    )
    cat = MenuCategory.objects.create(tenant=tenant, name="Coffee")
    latte = MenuItem.objects.create(
        tenant=tenant, category=cat, name="Latte", base_price_paise=10000
    )
    session = TableSession.unscoped.create(
        tenant=tenant, branch=branch, table=table, session_code="HH-01"
    )
    create_order(
        branch=branch,
        table_session=session,
        source=OrderSource.STAFF,
        order_workflow=OrderWorkflow.TABLE_SERVICE,
        items_data=[{"menu_item_id": str(latte.id), "quantity": 1}],
    )

    with patch("apps.orders.services.timezone.localtime", return_value=sat_4pm):
        bill = calculate_bill(session)
        assert bill["subtotal_paise"] == 10000
        assert bill["happy_hour_active"] is True
        assert bill["happy_hour_label"] == "Festive 20% Off"
        assert bill["happy_hour_discount_percent"] == 20
        assert bill["happy_hour_discount_paise"] == 2000
        assert bill["total_paise"] < 10000


@pytest.mark.django_db
def test_meal_time_sorting_and_festival_offer_menu_card(venue_test_setup):
    from rest_framework.test import APIClient

    tenant = venue_test_setup["tenant_a"]
    branch = venue_test_setup["branch_a1"]
    table = venue_test_setup["table_a1_1"]
    qr = QRCode.unscoped.create(
        tenant=tenant,
        branch=branch,
        target_type=QRTargetType.TABLE,
        table=table,
        public_token="tok-meal-fest-01",
        is_active=True,
    )

    cat_dinner = MenuCategory.objects.create(
        tenant=tenant, name="Dinner Specials", meal_time=MenuCategory.MealTime.DINNER, sort_order=1
    )
    cat_all = MenuCategory.objects.create(
        tenant=tenant, name="Beverages", meal_time=MenuCategory.MealTime.ALL_DAY, sort_order=2
    )
    cat_breakfast = MenuCategory.objects.create(
        tenant=tenant,
        name="Breakfast Tiffin",
        meal_time=MenuCategory.MealTime.BREAKFAST,
        sort_order=3,
    )
    cat_combo = MenuCategory.objects.create(
        tenant=tenant, name="Combo Offers", meal_time=MenuCategory.MealTime.ALL_DAY, sort_order=4
    )

    MenuItem.objects.create(
        tenant=tenant,
        category=cat_dinner,
        name="Butter Naan",
        base_price_paise=6000,
        is_active=True,
    )
    MenuItem.objects.create(
        tenant=tenant,
        category=cat_combo,
        name="Family Feast Combo",
        base_price_paise=35400,
        is_combo=True,
        is_active=True,
    )
    MenuItem.objects.create(
        tenant=tenant,
        category=cat_all,
        name="Filter Coffee",
        base_price_paise=4000,
        is_active=True,
    )
    idli = MenuItem.objects.create(
        tenant=tenant,
        category=cat_breakfast,
        name="Ghee Pongal",
        base_price_paise=12000,
        is_festival_offer=True,
        festival_offer_label="Pongal Special",
        festival_offer_price_paise=9000,
        is_active=True,
    )

    anon = APIClient()

    # 1. At 8:30 AM -> BREAKFAST should float to top, then ALL_DAY, then DINNER
    morning = timezone.make_aware(dt.datetime(2026, 12, 5, 8, 30, 0))
    with patch("apps.orders.services.timezone.localtime", return_value=morning):
        assert get_current_meal_time() == "BREAKFAST"
        res = anon.get(f"/api/v1/public/qr/{qr.public_token}/menu/")
        assert res.status_code == 200, res.data
        assert res.data["current_meal_time"] == "BREAKFAST"
        names = [c["name"] for c in res.data["categories"]]
        assert names == ["Combo Offers", "Breakfast Tiffin", "Beverages", "Dinner Specials"]
        assert res.data["categories"][1]["is_featured_meal_time"] is True
        assert res.data["categories"][2]["is_featured_meal_time"] is False

        # Verify Festival Offer fields on the menu card item
        pongal_item = res.data["categories"][1]["items"][0]
        assert pongal_item["is_festival_offer"] is True
        assert pongal_item["festival_offer_label"] == "Pongal Special"
        assert pongal_item["price_paise"] == 9000
        assert pongal_item["festival_original_price_paise"] == 12000

    # 2. Verify create_order uses festival_offer_price_paise (9000) server-side
    session = TableSession.unscoped.create(
        tenant=tenant, branch=branch, table=table, session_code="FEST-01"
    )
    order = create_order(
        branch=branch,
        table_session=session,
        source=OrderSource.STAFF,
        order_workflow=OrderWorkflow.TABLE_SERVICE,
        items_data=[{"menu_item_id": str(idli.id), "quantity": 1}],
    )
    first_item = order.items.first()
    assert first_item is not None
    assert first_item.unit_price_paise == 9000


@pytest.mark.django_db
def test_whatsapp_bill_receipt_send_and_validation(venue_test_setup, settings):
    import json
    from unittest.mock import MagicMock

    from apps.orders.services import settle_bill

    tenant = venue_test_setup["tenant_a"]
    owner = venue_test_setup["owner_a"]
    branch = venue_test_setup["branch_a1"]
    table = venue_test_setup["table_a1_1"]
    client = make_client(owner, tenant)

    cat = MenuCategory.objects.create(tenant=tenant, name="Snacks")
    vada = MenuItem.objects.create(
        tenant=tenant, category=cat, name="Medu Vada", base_price_paise=5000, is_active=True
    )
    session = TableSession.unscoped.create(
        tenant=tenant, branch=branch, table=table, session_code="WA-01"
    )
    create_order(
        branch=branch,
        table_session=session,
        source=OrderSource.STAFF,
        order_workflow=OrderWorkflow.TABLE_SERVICE,
        items_data=[{"menu_item_id": str(vada.id), "quantity": 2}],
    )
    invoice = settle_bill(
        table_session=session, payment_method=PaymentMethod.UPI, payment_reference="UTR123456"
    )

    # 1. Missing credentials -> 503
    settings.WHATSAPP_ACCESS_TOKEN = ""
    settings.WHATSAPP_PHONE_NUMBER_ID = ""
    res_unconf = client.post(
        f"/api/v1/orders/invoices/{invoice.id}/send-whatsapp/",
        {"phone": "9876543210"},
        format="json",
    )
    assert res_unconf.status_code == 503

    # 2. Configured credentials -> invalid phone -> 400
    settings.WHATSAPP_ACCESS_TOKEN = "test-perm-token"
    settings.WHATSAPP_PHONE_NUMBER_ID = "1472910779245820"
    settings.WHATSAPP_BILL_TEMPLATE_NAME = "servemyfood_bill_receipt"
    res_bad = client.post(
        f"/api/v1/orders/invoices/{invoice.id}/send-whatsapp/",
        {"phone": "123"},
        format="json",
    )
    assert res_bad.status_code == 400

    # 3. Valid phone -> sends Meta Cloud API template payload and returns 200
    mock_resp = MagicMock()
    mock_resp.read.return_value = json.dumps({"messages": [{"id": "wamid.test123"}]}).encode(
        "utf-8"
    )
    mock_resp.__enter__.return_value = mock_resp

    with patch(
        "apps.orders.whatsapp_service.urllib.request.urlopen", return_value=mock_resp
    ) as m_open:
        res_ok = client.post(
            f"/api/v1/orders/invoices/{invoice.id}/send-whatsapp/",
            {"phone": "9876543210"},
            format="json",
        )
        assert res_ok.status_code == 200, res_ok.data
        assert res_ok.data["sent"] is True
        assert res_ok.data["to"] == "919876543210"
        assert res_ok.data["message_id"] == "wamid.test123"
        sent_req = m_open.call_args[0][0]
        sent_payload = json.loads(sent_req.data.decode("utf-8"))
        assert sent_payload["template"]["name"] == "servemyfood_bill_receipt"
        assert sent_payload["to"] == "919876543210"
