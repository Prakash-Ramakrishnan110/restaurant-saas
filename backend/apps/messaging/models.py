from __future__ import annotations

import uuid
from datetime import timedelta
from decimal import Decimal

from django.core.validators import RegexValidator
from django.db import models
from django.utils import timezone

from apps.core.models import TenantOwnedModel, TimeStampedModel, UUIDModel

BRANCH_CODE_VALIDATOR = RegexValidator(
    regex=r"^[A-Za-z0-9]{3,12}$",
    message="Branch WhatsApp code must be 3 to 12 alphanumeric characters.",
)


class BranchWhatsAppConfig(TenantOwnedModel):
    """Per-branch configuration, abuse limits, and message budget for WhatsApp ordering."""

    branch = models.OneToOneField(
        "tenants.Branch",
        on_delete=models.CASCADE,
        related_name="whatsapp_config",
    )
    code = models.CharField(
        max_length=12,
        unique=True,
        db_index=True,
        validators=[BRANCH_CODE_VALIDATOR],
    )
    is_enabled = models.BooleanField(default=False, db_index=True)

    # Order acceptance controls
    auto_accept = models.BooleanField(default=False)
    auto_accept_cap_paise = models.PositiveIntegerField(default=150000)
    accept_reminder_minutes = models.PositiveSmallIntegerField(default=5)

    # Abuse & fulfillment controls
    min_order_paise = models.PositiveIntegerField(default=0)
    first_order_cash_cap_paise = models.PositiveIntegerField(default=100000)
    max_open_orders_per_customer = models.PositiveSmallIntegerField(default=3)
    max_orders_per_day = models.PositiveSmallIntegerField(default=5)
    allow_cod = models.BooleanField(default=True)
    delivery_enabled = models.BooleanField(default=True)
    takeaway_enabled = models.BooleanField(default=True)
    delivery_fee_paise = models.PositiveIntegerField(default=0)

    # Geo fence / area allowlist
    delivery_radius_km = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("5.00"),
    )
    branch_lat = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    branch_lng = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    allowed_delivery_areas = models.JSONField(default=list, blank=True)

    # Message budget & per-event toggles
    monthly_message_cap = models.PositiveIntegerField(default=1000)
    send_confirmed_msg = models.BooleanField(default=True)
    send_out_for_delivery_msg = models.BooleanField(default=True)
    send_ready_for_pickup_msg = models.BooleanField(default=True)
    send_delivered_receipt_msg = models.BooleanField(default=True)
    send_rejected_msg = models.BooleanField(default=True)

    # PII retention
    retention_days = models.PositiveSmallIntegerField(default=90)

    class Meta:
        ordering = ["code"]

    def save(self, *args, **kwargs) -> None:
        self.code = (self.code or "").strip().upper()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"WA Config {self.code} ({self.branch.name})"


class CustomerProfile(TenantOwnedModel):
    """PII-encrypted WhatsApp customer profile indexed by keyed phone HMAC."""

    phone_hmac = models.CharField(max_length=64, db_index=True)
    phone_encrypted = models.TextField(blank=True, default="")
    saved_address_encrypted = models.TextField(blank=True, default="")
    saved_landmark_encrypted = models.TextField(blank=True, default="")
    display_name = models.CharField(max_length=64, blank=True, default="")
    preferred_language = models.CharField(
        max_length=4,
        choices=[("EN", "English"), ("TA", "Tamil")],
        default="EN",
    )

    opted_out = models.BooleanField(default=False, db_index=True)
    opted_out_at = models.DateTimeField(null=True, blank=True)
    last_inbound_at = models.DateTimeField(null=True, blank=True, db_index=True)

    is_blocked = models.BooleanField(default=False, db_index=True)
    blocked_reason = models.CharField(max_length=120, blank=True, default="")

    is_anonymized = models.BooleanField(default=False, db_index=True)
    anonymized_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "phone_hmac"],
                name="unique_tenant_wa_customer_hmac",
            )
        ]

    def has_active_24h_window(self, now=None) -> bool:
        if not self.last_inbound_at:
            return False
        ref = now or timezone.now()
        return (ref - self.last_inbound_at) < timedelta(hours=24)

    def __str__(self) -> str:
        return f"WACustomer {self.phone_hmac[:8]} (tenant={self.tenant_id})"


