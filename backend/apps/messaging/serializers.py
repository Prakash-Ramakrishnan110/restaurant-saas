from __future__ import annotations

import re

from rest_framework import serializers

from apps.messaging.models import BranchWhatsAppConfig
from apps.orders.models import OrderWorkflow

_AREA_CLEAN_RE = re.compile(r"\s+")


class BranchWhatsAppConfigSerializer(serializers.ModelSerializer):
    """Serializer for branch WhatsApp Ordering settings & caps."""

    branch_id = serializers.UUIDField(source="branch.id", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    wa_me_link = serializers.SerializerMethodField()
    monthly_messages_sent = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = BranchWhatsAppConfig
        fields = (
            "id",
            "branch_id",
            "branch_name",
            "code",
            "is_enabled",
            "wa_me_link",
            "auto_accept",
            "auto_accept_cap_paise",
            "accept_reminder_minutes",
            "min_order_paise",
            "first_order_cash_cap_paise",
            "max_open_orders_per_customer",
            "max_orders_per_day",
            "allow_cod",
            "delivery_enabled",
            "takeaway_enabled",
            "delivery_fee_paise",
            "delivery_radius_km",
            "branch_lat",
            "branch_lng",
            "allowed_delivery_areas",
            "monthly_message_cap",
            "monthly_messages_sent",
            "send_confirmed_msg",
            "send_out_for_delivery_msg",
            "send_ready_for_pickup_msg",
            "send_delivered_receipt_msg",
            "send_rejected_msg",
            "retention_days",
        )
        read_only_fields = ("id", "branch_id", "branch_name", "wa_me_link", "monthly_messages_sent")

    def get_wa_me_link(self, obj: BranchWhatsAppConfig) -> str:
        from django.conf import settings

        display_num = "".join(
            ch for ch in str(getattr(settings, "WA_DISPLAY_NUMBER", "") or "") if ch.isdigit()
        )
        if not display_num or not obj.code:
            return ""
        return f"https://wa.me/{display_num}?text=ORDER%20{obj.code.upper()}"

    def validate_code(self, value: str) -> str:
        clean = (value or "").strip().upper()
        if not re.match(r"^[A-Z0-9]{3,12}$", clean):
            raise serializers.ValidationError("Code must be 3 to 12 alphanumeric characters.")
        return clean

    def validate_allowed_delivery_areas(self, value: object) -> list[str]:
        if value is None:
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError("Allowed delivery areas must be a list of names.")
        cleaned: list[str] = []
        for entry in value[:50]:
            text = _AREA_CLEAN_RE.sub(" ", str(entry or "")).strip()
            if text:
                cleaned.append(text[:80])
        return cleaned


class WhatsAppCustomerSummarySerializer(serializers.Serializer):
    """PII-safe customer summary for manager blocklist & retention actions."""

    id = serializers.UUIDField()
    display_name = serializers.CharField()
    phone_hash_short = serializers.CharField()
    is_blocked = serializers.BooleanField()
    blocked_reason = serializers.CharField()
    opted_out = serializers.BooleanField()
    is_anonymized = serializers.BooleanField()
    orders_count = serializers.IntegerField()


class CustomerBlockToggleSerializer(serializers.Serializer):
    is_blocked = serializers.BooleanField()
    blocked_reason = serializers.CharField(required=False, allow_blank=True, max_length=120)


class WhatsAppOrderItemInputSerializer(serializers.Serializer):
    menu_item_id = serializers.UUIDField()
    variant_id = serializers.UUIDField(required=False, allow_null=True)
    option_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        default=list,
    )
    quantity = serializers.IntegerField(min_value=1, max_value=20, default=1)
    special_instructions = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=200,
    )


