import io
from datetime import timedelta
from typing import Any

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageDraw

from apps.accounts.models import Membership
from apps.core.context import set_current_tenant
from apps.menu.constants import FoodType
from apps.menu.models import (
    ItemOptionGroup,
    ItemVariant,
    MenuCategory,
    MenuItem,
    Option,
    OptionGroup,
)
from apps.menu.services import process_and_store_menu_image
from apps.orders.models import Customer
from apps.rbac.constants import Role
from apps.subscriptions.constants import SubscriptionStatus
from apps.subscriptions.models import Plan, Subscription
from apps.tenants.models import Branch, BusinessSettings, Tenant
from apps.venues.constants import (
    AreaType,
    QRTargetType,
    SectionType,
    TableStatus,
    TableType,
)
from apps.venues.models import (
    DiningTable,
    QRCode,
    Section,
    ServiceArea,
    StaffSectionAssignment,
)
from apps.venues.services import apply_preset, generate_qr_code, next_token

User = get_user_model()


def _generate_dish_image(name: str, color_hex: str) -> SimpleUploadedFile:
    img = Image.new("RGB", (800, 600), color="#0F172A")
    draw = ImageDraw.Draw(img)
    # Plate rim
    draw.ellipse([140, 40, 660, 560], fill="#F8FAFC", outline="#CBD5E1", width=6)
    # Inner plate well
    draw.ellipse([190, 90, 610, 510], fill="#E2E8F0")
    # Food center with rich dish color
    draw.ellipse([230, 130, 570, 470], fill=color_hex)
    # Garnish / texture accent
    draw.ellipse([370, 270, 430, 330], fill="#FFFFFF")
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    safe_slug = "".join(c if c.isalnum() else "_" for c in name.lower())
    return SimpleUploadedFile(f"{safe_slug}.jpg", buf.getvalue(), content_type="image/jpeg")


DISH_COLORS = {
    "Masala Chai": "#B45309",
    "Ginger Cardamom Chai": "#D97706",
    "South Indian Filter Coffee": "#78350F",
    "Bun Maska": "#FDE047",
    "Osmania Biscuits": "#F59E0B",
    "Vegetable Samosa (2 pcs)": "#CA8A04",
    "Artisan Cappuccino": "#854D0E",
    "Cold Brew Nitro": "#451A03",
    "Butter Croissant": "#EAB308",
    "Egg & Bacon Brioche": "#F59E0B",
    "Paneer Tikka Angare": "#EA580C",
    "Murgh Malai Kebab": "#FBBF24",
    "Dal Makhani Heritage": "#7C2D12",
    "Butter Chicken Royal": "#C2410C",
    "Dum Pukht Biryani": "#B45309",
    "Ghee Roast Dosa": "#CA8A04",
    "Idli Vada Combo": "#E2E8F0",
    "Continental Breakfast Platter": "#B91C1C",
    "Burger & Fries Combo": "#DC2626",
    "Veg Fried Rice Combo": "#059669",
    "Artisanal Sourdough Loaf": "#D97706",
    "Red Velvet Cake Slice": "#991B1B",
    "Dark Chocolate Macarons (4 pcs)": "#451A03",
    "Cold Brew Mocha": "#78350F",
    "Lucknowi Galouti Kebab": "#7C2D12",
    "Shahi Awadhi Dum Biryani": "#B45309",
    "Zaffrani Gosht Korma": "#C2410C",
    "Shahi Tukda Gold": "#EAB308",
}


