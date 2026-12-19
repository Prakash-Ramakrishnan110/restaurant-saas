from typing import Any

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models

from apps.core.models import TimeStampedModel, UUIDModel


class UserManager(BaseUserManager["User"]):
    """Custom manager for User model where email is the unique identifier."""

    def create_user(self, email: str, password: str | None = None, **extra_fields: Any) -> "User":
        if not email:
            raise ValueError("The Email field must be set.")
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(
        self, email: str, password: str | None = None, **extra_fields: Any
    ) -> "User":
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_platform_admin", True)
        extra_fields.setdefault("is_active", True)

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        if extra_fields.get("is_platform_admin") is not True:
            raise ValueError("Superuser must have is_platform_admin=True.")

        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin, UUIDModel, TimeStampedModel):
    """Custom user entity supporting platform administrators and restaurant staff."""

    email = models.EmailField(unique=True, db_index=True)
    full_name = models.CharField(max_length=255)
    phone = models.CharField(max_length=32, blank=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    is_platform_admin = models.BooleanField(default=False, db_index=True)
    must_change_password = models.BooleanField(default=False)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        ordering = ["email"]
        verbose_name = "User"
        verbose_name_plural = "Users"

    def __str__(self) -> str:
        return f"{self.email} ({self.full_name})"


class Membership(UUIDModel, TimeStampedModel):
    """Links a User to a Tenant with a specific Role and optional branch restrictions.

    An empty branches relation signifies tenant-wide access across all branches.
    """

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="memberships",
        db_index=True,
    )
    tenant = models.ForeignKey(
        "tenants.Tenant",
        on_delete=models.PROTECT,
        related_name="memberships",
        db_index=True,
    )
    role = models.CharField(max_length=32, db_index=True)
    branches = models.ManyToManyField(
        "tenants.Branch",
        blank=True,
        related_name="memberships",
    )
    is_active = models.BooleanField(default=True)
    shift_label = models.CharField(max_length=32, blank=True, default="FULL_DAY")
    job_title = models.CharField(max_length=80, blank=True, default="")
    monthly_salary_paise = models.BigIntegerField(default=0)
    wage_type = models.CharField(max_length=16, default="MONTHLY")

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user", "tenant"],
                name="unique_user_tenant_membership",
            )
        ]
        indexes = [
            models.Index(fields=["tenant", "user", "is_active"]),
        ]

    def __str__(self) -> str:
        return f"{self.user.email} -> {self.tenant.name} [{self.role}]"


class StaffDevice(UUIDModel, TimeStampedModel):
    """Registered native mobile device for a staff user (Keystore session & push target)."""

    class Platform(models.TextChoices):
        ANDROID = "ANDROID", "Android"

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="staff_devices",
        db_index=True,
    )
    device_id = models.CharField(max_length=128, db_index=True)
    platform = models.CharField(
        max_length=16,
        choices=Platform.choices,
        default=Platform.ANDROID,
    )
    device_name = models.CharField(max_length=120, blank=True, default="")
    app_version = models.CharField(max_length=32, blank=True, default="")
    push_token = models.CharField(max_length=512, null=True, blank=True)
    push_enabled = models.BooleanField(default=True)
    current_refresh_jti = models.CharField(max_length=64, blank=True, default="", db_index=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True, db_index=True)
    revoked_reason = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-last_seen_at", "-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "device_id"],
                name="unique_staff_device_per_user",
            )
        ]

    def __str__(self) -> str:
        return f"{self.user.email} [{self.platform}:{self.device_id[:8]}]"


class WebPushSubscription(UUIDModel, TimeStampedModel):
    """Browser Web Push subscription for staff PWA/Chrome background notifications."""

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="web_push_subscriptions",
        db_index=True,
    )
    endpoint = models.URLField(max_length=1000, unique=True)
    p256dh = models.CharField(max_length=255)
    auth = models.CharField(max_length=255)
    user_agent = models.CharField(max_length=255, blank=True, default="")
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self) -> str:
        return f"WebPush({self.user.email})"


class StaffAttendance(UUIDModel, TimeStampedModel):
    """Daily attendance entry for a restaurant staff member."""

    class AttendanceStatus(models.TextChoices):
        PRESENT = "PRESENT", "Present"
        HALF_DAY = "HALF_DAY", "Half Day"
        ABSENT = "ABSENT", "Absent"
        LEAVE = "LEAVE", "Leave"

    tenant = models.ForeignKey(
        "tenants.Tenant",
        on_delete=models.CASCADE,
        related_name="staff_attendance",
        db_index=True,
    )
    membership = models.ForeignKey(
        Membership,
        on_delete=models.CASCADE,
        related_name="attendance_records",
        db_index=True,
    )
    date = models.DateField(db_index=True)
    status = models.CharField(
        max_length=16,
        choices=AttendanceStatus.choices,
        default=AttendanceStatus.PRESENT,
    )
    notes = models.CharField(max_length=200, blank=True, default="")
    marked_by = models.ForeignKey(
        Membership,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="marked_attendance_records",
    )

    class Meta:
        ordering = ["-date", "membership_id"]
        constraints = [
            models.UniqueConstraint(
                fields=["membership", "date"],
                name="unique_staff_attendance_per_day",
            )
        ]


class StaffPayrollRecord(UUIDModel, TimeStampedModel):
    """Monthly payroll snapshot and payment status for a staff member."""

    tenant = models.ForeignKey(
        "tenants.Tenant",
        on_delete=models.CASCADE,
        related_name="staff_payroll_records",
        db_index=True,
    )
    membership = models.ForeignKey(
        Membership,
        on_delete=models.CASCADE,
        related_name="payroll_records",
        db_index=True,
    )
    month = models.CharField(max_length=7, db_index=True)
    days_present = models.PositiveIntegerField(default=0)
    half_days = models.PositiveIntegerField(default=0)
    absent_days = models.PositiveIntegerField(default=0)
    base_pay_paise = models.BigIntegerField(default=0)
    advance_deduction_paise = models.BigIntegerField(default=0)
    overtime_paise = models.BigIntegerField(default=0)
    bonus_paise = models.BigIntegerField(default=0)
    net_pay_paise = models.BigIntegerField(default=0)
    is_paid = models.BooleanField(default=False)
    payment_method = models.CharField(max_length=16, default="CASH")
    paid_at = models.DateTimeField(null=True, blank=True)
    salary_expense_id = models.UUIDField(null=True, blank=True)
    notes = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-month", "membership_id"]
        constraints = [
            models.UniqueConstraint(
                fields=["membership", "month"],
                name="unique_staff_payroll_per_month",
            )
        ]


class StaffAdvance(UUIDModel, TimeStampedModel):
    """Date-wise salary advance given to a staff member."""

    tenant = models.ForeignKey(
        "tenants.Tenant",
        on_delete=models.CASCADE,
        related_name="staff_advances",
        db_index=True,
    )
    membership = models.ForeignKey(
        Membership,
        on_delete=models.CASCADE,
        related_name="advances",
        db_index=True,
    )
    date = models.DateField(db_index=True)
    amount_paise = models.PositiveIntegerField()
    note = models.CharField(max_length=200, blank=True, default="")
    expense_id = models.UUIDField(null=True, blank=True)
    recorded_by = models.ForeignKey(
        Membership,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="recorded_staff_advances",
    )

    class Meta:
        ordering = ["-date", "-created_at"]