class WhatsAppOrderCreateSerializer(serializers.Serializer):
    branch_id = serializers.UUIDField(required=False, allow_null=True)
    order_workflow = serializers.ChoiceField(
        choices=[OrderWorkflow.DELIVERY, OrderWorkflow.TAKEAWAY]
    )
    payment_method = serializers.ChoiceField(choices=["CASH", "UPI"])
    items = serializers.ListField(
        child=WhatsAppOrderItemInputSerializer(),
        min_length=1,
        max_length=30,
    )
    guest_label = serializers.CharField(required=False, allow_blank=True, max_length=20)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=300)
    delivery_address = serializers.CharField(required=False, allow_blank=True, max_length=400)
    delivery_landmark = serializers.CharField(required=False, allow_blank=True, max_length=200)
    delivery_area = serializers.CharField(required=False, allow_blank=True, max_length=120)
    delivery_lat = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )
    delivery_lng = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )
    idempotency_key = serializers.CharField(required=False, allow_blank=True, max_length=128)


class PublicWhatsAppSessionMenuSerializer(serializers.Serializer):
    display_name = serializers.CharField()
    logo_url = serializers.CharField()
    branch_id = serializers.UUIDField()
    branch_name = serializers.CharField()
    branch_code = serializers.CharField()
    expires_at = serializers.CharField()
    delivery_enabled = serializers.BooleanField()
    takeaway_enabled = serializers.BooleanField()
    allow_cod = serializers.BooleanField()
    delivery_fee_paise = serializers.IntegerField()
    min_order_paise = serializers.IntegerField()
    first_order_cash_cap_paise = serializers.IntegerField()
    delivery_radius_km = serializers.CharField()
    allowed_delivery_areas = serializers.ListField(child=serializers.CharField())
    branch_upi_id = serializers.CharField()
    require_upi_reference = serializers.BooleanField()
    categories = serializers.ListField(child=serializers.DictField())


class PublicWhatsAppOrderCreateResponseSerializer(serializers.Serializer):
    order_id = serializers.UUIDField()
    order_number = serializers.CharField()
    tracking_token = serializers.CharField()
    tracking_url = serializers.CharField()
    status = serializers.CharField()
    order_workflow = serializers.CharField()
    payment_status = serializers.CharField()
    delivery_fee_paise = serializers.IntegerField()
    total_paise = serializers.IntegerField()
    upi_qr_uri = serializers.CharField(allow_blank=True)


class PublicWhatsAppTrackResponseSerializer(serializers.Serializer):
    display_name = serializers.CharField()
    logo_url = serializers.CharField()
    branch_name = serializers.CharField()
    order_number = serializers.CharField()
    order_workflow = serializers.CharField()
    status = serializers.CharField()
    delivery_status = serializers.CharField()
    payment_status = serializers.CharField()
    rejected_reason = serializers.CharField()
    rider_first_name = serializers.CharField()
    delivery_fee_paise = serializers.IntegerField()
    total_paise = serializers.IntegerField()
    show_bill = serializers.BooleanField()
    upi_qr_uri = serializers.CharField(allow_blank=True)
    placed_at = serializers.CharField(allow_null=True)
    out_for_delivery_at = serializers.CharField(allow_null=True)
    delivered_at = serializers.CharField(allow_null=True)
    completed_at = serializers.CharField(allow_null=True)
    cancelled_at = serializers.CharField(allow_null=True)
    items = serializers.ListField(child=serializers.DictField())


class PublicWhatsAppReceiptResponseSerializer(serializers.Serializer):
    demo_notice = serializers.CharField()
    display_name = serializers.CharField()
    logo_url = serializers.CharField()
    branch_name = serializers.CharField()
    order_number = serializers.CharField()
    invoice_number = serializers.CharField()
    payment_status = serializers.CharField()
    payment_method = serializers.CharField()
    settled_at = serializers.CharField(allow_null=True)
    subtotal_paise = serializers.IntegerField()
    delivery_fee_paise = serializers.IntegerField()
    discount_paise = serializers.IntegerField()
    total_paise = serializers.IntegerField()
    items = serializers.ListField(child=serializers.DictField())


class PlatformWhatsAppHealthSerializer(serializers.Serializer):
    backend = serializers.CharField()
    env_checks = serializers.DictField(child=serializers.BooleanField())
    webhook_last_received_at = serializers.CharField(allow_null=True)
    outbound_24h = serializers.DictField(child=serializers.IntegerField())
    active_branches_count = serializers.IntegerField()