class MenuSession(TenantOwnedModel):
    """Opaque 128-bit session token locked to (tenant, branch, customer_profile) with 2h TTL."""

    branch = models.ForeignKey(
        "tenants.Branch",
        on_delete=models.CASCADE,
        related_name="wa_menu_sessions",
    )
    customer_profile = models.ForeignKey(
        CustomerProfile,
        on_delete=models.CASCADE,
        related_name="menu_sessions",
    )
    token = models.CharField(max_length=64, unique=True, db_index=True)
    expires_at = models.DateTimeField(db_index=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    last_used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def is_valid(self, now=None) -> bool:
        ref = now or timezone.now()
        return self.revoked_at is None and self.expires_at > ref

    def __str__(self) -> str:
        return f"MenuSession {str(self.id)[:8]} ({self.branch.name})"


class InboundWebhookEvent(models.Model):
    """Platform-level idempotency ledger for Meta WhatsApp webhooks (zero PII stored)."""

    class EventStatus(models.TextChoices):
        RECEIVED = "RECEIVED", "Received"
        PROCESSED = "PROCESSED", "Processed"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    wa_message_id = models.CharField(max_length=128, unique=True)
    message_type = models.CharField(max_length=32, default="text")
    status = models.CharField(
        max_length=24,
        choices=EventStatus.choices,
        default=EventStatus.RECEIVED,
    )
    received_at = models.DateTimeField(auto_now_add=True, db_index=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    error_code = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        ordering = ["-received_at"]

    def __str__(self) -> str:
        return f"WebhookEvent {self.wa_message_id[:16]} ({self.status})"


class MessageLog(TenantOwnedModel):
    """PII-free outbound WhatsApp message & status audit ledger per branch."""

    class EventType(models.TextChoices):
        MENU_LINK = "MENU_LINK", "Menu Link"
        GENERIC_PROMPT = "GENERIC_PROMPT", "Generic Code Prompt"
        UNSUPPORTED_REPLY = "UNSUPPORTED_REPLY", "Unsupported Type Reply"
        OPT_OUT_ACK = "OPT_OUT_ACK", "Opt-Out Ack"
        OPT_IN_ACK = "OPT_IN_ACK", "Opt-In Ack"
        ORDER_CONFIRMED = "ORDER_CONFIRMED", "Order Confirmed"
        OUT_FOR_DELIVERY = "OUT_FOR_DELIVERY", "Out For Delivery"
        READY_FOR_PICKUP = "READY_FOR_PICKUP", "Ready For Pickup"
        DELIVERED_RECEIPT = "DELIVERED_RECEIPT", "Delivered Receipt"
        ORDER_REJECTED = "ORDER_REJECTED", "Order Rejected"

    class DeliveryState(models.TextChoices):
        QUEUED = "QUEUED", "Queued"
        SENT = "SENT", "Sent"
        DELIVERED = "DELIVERED", "Delivered"
        READ = "READ", "Read"
        FAILED = "FAILED", "Failed"
        SKIPPED_WINDOW = "SKIPPED_WINDOW", "Skipped (24h Window Expired)"
        SKIPPED_OPT_OUT = "SKIPPED_OPT_OUT", "Skipped (Opted Out)"
        SKIPPED_CAP = "SKIPPED_CAP", "Skipped (Monthly Cap)"
        SKIPPED_DISABLED = "SKIPPED_DISABLED", "Skipped (Event Disabled)"
        SKIPPED_BUDGET = "SKIPPED_BUDGET", "Skipped (Order Budget)"

    branch = models.ForeignKey(
        "tenants.Branch",
        on_delete=models.CASCADE,
        related_name="wa_message_logs",
    )
    customer_profile = models.ForeignKey(
        CustomerProfile,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="message_logs",
    )
    order = models.ForeignKey(
        "orders.Order",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="wa_message_logs",
    )
    direction = models.CharField(max_length=16, default="OUTBOUND")
    event_type = models.CharField(
        max_length=32,
        choices=EventType.choices,
        db_index=True,
    )
    template_name = models.CharField(max_length=80, blank=True, default="")
    wa_message_id = models.CharField(max_length=128, blank=True, default="", db_index=True)
    status = models.CharField(
        max_length=24,
        choices=DeliveryState.choices,
        default=DeliveryState.QUEUED,
        db_index=True,
    )
    error_code = models.CharField(max_length=64, blank=True, default="")
    sent_at = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["branch", "event_type", "created_at"]),
            models.Index(fields=["order", "event_type"]),
        ]

    def __str__(self) -> str:
        return f"MessageLog {self.event_type} ({self.status})"


class PlatformWhatsAppMetric(UUIDModel, TimeStampedModel):
    """PII-free platform heartbeat metrics (e.g. last webhook received timestamp)."""

    key = models.CharField(max_length=48, unique=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    counter = models.PositiveBigIntegerField(default=0)
