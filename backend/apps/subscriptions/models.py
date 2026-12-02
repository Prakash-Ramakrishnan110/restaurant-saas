from django.db import models
from django.utils import timezone

from apps.core.models import TimeStampedModel, UUIDModel
from apps.subscriptions.constants import BillingCycle, SubscriptionStatus


class Plan(UUIDModel, TimeStampedModel):
    """SaaS subscription plan definition."""

    name = models.CharField(max_length=100)
    slug = models.SlugField(max_length=100, unique=True)
    price_paise = models.BigIntegerField(
        default=0,
        help_text="Monthly recurring price in integer paise (e.g. 299900 = ₹2,999.00)",
    )
    quarterly_discount_percent = models.PositiveSmallIntegerField(default=10)
    yearly_discount_percent = models.PositiveSmallIntegerField(default=20)
    is_custom = models.BooleanField(default=False)
    entitlements = models.JSONField(
        default=dict,
        blank=True,
        help_text="Plan feature flags and operational limits (e.g. max_tables, max_service_areas)",
    )
    is_active = models.BooleanField(default=True)

    def cycle_price_paise(self, cycle: str) -> int:
        monthly = max(0, int(self.price_paise or 0))
        if cycle == BillingCycle.QUARTERLY:
            disc = max(0, min(80, int(self.quarterly_discount_percent or 0)))
            return round(monthly * 3 * (100 - disc) / 100)
        if cycle == BillingCycle.YEARLY:
            disc = max(0, min(80, int(self.yearly_discount_percent or 0)))
            return round(monthly * 12 * (100 - disc) / 100)
        return monthly

    def __str__(self) -> str:
        return f"{self.name} ({self.slug})"


class Subscription(UUIDModel, TimeStampedModel):
    """Tenant subscription lifecycle tracking."""

    tenant = models.OneToOneField(
        "tenants.Tenant",
        on_delete=models.CASCADE,
        related_name="subscription",
    )
    plan = models.ForeignKey(
        Plan,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="subscriptions",
    )
    status = models.CharField(
        max_length=20,
        choices=SubscriptionStatus.choices,
        default=SubscriptionStatus.TRIAL,
        db_index=True,
    )
    billing_cycle = models.CharField(
        max_length=20,
        choices=BillingCycle.choices,
        default=BillingCycle.MONTHLY,
    )
    starts_at = models.DateTimeField(default=timezone.now)
    ends_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [
            models.Index(fields=["status"]),
        ]

    def __str__(self) -> str:
        return f"{self.tenant.name} -> {self.status}"


class PlanRequestStatus(models.TextChoices):
    PENDING = "PENDING", "Pending"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"


class PlanChangeRequest(UUIDModel, TimeStampedModel):
    """Tenant-submitted plan upgrade or renewal request awaiting Super Admin activation."""

    tenant = models.ForeignKey(
        "tenants.Tenant",
        on_delete=models.CASCADE,
        related_name="plan_change_requests",
    )
    requested_plan = models.ForeignKey(
        Plan,
        on_delete=models.CASCADE,
        related_name="change_requests",
    )
    billing_cycle = models.CharField(
        max_length=20,
        choices=BillingCycle.choices,
        default=BillingCycle.MONTHLY,
    )
    quoted_price_paise = models.BigIntegerField(default=0)
    note = models.TextField(blank=True, default="")
    status = models.CharField(
        max_length=20,
        choices=PlanRequestStatus.choices,
        default=PlanRequestStatus.PENDING,
        db_index=True,
    )
    requested_by = models.ForeignKey(
        "accounts.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="plan_requests_submitted",
    )
    reviewed_by = models.ForeignKey(
        "accounts.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="plan_requests_reviewed",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.tenant.name} -> {self.requested_plan.name} ({self.billing_cycle})"