class Command(BaseCommand):
    help = (
        "Seeds database with platform admin, 4 tiered subscription plans, and 5 demo venue tenants."
    )

    @transaction.atomic
    def handle(self, *args: Any, **options: Any) -> None:
        self.stdout.write("Starting database seeding...")
        default_password = "Password123!"

        # 1. Platform Admin
        admin_email = "admin@fusionengine.in"
        admin_user, _ = User.objects.get_or_create(
            email=admin_email,
            defaults={
                "full_name": "Platform Administrator",
                "is_platform_admin": True,
                "is_staff": True,
                "is_superuser": True,
                "is_active": True,
            },
        )
        admin_user.set_password("AdminPassword123!")
        admin_user.is_platform_admin = True
        admin_user.is_staff = True
        admin_user.is_superuser = True
        admin_user.save()
        self.stdout.write(
            self.style.SUCCESS(f"Platform admin ready: {admin_email} / AdminPassword123!")
        )

        # 2. Seed 4 Subscription Plans
        plans_data = [
            {
                "slug": "starter",
                "name": "Starter Plan",
                "price_paise": 99900,
                "entitlements": {
                    "max_branches": 1,
                    "max_service_areas": 1,
                    "max_tables": 15,
                    "floor_editor": False,
                    "table_merge": False,
                    "courses": False,
                    "loyalty_stamps": False,
                },
            },
            {
                "slug": "professional",
                "name": "Professional Plan",
                "price_paise": 299900,
                "entitlements": {
                    "max_branches": 3,
                    "max_service_areas": 3,
                    "max_tables": 50,
                    "floor_editor": True,
                    "table_merge": True,
                    "courses": False,
                    "loyalty_stamps": True,
                },
            },
            {
                "slug": "business",
                "name": "Business Plan",
                "price_paise": 799900,
                "entitlements": {
                    "max_branches": 10,
                    "max_service_areas": 10,
                    "max_tables": 200,
                    "floor_editor": True,
                    "table_merge": True,
                    "courses": True,
                    "loyalty_stamps": True,
                },
            },
            {
                "slug": "enterprise",
                "name": "Enterprise Plan",
                "price_paise": 1999900,
                "entitlements": {
                    "max_branches": -1,
                    "max_service_areas": -1,
                    "max_tables": -1,
                    "floor_editor": True,
                    "table_merge": True,
                    "courses": True,
                    "loyalty_stamps": True,
                },
            },
        ]
        plans: dict[str, Plan] = {}
        for p in plans_data:
            plan_obj, created = Plan.objects.get_or_create(
                slug=p["slug"],
                defaults={
                    "name": p["name"],
                    "price_paise": p["price_paise"],
                    "entitlements": p["entitlements"],
                    "is_active": True,
                },
            )
            if not created:
                # Preserve admin-edited entitlements across deploys; only backfill missing keys.
                current = dict(plan_obj.entitlements or {})
                default_entitlements = p["entitlements"]
                changed = False
                if isinstance(default_entitlements, dict):
                    for k, v in default_entitlements.items():
                        if k not in current:
                            current[k] = v
                            changed = True
                if changed:
                    plan_obj.entitlements = current
                    plan_obj.save(update_fields=["entitlements"])
            plans[str(p["slug"])] = plan_obj

        # 3. Demo Tenants Specification
        # Tenant 1: Chai Corner (TEA_SHOP, Starter)
        t1, _ = Tenant.objects.get_or_create(
            slug="chai-corner",
            defaults={
                "name": "Chai Corner",
                "business_type": Tenant.BusinessType.TEA_SHOP,
                "email": "contact@chaicorner.in",
                "phone": "+91 98765 00001",
                "address": "Koramangala 4th Block, Bengaluru",
                "status": Tenant.Status.ACTIVE,
            },
        )
        set_current_tenant(t1)
        BusinessSettings.objects.get_or_create(
            tenant=t1,
            defaults={"tax_mode": BusinessSettings.TaxMode.INCLUSIVE, "invoice_prefix": "CC-"},
        )
        Subscription.objects.update_or_create(
            tenant=t1,
            defaults={
                "plan": plans["starter"],
                "status": SubscriptionStatus.ACTIVE,
                "ends_at": timezone.now() + timedelta(days=30),
            },
        )
        b1, _ = Branch.objects.get_or_create(
            tenant=t1,
            name="Chai Corner Koramangala",
            defaults={
                "venue_profile": Branch.VenueProfile.QUICK_SERVICE,
                "address": "80ft Road, Koramangala, Bengaluru",
                "phone": "+91 98765 00001",
                "is_active": True,
            },
        )
        apply_preset(b1, Branch.VenueProfile.QUICK_SERVICE)
        sa1, _ = ServiceArea.objects.get_or_create(
            tenant=t1,
            branch=b1,
            name="Takeaway Counter",
            defaults={"area_type": AreaType.TAKEAWAY},
        )
        next_token(b1, sa1)
        u1_owner, _ = User.objects.get_or_create(
            email="owner@chaicorner.in",
            defaults={"full_name": "Ramesh Chaiwala", "is_active": True},
        )
        u1_owner.set_password(default_password)
        u1_owner.save()
        Membership.objects.get_or_create(
            user=u1_owner, tenant=t1, defaults={"role": Role.OWNER, "is_active": True}
        )
        u1_cashier, _ = User.objects.get_or_create(
            email="cashier@chaicorner.in",
            defaults={"full_name": "Suresh Cashier", "is_active": True},
        )
        u1_cashier.set_password(default_password)
        u1_cashier.save()
        Membership.objects.get_or_create(
            user=u1_cashier, tenant=t1, defaults={"role": Role.CASHIER, "is_active": True}
        )
        u1_kitchen, _ = User.objects.get_or_create(
            email="kitchen@chaicorner.in",
            defaults={"full_name": "Master Murugan", "is_active": True},
        )
        u1_kitchen.set_password(default_password)
        u1_kitchen.save()
        Membership.objects.get_or_create(
            user=u1_kitchen, tenant=t1, defaults={"role": Role.KITCHEN, "is_active": True}
        )

        # Tenant 2: Bean & Bloom Cafe (CAFE, Starter)
        t2, _ = Tenant.objects.get_or_create(
            slug="bean-bloom",
            defaults={
                "name": "Bean & Bloom Cafe",
                "business_type": Tenant.BusinessType.CAFE,
                "email": "hello@beanbloom.in",
                "phone": "+91 98765 00002",
                "address": "12th Main, Indiranagar, Bengaluru",
                "status": Tenant.Status.ACTIVE,
            },
        )
        set_current_tenant(t2)
        BusinessSettings.objects.get_or_create(
            tenant=t2,
            defaults={"tax_mode": BusinessSettings.TaxMode.INCLUSIVE, "invoice_prefix": "BB-"},
        )
        Subscription.objects.update_or_create(
            tenant=t2,
            defaults={
                "plan": plans["starter"],
                "status": SubscriptionStatus.ACTIVE,
                "ends_at": timezone.now() + timedelta(days=30),
            },
        )
        b2, _ = Branch.objects.get_or_create(
            tenant=t2,
            name="Bean & Bloom Indiranagar",
            defaults={
                "venue_profile": Branch.VenueProfile.CAFE,
                "address": "12th Main, Indiranagar, Bengaluru",
                "phone": "+91 98765 00002",
                "is_active": True,
            },
        )
        apply_preset(b2, Branch.VenueProfile.CAFE)
        sa2, _ = ServiceArea.objects.get_or_create(
            tenant=t2,
            branch=b2,
            name="Indoor Dining",
            defaults={"area_type": AreaType.DINING},
        )
        sec2, _ = Section.objects.get_or_create(
            tenant=t2,
            branch=b2,
            service_area=sa2,
            name="Main Cafe",
            defaults={"color": "#10B981", "section_type": SectionType.INDOOR, "is_active": True},
        )
        for i in range(1, 16):
            tbl, _ = DiningTable.objects.get_or_create(
                tenant=t2,
                branch=b2,
                label=f"T{i}",
                defaults={
                    "section": sec2,
                    "capacity": 4,
                    "status": TableStatus.AVAILABLE,
                    "x": (i % 4) * 120.0 + 40.0,
                    "y": (i // 4) * 120.0 + 40.0,
                },
            )
            if not QRCode.objects.filter(table=tbl, is_active=True).exists():
                generate_qr_code(branch=b2, target_type=QRTargetType.TABLE, table=tbl)

        u2_owner, _ = User.objects.get_or_create(
            email="owner@beanbloom.in", defaults={"full_name": "Aarav Bloom", "is_active": True}
        )
        u2_owner.set_password(default_password)
        u2_owner.save()
        Membership.objects.get_or_create(
            user=u2_owner, tenant=t2, defaults={"role": Role.OWNER, "is_active": True}
        )
        u2_waiter, _ = User.objects.get_or_create(
            email="waiter@beanbloom.in", defaults={"full_name": "Pooja Waiter", "is_active": True}
        )
        u2_waiter.set_password(default_password)
        u2_waiter.save()
        Membership.objects.get_or_create(
            user=u2_waiter, tenant=t2, defaults={"role": Role.WAITER, "is_active": True}
        )
        u2_kitchen, _ = User.objects.get_or_create(
            email="kitchen@beanbloom.in", defaults={"full_name": "Barista Arjun", "is_active": True}
        )
        u2_kitchen.set_password(default_password)
        u2_kitchen.save()
        Membership.objects.get_or_create(
            user=u2_kitchen, tenant=t2, defaults={"role": Role.KITCHEN, "is_active": True}
        )

        # Tenant 3: Spice Garden (RESTAURANT, Professional)
        t3, _ = Tenant.objects.get_or_create(
            slug="spice-garden",
            defaults={
                "name": "Spice Garden",
                "business_type": Tenant.BusinessType.RESTAURANT,
                "email": "contact@spicegarden.com",
                "phone": "+91 98765 43210",
                "address": "100ft Road, Indiranagar, Bengaluru",
                "status": Tenant.Status.ACTIVE,
            },
        )
        set_current_tenant(t3)
        BusinessSettings.objects.get_or_create(
            tenant=t3,
            defaults={"tax_mode": BusinessSettings.TaxMode.INCLUSIVE, "invoice_prefix": "SG-"},
        )
        Subscription.objects.update_or_create(
            tenant=t3,
            defaults={
                "plan": plans["professional"],
                "status": SubscriptionStatus.ACTIVE,
                "ends_at": timezone.now() + timedelta(days=90),
            },
        )
        b3, _ = Branch.objects.get_or_create(
            tenant=t3,
            name="Spice Garden Indiranagar",
            defaults={
                "venue_profile": Branch.VenueProfile.CASUAL_DINING,
                "address": "100ft Road, Indiranagar, Bengaluru",
                "phone": "+91 98765 43210",
                "is_active": True,
            },
        )
        apply_preset(b3, Branch.VenueProfile.CASUAL_DINING)
        sa3_ac, _ = ServiceArea.objects.get_or_create(
            tenant=t3,
            branch=b3,
            name="AC Hall",
            defaults={"area_type": AreaType.DINING, "service_charge_bps": 500},
        )
        sec3_ac, _ = Section.objects.get_or_create(
            tenant=t3,
            branch=b3,
            service_area=sa3_ac,
            name="Family AC",
            defaults={"color": "#3B82F6", "section_type": SectionType.INDOOR, "is_active": True},
        )
        sa3_patio, _ = ServiceArea.objects.get_or_create(
            tenant=t3,
            branch=b3,
            name="Garden Patio",
            defaults={"area_type": AreaType.OUTDOOR},
        )
        sec3_patio, _ = Section.objects.get_or_create(
            tenant=t3,
            branch=b3,
            service_area=sa3_patio,
            name="Patio Open",
            defaults={"color": "#F59E0B", "section_type": SectionType.OUTDOOR, "is_active": True},
        )
        for i in range(1, 16):
            tbl, _ = DiningTable.objects.get_or_create(
                tenant=t3,
                branch=b3,
                label=f"T{i}",
                defaults={"section": sec3_ac, "capacity": 4, "status": TableStatus.AVAILABLE},
            )
            if not QRCode.objects.filter(table=tbl, is_active=True).exists():
                generate_qr_code(branch=b3, target_type=QRTargetType.TABLE, table=tbl)
        for i in range(16, 31):
            tbl, _ = DiningTable.objects.get_or_create(
                tenant=t3,
                branch=b3,
                label=f"T{i}",
                defaults={"section": sec3_patio, "capacity": 6, "status": TableStatus.AVAILABLE},
            )
            if not QRCode.objects.filter(table=tbl, is_active=True).exists():
                generate_qr_code(branch=b3, target_type=QRTargetType.TABLE, table=tbl)

        u3_owner, _ = User.objects.get_or_create(
            email="owner@spicegarden.com", defaults={"full_name": "Rajesh Kumar", "is_active": True}
        )
        u3_owner.set_password(default_password)
        u3_owner.save()
        Membership.objects.get_or_create(
            user=u3_owner, tenant=t3, defaults={"role": Role.OWNER, "is_active": True}
        )
        u3_mgr, _ = User.objects.get_or_create(
            email="manager@spicegarden.com", defaults={"full_name": "Sunil V", "is_active": True}
        )
        u3_mgr.set_password(default_password)
        u3_mgr.save()
        Membership.objects.get_or_create(
            user=u3_mgr, tenant=t3, defaults={"role": Role.BRANCH_MANAGER, "is_active": True}
        )
        u3_waiter, _ = User.objects.get_or_create(
            email="waiter@spicegarden.com", defaults={"full_name": "Ramesh P", "is_active": True}
        )
        u3_waiter.set_password(default_password)
        u3_waiter.save()
        m3_waiter, _ = Membership.objects.get_or_create(
            user=u3_waiter, tenant=t3, defaults={"role": Role.WAITER, "is_active": True}
        )
        StaffSectionAssignment.objects.get_or_create(
            tenant=t3,
            branch=b3,
            membership=m3_waiter,
            section=sec3_ac,
        )
        u3_kitchen, _ = User.objects.get_or_create(
            email="kitchen@spicegarden.com",
            defaults={"full_name": "Chef Sanjeev", "is_active": True},
        )
        u3_kitchen.set_password(default_password)
        u3_kitchen.save()
        Membership.objects.get_or_create(
            user=u3_kitchen, tenant=t3, defaults={"role": Role.KITCHEN, "is_active": True}
        )

        # Fixed deterministic QR token for demo customer scan on Table T4
        t4_table = DiningTable.objects.filter(tenant=t3, branch=b3, label="T4").first()
        if t4_table:
            QRCode.objects.update_or_create(
                tenant=t3,
                branch=b3,
                table=t4_table,
                defaults={
                    "public_token": "demo-spice-t4",
                    "target_type": QRTargetType.TABLE,
                    "is_active": True,
                },
            )

        # Seed Demo Customer CRM profiles for Spice Garden
        Customer.objects.update_or_create(
            tenant=t3,
            phone="+91 98765 43210",
            defaults={
                "name": "Priya Sharma",
                "email": "priya.sharma@example.com",
                "consent_given": True,
                "dietary_preference": "VEG",
                "allergies": "Peanuts, Cashews",
                "notes": "Prefers window table. Regular weekend family dinner guest.",
                "visit_count": 14,
                "total_spend_paise": 1845000,
            },
        )
        Customer.objects.update_or_create(
            tenant=t3,
            phone="+91 98765 43211",
            defaults={
                "name": "Arun Kumar",
                "email": "arun.k@example.com",
                "consent_given": True,
                "dietary_preference": "NON_VEG",
                "allergies": "",
                "notes": "Enjoys Tandoori specials and biryani.",
                "visit_count": 8,
                "total_spend_paise": 1280000,
            },
        )
        Customer.objects.update_or_create(
            tenant=t3,
            phone="+91 98765 43212",
            defaults={
                "name": "Sneha Patel",
                "email": "sneha.p@example.com",
                "consent_given": True,
                "dietary_preference": "JAIN",
                "allergies": "No root vegetables",
                "notes": "Jain preparation strictly required.",
                "visit_count": 5,
                "total_spend_paise": 650000,
            },
        )

        # Tenant 4: Grand Meridian (HOTEL_RESTAURANT, Enterprise)
        t4, _ = Tenant.objects.get_or_create(
            slug="grand-meridian",
            defaults={
                "name": "Grand Meridian",
                "business_type": Tenant.BusinessType.HOTEL,
                "email": "info@grandmeridian.com",
                "phone": "+91 98765 00004",
                "address": "Residency Road, Bengaluru",
                "status": Tenant.Status.ACTIVE,
            },
        )
        set_current_tenant(t4)
        BusinessSettings.objects.get_or_create(
            tenant=t4,
            defaults={"tax_mode": BusinessSettings.TaxMode.EXCLUSIVE, "invoice_prefix": "GM-"},
        )
        Subscription.objects.update_or_create(
            tenant=t4,
            defaults={
                "plan": plans["enterprise"],
                "status": SubscriptionStatus.ACTIVE,
                "ends_at": timezone.now() + timedelta(days=365),
            },
        )
        b4, _ = Branch.objects.get_or_create(
            tenant=t4,
            name="Grand Meridian Palace",
            defaults={
                "venue_profile": Branch.VenueProfile.HOTEL_RESTAURANT,
                "address": "Residency Road, Bengaluru",
                "phone": "+91 98765 00004",
                "is_active": True,
            },
        )
        apply_preset(b4, Branch.VenueProfile.HOTEL_RESTAURANT)
        sa4_dining, _ = ServiceArea.objects.get_or_create(
            tenant=t4,
            branch=b4,
            name="Main Dining",
            defaults={"area_type": AreaType.DINING, "service_charge_bps": 1000},
        )
        sa4_bar, _ = ServiceArea.objects.get_or_create(
            tenant=t4,
            branch=b4,
            name="Poolside Bar",
            defaults={"area_type": AreaType.BAR},
        )
        sa4_room, _ = ServiceArea.objects.get_or_create(
            tenant=t4,
            branch=b4,
            name="Room Service",
            defaults={"area_type": AreaType.ROOM_SERVICE},
        )
        sec4_room, _ = Section.objects.get_or_create(
            tenant=t4,
            branch=b4,
            service_area=sa4_room,
            name="Guest Rooms Tower A",
            defaults={
                "color": "#8B5CF6",
                "section_type": SectionType.PRIVATE_ROOM,
                "is_active": True,
            },
        )
        for r_num in range(101, 121):
            tbl, _ = DiningTable.objects.get_or_create(
                tenant=t4,
                branch=b4,
                label=f"Room {r_num}",
                defaults={
                    "section": sec4_room,
                    "table_type": TableType.ROOM,
                    "capacity": 2,
                    "status": TableStatus.AVAILABLE,
                },
            )
            if not QRCode.objects.filter(table=tbl, is_active=True).exists():
                generate_qr_code(branch=b4, target_type=QRTargetType.ROOM, table=tbl)

        u4_owner, _ = User.objects.get_or_create(
            email="owner@grandmeridian.com",
            defaults={"full_name": "Vikramaditya Oberoi", "is_active": True},
        )
        u4_owner.set_password(default_password)
        u4_owner.save()
        Membership.objects.get_or_create(
            user=u4_owner, tenant=t4, defaults={"role": Role.OWNER, "is_active": True}
        )
        u4_mgr, _ = User.objects.get_or_create(
            email="manager@grandmeridian.com",
            defaults={"full_name": "Deepak General Manager", "is_active": True},
        )
        u4_mgr.set_password(default_password)
        u4_mgr.save()
        Membership.objects.get_or_create(
            user=u4_mgr, tenant=t4, defaults={"role": Role.BRANCH_MANAGER, "is_active": True}
        )

        # Fixed deterministic QR token for Room 104 room-service orders
        r104_tbl = DiningTable.objects.filter(tenant=t4, branch=b4, label="Room 104").first()
        if r104_tbl:
            QRCode.objects.update_or_create(
                tenant=t4,
                branch=b4,
                table=r104_tbl,
                defaults={
                    "public_token": "demo-room-104",
                    "target_type": QRTargetType.ROOM,
                    "is_active": True,
                },
            )

        # Tenant 5: Foodie Plaza (FOOD_COURT, Business)
        t5, _ = Tenant.objects.get_or_create(
            slug="foodie-plaza",
            defaults={
                "name": "Foodie Plaza",
                "business_type": Tenant.BusinessType.FOOD_COURT,
                "email": "operations@foodieplaza.in",
                "phone": "+91 98765 00005",
                "address": "Phoenix Marketcity, Whitefield, Bengaluru",
                "status": Tenant.Status.ACTIVE,
            },
        )
        set_current_tenant(t5)
        BusinessSettings.objects.get_or_create(
            tenant=t5,
            defaults={"tax_mode": BusinessSettings.TaxMode.INCLUSIVE, "invoice_prefix": "FP-"},
        )
        Subscription.objects.update_or_create(
            tenant=t5,
            defaults={
                "plan": plans["business"],
                "status": SubscriptionStatus.ACTIVE,
                "ends_at": timezone.now() + timedelta(days=180),
            },
        )
        b5, _ = Branch.objects.get_or_create(
            tenant=t5,
            name="Foodie Plaza Central",
            defaults={
                "venue_profile": Branch.VenueProfile.FOOD_COURT,
                "address": "Phoenix Marketcity, Whitefield, Bengaluru",
                "phone": "+91 98765 00005",
                "is_active": True,
            },
        )
        apply_preset(b5, Branch.VenueProfile.FOOD_COURT)
        counters = [
            "Counter 1 - South Indian",
            "Counter 2 - North Indian Tandoor",
            "Counter 3 - Chinese Wok",
            "Counter 4 - Burger & Fries",
            "Counter 5 - Woodfired Pizza",
            "Counter 6 - Chai & Desserts",
        ]
        # Clean up any legacy non-FOOD_COURT_COUNTER areas or tables on re-seed
        DiningTable.objects.filter(tenant=t5).delete()
        ServiceArea.objects.filter(tenant=t5, branch=b5).exclude(name__in=counters).delete()
        for idx, c_name in enumerate(counters, start=1):
            sa_c, _ = ServiceArea.objects.get_or_create(
                tenant=t5,
                branch=b5,
                name=c_name,
                defaults={"area_type": AreaType.FOOD_COURT_COUNTER, "sort_order": idx},
            )
            if sa_c.area_type != AreaType.FOOD_COURT_COUNTER:
                sa_c.area_type = AreaType.FOOD_COURT_COUNTER
                sa_c.save(update_fields=["area_type"])
            if not QRCode.objects.filter(
                branch=b5, target_type=QRTargetType.COUNTER, service_area=sa_c, is_active=True
            ).exists():
                generate_qr_code(branch=b5, target_type=QRTargetType.COUNTER, service_area=sa_c)
            next_token(b5, sa_c)

        u5_owner, _ = User.objects.get_or_create(
            email="owner@foodieplaza.in", defaults={"full_name": "Anil Agarwal", "is_active": True}
        )
        u5_owner.set_password(default_password)
        u5_owner.save()
        Membership.objects.get_or_create(
            user=u5_owner, tenant=t5, defaults={"role": Role.OWNER, "is_active": True}
        )
        u5_cashier, _ = User.objects.get_or_create(
            email="cashier@foodieplaza.in",
            defaults={"full_name": "Karan Cashier", "is_active": True},
        )
        u5_cashier.set_password(default_password)
        u5_cashier.save()
        Membership.objects.get_or_create(
            user=u5_cashier, tenant=t5, defaults={"role": Role.CASHIER, "is_active": True}
        )
        u5_kitchen, _ = User.objects.get_or_create(
            email="kitchen@foodieplaza.in",
            defaults={"full_name": "Chef Lin Wok", "is_active": True},
        )
        u5_kitchen.set_password(default_password)
        u5_kitchen.save()
        Membership.objects.get_or_create(
            user=u5_kitchen, tenant=t5, defaults={"role": Role.KITCHEN, "is_active": True}
        )

        # Tenant 6: Artisan Bakehouse (BAKERY, Starter)
        t6, _ = Tenant.objects.get_or_create(
            slug="artisan-bakery",
            defaults={
                "name": "Artisan Bakehouse",
                "business_type": Tenant.BusinessType.BAKERY,
                "email": "contact@artisanbakery.in",
                "phone": "+91 98765 00006",
                "address": "Lavelle Road, Bengaluru",
                "status": Tenant.Status.ACTIVE,
            },
        )
        set_current_tenant(t6)
        BusinessSettings.objects.get_or_create(
            tenant=t6,
            defaults={"tax_mode": BusinessSettings.TaxMode.INCLUSIVE, "invoice_prefix": "AB-"},
        )
        Subscription.objects.update_or_create(
            tenant=t6,
            defaults={
                "plan": plans["starter"],
                "status": SubscriptionStatus.ACTIVE,
                "ends_at": timezone.now() + timedelta(days=5),
            },
        )
        b6, _ = Branch.objects.get_or_create(
            tenant=t6,
            name="Artisan Bakehouse Flagship",
            defaults={
                "venue_profile": Branch.VenueProfile.QUICK_SERVICE,
                "address": "Lavelle Road, Bengaluru",
                "phone": "+91 98765 00006",
                "is_active": True,
            },
        )
        apply_preset(b6, Branch.VenueProfile.QUICK_SERVICE)
        sa6, _ = ServiceArea.objects.get_or_create(
            tenant=t6,
            branch=b6,
            name="Pastry & Bread Counter",
            defaults={"area_type": AreaType.TAKEAWAY},
        )
        next_token(b6, sa6)
        u6_owner, _ = User.objects.get_or_create(
            email="owner@artisanbakery.in",
            defaults={"full_name": "Pierre Laurent", "is_active": True},
        )
        u6_owner.set_password(default_password)
        u6_owner.save()
        Membership.objects.get_or_create(
            user=u6_owner, tenant=t6, defaults={"role": Role.OWNER, "is_active": True}
        )
        u6_cashier, _ = User.objects.get_or_create(
            email="cashier@artisanbakery.in",
            defaults={"full_name": "Chloe Baker", "is_active": True},
        )
        u6_cashier.set_password(default_password)
        u6_cashier.save()
        Membership.objects.get_or_create(
            user=u6_cashier, tenant=t6, defaults={"role": Role.CASHIER, "is_active": True}
        )
        u6_kitchen, _ = User.objects.get_or_create(
            email="kitchen@artisanbakery.in",
            defaults={"full_name": "Chef Jacques", "is_active": True},
        )
        u6_kitchen.set_password(default_password)
        u6_kitchen.save()
        Membership.objects.get_or_create(
            user=u6_kitchen, tenant=t6, defaults={"role": Role.KITCHEN, "is_active": True}
        )

        # Tenant 7: Royal Dum Pukht (FINE_DINING, Enterprise)
        t7, _ = Tenant.objects.get_or_create(
            slug="royal-dum-pukht",
            defaults={
                "name": "Royal Dum Pukht",
                "business_type": Tenant.BusinessType.FINE_DINING,
                "email": "concierge@royaldumpukht.com",
                "phone": "+91 98765 00007",
                "address": "Taj West End, Race Course Road, Bengaluru",
                "status": Tenant.Status.ACTIVE,
            },
        )
        set_current_tenant(t7)
        BusinessSettings.objects.get_or_create(
            tenant=t7,
            defaults={"tax_mode": BusinessSettings.TaxMode.EXCLUSIVE, "invoice_prefix": "RDP-"},
        )
        Subscription.objects.update_or_create(
            tenant=t7,
            defaults={
                "plan": plans["enterprise"],
                "status": SubscriptionStatus.ACTIVE,
                "ends_at": timezone.now() + timedelta(days=365),
            },
        )
        b7, _ = Branch.objects.get_or_create(
            tenant=t7,
            name="Royal Dum Pukht Palace",
            defaults={
                "venue_profile": Branch.VenueProfile.FINE_DINING,
                "address": "Race Course Road, Bengaluru",
                "phone": "+91 98765 00007",
                "is_active": True,
            },
        )
        apply_preset(b7, Branch.VenueProfile.FINE_DINING)
        sa7_vip, _ = ServiceArea.objects.get_or_create(
            tenant=t7,
            branch=b7,
            name="Maharaja VIP Hall",
            defaults={"area_type": AreaType.DINING, "service_charge_bps": 1000},
        )
        sec7_vip, _ = Section.objects.get_or_create(
            tenant=t7,
            branch=b7,
            service_area=sa7_vip,
            name="Royal Suites",
            defaults={
                "color": "#7C3AED",
                "section_type": SectionType.PRIVATE_ROOM,
                "is_active": True,
            },
        )
        for i in range(1, 9):
            tbl, _ = DiningTable.objects.get_or_create(
                tenant=t7,
                branch=b7,
                label=f"V{i}",
                defaults={"section": sec7_vip, "capacity": 6, "status": TableStatus.AVAILABLE},
            )
            if not QRCode.objects.filter(table=tbl, is_active=True).exists():
                generate_qr_code(branch=b7, target_type=QRTargetType.TABLE, table=tbl)

        u7_owner, _ = User.objects.get_or_create(
            email="owner@royaldumpukht.com",
            defaults={"full_name": "Nawab Asif Ali", "is_active": True},
        )
        u7_owner.set_password(default_password)
        u7_owner.save()
        Membership.objects.get_or_create(
            user=u7_owner, tenant=t7, defaults={"role": Role.OWNER, "is_active": True}
        )
        u7_mgr, _ = User.objects.get_or_create(
            email="manager@royaldumpukht.com",
            defaults={"full_name": "Farhan Khan", "is_active": True},
        )
        u7_mgr.set_password(default_password)
        u7_mgr.save()
        Membership.objects.get_or_create(
            user=u7_mgr, tenant=t7, defaults={"role": Role.BRANCH_MANAGER, "is_active": True}
        )
        u7_waiter, _ = User.objects.get_or_create(
            email="waiter@royaldumpukht.com",
            defaults={"full_name": "Tariq Sommelier", "is_active": True},
        )
        u7_waiter.set_password(default_password)
        u7_waiter.save()
        m7_waiter, _ = Membership.objects.get_or_create(
            user=u7_waiter, tenant=t7, defaults={"role": Role.WAITER, "is_active": True}
        )
        StaffSectionAssignment.objects.get_or_create(
            tenant=t7,
            branch=b7,
            membership=m7_waiter,
            section=sec7_vip,
        )
        u7_kitchen, _ = User.objects.get_or_create(
            email="kitchen@royaldumpukht.com",
            defaults={"full_name": "Ustad Imtiaz", "is_active": True},
        )
        u7_kitchen.set_password(default_password)
        u7_kitchen.save()
        Membership.objects.get_or_create(
            user=u7_kitchen, tenant=t7, defaults={"role": Role.KITCHEN, "is_active": True}
        )

        self._seed_menus(t1, b1, t2, b2, t3, b3, t4, b4, t5, b5, t6, b6, t7, b7)
        self._seed_orders(t1, b1, t3, b3)

        # Print Seed Summary Table
        self.stdout.write("\n" + "=" * 90)
        self.stdout.write("DATABASE SEEDING SUMMARY")
        self.stdout.write("=" * 90)
        self.stdout.write(
            f"{'Tenant':<22} | {'Profile':<16} | {'Plan':<14} | {'Areas':<6} | {'Tables':<7} | {'QRs':<5} | {'Items':<5}"
        )
        self.stdout.write("-" * 90)

        all_tenants = [t1, t2, t3, t4, t5, t6, t7]
        for t in all_tenants:
            set_current_tenant(t)
            areas_count = ServiceArea.objects.filter(tenant=t).count()
            tables_count = DiningTable.objects.filter(tenant=t).count()
            qrs_count = QRCode.objects.filter(tenant=t).count()
            items_count = MenuItem.objects.filter(tenant=t).count()
            sub = Subscription.objects.filter(tenant=t).first()
            plan_name = sub.plan.name if sub and sub.plan else "None"
            branch = Branch.objects.filter(tenant=t).first()
            v_profile = branch.venue_profile if branch else "N/A"
            self.stdout.write(
                f"{t.name:<22} | {v_profile:<16} | {plan_name:<14} | {areas_count:<6} | {tables_count:<7} | {qrs_count:<5} | {items_count:<5}"
            )
        set_current_tenant(None)
        from decimal import Decimal

        from apps.messaging.models import BranchWhatsAppConfig

        if not b3.upi_id:
            b3.upi_id = "spicegarden@okaxis"
            b3.save(update_fields=["upi_id"])
        BranchWhatsAppConfig.unscoped.get_or_create(
            branch=b3,
            defaults={
                "tenant": t3,
                "code": "SPICE01",
                "is_enabled": True,
                "auto_accept": False,
                "auto_accept_cap_paise": 150000,
                "accept_reminder_minutes": 5,
                "min_order_paise": 10000,
                "first_order_cash_cap_paise": 100000,
                "max_open_orders_per_customer": 3,
                "max_orders_per_day": 5,
                "allow_cod": True,
                "delivery_enabled": True,
                "takeaway_enabled": True,
                "delivery_fee_paise": 3000,
                "delivery_radius_km": Decimal("5.00"),
                "branch_lat": Decimal("12.978400"),
                "branch_lng": Decimal("77.640800"),
                "allowed_delivery_areas": ["Indiranagar", "Koramangala", "Domlur"],
                "monthly_message_cap": 1000,
                "retention_days": 90,
            },
        )
        from apps.inventory.seed_data import seed_inventory_for_all_venues

        seed_inventory_for_all_venues()

        self.stdout.write("=" * 90)
        self.stdout.write(
            self.style.SUCCESS(
                "Database seeding completed successfully! All 5 venue profiles seeded successfully! Demo password: Password123!"
            )
        )

    def _seed_menus(self, t1, b1, t2, b2, t3, b3, t4, b4, t5, b5, t6, b6, t7, b7):
        def _attach_image_if_missing(tenant, item, food_type):
            if not item.image_card:
                color = DISH_COLORS.get(
                    item.name,
                    "#15803D"
                    if food_type == FoodType.VEG
                    else ("#D97706" if food_type == FoodType.EGG else "#B91C1C"),
                )
                img_file = _generate_dish_image(item.name, color)
                u = User.objects.filter(memberships__tenant=tenant).first()
                process_and_store_menu_image(
                    tenant=tenant, item=item, file_obj=img_file, focus_x=0.5, focus_y=0.5, user=u
                )

        # 1. Chai Corner (Tea Shop)
        set_current_tenant(t1)
        cat_c1, _ = MenuCategory.objects.get_or_create(
            tenant=t1, name="Beverages", defaults={"name_ta": "பானங்கள்", "sort_order": 1}
        )
        cat_c2, _ = MenuCategory.objects.get_or_create(
            tenant=t1, name="Snacks", defaults={"name_ta": "சிற்றுண்டிகள்", "sort_order": 2}
        )

        chai_items = [
            (
                cat_c1,
                "Masala Chai",
                "மசாலா தேநீர்",
                "Freshly brewed aromatic spiced tea",
                2000,
                FoodType.VEG,
                3,
                True,
            ),
            (
                cat_c1,
                "Ginger Tea",
                "இஞ்சி தேநீர்",
                "Strong tea brewed with fresh crushed ginger",
                2500,
                FoodType.VEG,
                3,
                False,
            ),
            (
                cat_c1,
                "Filter Coffee",
                "பில்டர் காபி",
                "Traditional South Indian chicory-blend coffee",
                3000,
                FoodType.VEG,
                4,
                True,
            ),
            (
                cat_c1,
                "Badam Milk",
                "பாதாம் பால்",
                "Rich hot milk infused with crushed almonds and saffron",
                4000,
                FoodType.VEG,
                5,
                False,
            ),
            (
                cat_c2,
                "Samosa",
                "சமோசா",
                "Crispy pastry stuffed with spiced potatoes and peas",
                2500,
                FoodType.VEG,
                2,
                True,
            ),
            (
                cat_c2,
                "Bun Maska",
                "பன் மஸ்கா",
                "Fresh warm bun slathered with dollop of salted butter",
                3500,
                FoodType.VEG,
                2,
                False,
            ),
            (
                cat_c2,
                "Osmania Biscuits",
                "உஸ்மானியா பிஸ்கட்",
                "Classic Hyderabad melt-in-mouth sweet and salt biscuits",
                1500,
                FoodType.VEG,
                1,
                False,
            ),
        ]
        for cat, name, name_ta, desc, price, food, prep, best in chai_items:
            m_itm, _ = MenuItem.objects.get_or_create(
                tenant=t1,
                category=cat,
                name=name,
                defaults={
                    "name_ta": name_ta,
                    "description": desc,
                    "base_price_paise": price,
                    "food_type": food,
                    "prep_minutes": prep,
                    "is_bestseller": best,
                },
            )
            _attach_image_if_missing(t1, m_itm, food)

        # 2. Bean & Bloom (Cafe)
        set_current_tenant(t2)
        cat_b1, _ = MenuCategory.objects.get_or_create(
            tenant=t2, name="Coffee & Brews", defaults={"name_ta": "காபி வகைகள்", "sort_order": 1}
        )
        cat_b2, _ = MenuCategory.objects.get_or_create(
            tenant=t2,
            name="Bakery & Light Bites",
            defaults={"name_ta": "பேக்கரி உணவுகள்", "sort_order": 2},
        )

        opt_milk, _ = OptionGroup.objects.get_or_create(
            tenant=t2,
            name="Milk Choice",
            defaults={"min_select": 1, "max_select": 1, "sort_order": 1},
        )
        Option.objects.get_or_create(
            group=opt_milk, name="Dairy Milk", defaults={"price_delta_paise": 0, "is_default": True}
        )
        Option.objects.get_or_create(
            group=opt_milk,
            name="Oat Milk",
            defaults={"price_delta_paise": 4000, "is_default": False},
        )
        Option.objects.get_or_create(
            group=opt_milk,
            name="Almond Milk",
            defaults={"price_delta_paise": 5000, "is_default": False},
        )

        cappuccino, _ = MenuItem.objects.get_or_create(
            tenant=t2,
            category=cat_b1,
            name="Artisan Cappuccino",
            defaults={
                "name_ta": "ஆர்ட்டிசன் கப்புச்சினோ",
                "description": "Double espresso shot topped with velvety steamed milk foam",
                "base_price_paise": 16000,
                "food_type": FoodType.VEG,
                "prep_minutes": 6,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t2, cappuccino, FoodType.VEG)
        ItemOptionGroup.objects.get_or_create(item=cappuccino, group=opt_milk)
        ItemVariant.objects.get_or_create(
            item=cappuccino,
            name="Regular (250ml)",
            defaults={"price_paise": 16000, "is_default": True, "sort_order": 1},
        )
        ItemVariant.objects.get_or_create(
            item=cappuccino,
            name="Large (350ml)",
            defaults={"price_paise": 21000, "is_default": False, "sort_order": 2},
        )

        cold_brew, _ = MenuItem.objects.get_or_create(
            tenant=t2,
            category=cat_b1,
            name="Cold Brew Nitro",
            defaults={
                "name_ta": "கோல்ட் ப்ரூ நைட்ரோ",
                "description": "16-hour slow steeped cold brew infused with nitrogen",
                "base_price_paise": 22000,
                "food_type": FoodType.VEG,
                "prep_minutes": 3,
                "is_bestseller": False,
            },
        )
        _attach_image_if_missing(t2, cold_brew, FoodType.VEG)

        croissant, _ = MenuItem.objects.get_or_create(
            tenant=t2,
            category=cat_b2,
            name="Butter Croissant",
            defaults={
                "name_ta": "வெண்ணெய் குரோசண்ட்",
                "description": "Flaky French pastry rolled and baked with pure butter",
                "base_price_paise": 14000,
                "food_type": FoodType.VEG,
                "prep_minutes": 4,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t2, croissant, FoodType.VEG)

        brioche, _ = MenuItem.objects.get_or_create(
            tenant=t2,
            category=cat_b2,
            name="Egg & Bacon Brioche",
            defaults={
                "name_ta": "முட்டை பிரியோச்",
                "description": "Sunny side egg with maple bacon in toasted brioche bun",
                "base_price_paise": 24000,
                "food_type": FoodType.NON_VEG,
                "prep_minutes": 10,
                "is_bestseller": False,
            },
        )
        _attach_image_if_missing(t2, brioche, FoodType.NON_VEG)

        # 3. Copper Chimney (Fine Dining)
        set_current_tenant(t3)
        cat_d1, _ = MenuCategory.objects.get_or_create(
            tenant=t3,
            name="Tandoori Starters",
            defaults={"name_ta": "தந்தூரி தொடக்க உணவுகள்", "sort_order": 1},
        )
        cat_d2, _ = MenuCategory.objects.get_or_create(
            tenant=t3,
            name="Curries & Mains",
            defaults={"name_ta": "குழம்பு & பிரதான உணவுகள்", "sort_order": 2},
        )
        cat_d3, _ = MenuCategory.objects.get_or_create(
            tenant=t3,
            name="Artisan Biryanis",
            defaults={"name_ta": "பிரியாணி வகைகள்", "sort_order": 3},
        )

        paneer_tikka, _ = MenuItem.objects.get_or_create(
            tenant=t3,
            category=cat_d1,
            name="Paneer Tikka Angare",
            defaults={
                "name_ta": "பனீர் டிக்கா",
                "description": "Cottage cheese marinated in Kashmiri chilies and char-grilled",
                "base_price_paise": 34000,
                "food_type": FoodType.VEG,
                "prep_minutes": 15,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t3, paneer_tikka, FoodType.VEG)

        kebab, _ = MenuItem.objects.get_or_create(
            tenant=t3,
            category=cat_d1,
            name="Murgh Malai Kebab",
            defaults={
                "name_ta": "முர்க் மலாய் கபாப்",
                "description": "Boneless chicken steeped in cream, cardamom and garlic",
                "base_price_paise": 44000,
                "food_type": FoodType.NON_VEG,
                "prep_minutes": 18,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t3, kebab, FoodType.NON_VEG)

        dal, _ = MenuItem.objects.get_or_create(
            tenant=t3,
            category=cat_d2,
            name="Dal Makhani Heritage",
            defaults={
                "name_ta": "தால் மக்கானி",
                "description": "Black lentils slow-cooked overnight with churned butter and tomatoes",
                "base_price_paise": 36000,
                "food_type": FoodType.VEG,
                "prep_minutes": 10,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t3, dal, FoodType.VEG)

        butter_chicken, _ = MenuItem.objects.get_or_create(
            tenant=t3,
            category=cat_d2,
            name="Butter Chicken Royal",
            defaults={
                "name_ta": "பட்டர் சிக்கன்",
                "description": "Tandoori chicken simmered in satin smooth makhani gravy",
                "base_price_paise": 49000,
                "food_type": FoodType.NON_VEG,
                "prep_minutes": 15,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t3, butter_chicken, FoodType.NON_VEG)

        biryani, _ = MenuItem.objects.get_or_create(
            tenant=t3,
            category=cat_d3,
            name="Dum Pukht Biryani",
            defaults={
                "name_ta": "தம் பிரியாணி",
                "description": "Aromatic long-grain basmati rice cooked on slow charcoal dum",
                "base_price_paise": 38000,
                "food_type": FoodType.NON_VEG,
                "prep_minutes": 20,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t3, biryani, FoodType.NON_VEG)

        ItemVariant.objects.get_or_create(
            item=biryani,
            name="Subz Paneer Veg",
            defaults={"price_paise": 38000, "is_default": False, "sort_order": 1},
        )
        ItemVariant.objects.get_or_create(
            item=biryani,
            name="Chicken Dum Biryani",
            defaults={"price_paise": 48000, "is_default": True, "sort_order": 2},
        )
        ItemVariant.objects.get_or_create(
            item=biryani,
            name="Gosht Mutton Dum",
            defaults={"price_paise": 58000, "is_default": False, "sort_order": 3},
        )

        # 4. The Grand Palace
        set_current_tenant(t4)
        cat_g1, _ = MenuCategory.objects.get_or_create(
            tenant=t4, name="South Indian Tiffin", defaults={"sort_order": 1}
        )
        cat_g2, _ = MenuCategory.objects.get_or_create(
            tenant=t4, name="Buffet Specials", defaults={"sort_order": 2}
        )
        dosa, _ = MenuItem.objects.get_or_create(
            tenant=t4,
            category=cat_g1,
            name="Ghee Roast Dosa",
            defaults={
                "base_price_paise": 11000,
                "food_type": FoodType.VEG,
                "prep_minutes": 8,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t4, dosa, FoodType.VEG)

        idli, _ = MenuItem.objects.get_or_create(
            tenant=t4,
            category=cat_g1,
            name="Idli Vada Combo",
            defaults={
                "base_price_paise": 8500,
                "food_type": FoodType.VEG,
                "prep_minutes": 5,
                "is_bestseller": False,
            },
        )
        _attach_image_if_missing(t4, idli, FoodType.VEG)

        platter, _ = MenuItem.objects.get_or_create(
            tenant=t4,
            category=cat_g2,
            name="Continental Breakfast Platter",
            defaults={
                "base_price_paise": 35000,
                "food_type": FoodType.EGG,
                "prep_minutes": 15,
                "is_bestseller": False,
            },
        )
        _attach_image_if_missing(t4, platter, FoodType.EGG)

        # 5. Foodie Plaza
        set_current_tenant(t5)
        cat_f1, _ = MenuCategory.objects.get_or_create(
            tenant=t5, name="Combos & Meals", defaults={"sort_order": 1}
        )
        burger, _ = MenuItem.objects.get_or_create(
            tenant=t5,
            category=cat_f1,
            name="Burger & Fries Combo",
            defaults={
                "base_price_paise": 19900,
                "food_type": FoodType.NON_VEG,
                "prep_minutes": 7,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t5, burger, FoodType.NON_VEG)

        fried_rice, _ = MenuItem.objects.get_or_create(
            tenant=t5,
            category=cat_f1,
            name="Veg Fried Rice Combo",
            defaults={
                "base_price_paise": 16900,
                "food_type": FoodType.VEG,
                "prep_minutes": 6,
                "is_bestseller": True,
            },
        )
        _attach_image_if_missing(t5, fried_rice, FoodType.VEG)

        # 6. Artisan Bakehouse (Bakery)
        set_current_tenant(t6)
        cat_bk1, _ = MenuCategory.objects.get_or_create(
            tenant=t6,
            name="Breads & Viennoiserie",
            defaults={"name_ta": "ரொட்டி வகைகள்", "sort_order": 1},
        )
        cat_bk2, _ = MenuCategory.objects.get_or_create(
            tenant=t6, name="Cakes & Patisserie", defaults={"name_ta": "கேக் வகைகள்", "sort_order": 2}
        )
        cat_bk3, _ = MenuCategory.objects.get_or_create(
            tenant=t6, name="Beverages", defaults={"name_ta": "பானங்கள்", "sort_order": 3}
        )

        bakery_items = [
            (
                cat_bk1,
                "Artisanal Sourdough Loaf",
                "புளிப்பு ரொட்டி",
                "Slow-fermented wild yeast crusty sourdough",
                18000,
                FoodType.VEG,
                5,
                True,
            ),
            (
                cat_bk1,
                "Butter Croissant",
                "பட்டர் குரோசண்ட்",
                "Flaky layered French butter pastry",
                12000,
                FoodType.EGG,
                3,
                True,
            ),
            (
                cat_bk2,
                "Red Velvet Cake Slice",
                "ரெட் வெல்வெட் கேக்",
                "Velvety cocoa cake with cream cheese frosting",
                22000,
                FoodType.EGG,
                2,
                True,
            ),
            (
                cat_bk2,
                "Dark Chocolate Macarons (4 pcs)",
                "சாக்லேட் மக்காரோன்",
                "Almond meringue shells with Belgian ganache",
                28000,
                FoodType.EGG,
                2,
                False,
            ),
            (
                cat_bk3,
                "Cold Brew Mocha",
                "கோல்ட் ப்ரூ மோக்கா",
                "Single-origin 18-hour cold brew with chocolate",
                16000,
                FoodType.VEG,
                4,
                False,
            ),
        ]
        for cat, name, name_ta, desc, price, food, prep, best in bakery_items:
            m_itm, _ = MenuItem.objects.get_or_create(
                tenant=t6,
                category=cat,
                name=name,
                defaults={
                    "name_ta": name_ta,
                    "description": desc,
                    "base_price_paise": price,
                    "food_type": food,
                    "prep_minutes": prep,
                    "is_bestseller": best,
                },
            )
            _attach_image_if_missing(t6, m_itm, food)

        # 7. Royal Dum Pukht (Fine Dining)
        set_current_tenant(t7)
        cat_fd1, _ = MenuCategory.objects.get_or_create(
            tenant=t7,
            name="Shahi Dastarkhwan Starters",
            defaults={"name_ta": "ஷாஃபி ஸ்டார்ட்டர்ஸ்", "sort_order": 1},
        )
        cat_fd2, _ = MenuCategory.objects.get_or_create(
            tenant=t7,
            name="Nawabi Royal Mains",
            defaults={"name_ta": "நவாபி மெயின்ஸ்", "sort_order": 2},
        )
        cat_fd3, _ = MenuCategory.objects.get_or_create(
            tenant=t7, name="Meetha & Desserts", defaults={"name_ta": "இனிப்புகள்", "sort_order": 3}
        )

        fine_dining_items = [
            (
                cat_fd1,
                "Lucknowi Galouti Kebab",
                "கலௌதி கபாப்",
                "Mouth-melting minced lamb infused with 32 royal spices",
                "32 அரச மசாலாக்களுடன் மென்மையாக சமைக்கப்பட்ட ஆட்டுக்கறி கபாப்",
                59000,
                FoodType.NON_VEG,
                18,
                True,
            ),
            (
                cat_fd2,
                "Shahi Awadhi Dum Biryani",
                "அவதி தம் பிரியாணி",
                "Aged basmati and tender meat cooked under sealed dough purdah",
                "அசல் பாஸ்மதி அரிசி மற்றும் மென்மையான கறியுடன் தம் முறையில் சமைத்த பிரியாணி",
                65000,
                FoodType.NON_VEG,
                22,
                True,
            ),
            (
                cat_fd2,
                "Zaffrani Gosht Korma",
                "ஜாப்ரானி கோஷ்ட் கோர்மா",
                "Slow braised mutton in rich almond saffron gravy",
                "பாதாம் மற்றும் குங்குமப்பூ குழம்பில் மெதுவாக சமைக்கப்பட்ட மட்டன் கோர்மா",
                69000,
                FoodType.NON_VEG,
                20,
                False,
            ),
            (
                cat_fd3,
                "Shahi Tukda Gold",
                "ஷாஃபி துக்டா",
                "Crispy fried brioche soaked in saffron rabri with edible gold foil",
                "குங்குமப்பூ பாலேட்டில் ஊறவைக்கப்பட்ட மொறுமொறுப்பான இனிப்பு ரொட்டி",
                29000,
                FoodType.VEG,
                10,
                True,
            ),
        ]
        for cat, name, name_ta, desc, desc_ta, price, food, prep, best in fine_dining_items:
            m_itm, created = MenuItem.objects.get_or_create(
                tenant=t7,
                category=cat,
                name=name,
                defaults={
                    "name_ta": name_ta,
                    "description": desc,
                    "description_ta": desc_ta,
                    "base_price_paise": price,
                    "food_type": food,
                    "prep_minutes": prep,
                    "is_bestseller": best,
                },
            )
            if not created and not m_itm.description_ta:
                m_itm.description_ta = desc_ta
                m_itm.save(update_fields=["description_ta"])
            _attach_image_if_missing(t7, m_itm, food)

    def _seed_orders(self, t1, b1, t3, b3):
        from apps.orders.models import CourseType, Order, OrderItem, OrderStatus, OrderWorkflow
        from apps.venues.models import DiningTable, TableSession, TableStatus

        # Seed Spice Garden (t3) Dine-in Orders
        set_current_tenant(t3)
        t1_tbl = DiningTable.objects.filter(tenant=t3, branch=b3, label="T1").first()
        if t1_tbl:
            s1, _ = TableSession.objects.get_or_create(
                tenant=t3,
                branch=b3,
                table=t1_tbl,
                status="OPEN",
                defaults={"session_code": "SG-T1-DEMO", "guest_count": 4},
            )
            t1_tbl.status = TableStatus.OCCUPIED
            t1_tbl.save(update_fields=["status"])

            if not Order.objects.filter(table_session=s1).exists():
                butter_chick = MenuItem.objects.filter(
                    tenant=t3, name="Butter Chicken Royal"
                ).first()
                kebab = MenuItem.objects.filter(tenant=t3, name="Murgh Malai Kebab").first()
                if butter_chick and kebab:
                    o1 = Order.objects.create(
                        tenant=t3,
                        branch=b3,
                        table_session=s1,
                        order_workflow=OrderWorkflow.TABLE_SERVICE,
                        status=OrderStatus.PLACED,
                        notes="Table 1: Please make the gravy extra rich.",
                    )
                    OrderItem.objects.create(
                        order=o1,
                        menu_item=butter_chick,
                        item_name=butter_chick.name,
                        quantity=2,
                        unit_price_paise=butter_chick.base_price_paise,
                        subtotal_paise=butter_chick.base_price_paise * 2,
                        course=CourseType.MAIN,
                        station="MAIN_KITCHEN",
                        is_fired=True,
                        status="COOKING",
                    )
                    OrderItem.objects.create(
                        order=o1,
                        menu_item=kebab,
                        item_name=kebab.name,
                        quantity=1,
                        unit_price_paise=kebab.base_price_paise,
                        subtotal_paise=kebab.base_price_paise,
                        course=CourseType.STARTER,
                        station="TANDOOR",
                        is_fired=True,
                        status="COOKING",
                    )

        t2_tbl = DiningTable.objects.filter(tenant=t3, branch=b3, label="T2").first()
        if t2_tbl:
            s2, _ = TableSession.objects.get_or_create(
                tenant=t3,
                branch=b3,
                table=t2_tbl,
                status="OPEN",
                defaults={"session_code": "SG-T2-DEMO", "guest_count": 2},
            )
            t2_tbl.status = TableStatus.OCCUPIED
            t2_tbl.save(update_fields=["status"])

            if not Order.objects.filter(table_session=s2).exists():
                paneer = MenuItem.objects.filter(tenant=t3, name="Paneer Tikka Angare").first()
                dal = MenuItem.objects.filter(tenant=t3, name="Dal Makhani Heritage").first()
                if paneer and dal:
                    o2 = Order.objects.create(
                        tenant=t3,
                        branch=b3,
                        table_session=s2,
                        order_workflow=OrderWorkflow.TABLE_SERVICE,
                        status=OrderStatus.PREPARING,
                        notes="Less spicy for dal",
                    )
                    OrderItem.objects.create(
                        order=o2,
                        menu_item=paneer,
                        item_name=paneer.name,
                        quantity=1,
                        unit_price_paise=paneer.base_price_paise,
                        subtotal_paise=paneer.base_price_paise,
                        course=CourseType.STARTER,
                        station="TANDOOR",
                        is_fired=True,
                        status="COOKING",
                    )
                    OrderItem.objects.create(
                        order=o2,
                        menu_item=dal,
                        item_name=dal.name,
                        quantity=1,
                        unit_price_paise=dal.base_price_paise,
                        subtotal_paise=dal.base_price_paise,
                        course=CourseType.MAIN,
                        station="MAIN_KITCHEN",
                        is_fired=True,
                        status="COOKING",
                    )

        # Seed Chai Corner (t1) Counter Token Order
        set_current_tenant(t1)
        if not Order.objects.filter(tenant=t1, token_number=101).exists():
            chai = MenuItem.objects.filter(tenant=t1, name="Masala Chai").first()
            if chai:
                o_tok = Order.objects.create(
                    tenant=t1,
                    branch=b1,
                    order_workflow=OrderWorkflow.COUNTER_TOKEN,
                    token_number=101,
                    status=OrderStatus.PREPARING,
                    notes="Counter token order: 2x hot cutting chai",
                )
                OrderItem.objects.create(
                    order=o_tok,
                    menu_item=chai,
                    item_name=chai.name,
                    quantity=2,
                    unit_price_paise=chai.base_price_paise,
                    subtotal_paise=chai.base_price_paise * 2,
                    course=CourseType.BEVERAGE,
                    station="CHAI_BAR",
                    is_fired=True,
                    status="COOKING",
                )
        set_current_tenant(None)
        from apps.inventory.seed_data import seed_inventory_for_all_venues

        seed_inventory_for_all_venues()
