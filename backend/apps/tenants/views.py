import logging
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.db import models
from django.http import Http404
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ViewSet

from apps.accounts.models import Membership
from apps.core.context import get_current_tenant
from apps.core.pagination import StandardResultsSetPagination
from apps.rbac.constants import Permission, Role
from apps.rbac.permissions import (
    HasTenantPermission,
    IsOwnerOrBranchManager,
    IsPlatformAdmin,
    verify_tenant_and_branch_access,
)
from apps.tenants.models import (
    Branch,
    BusinessSettings,
    DemoLead,
    PlatformAnnouncement,
    SupportTicket,
    Tenant,
)
from apps.tenants.serializers import (
    BranchCreateUpdateSerializer,
    BranchSerializer,
    BusinessLogoResponseSerializer,
    BusinessProfileSerializer,
    DemoLeadAdminSerializer,
    OnboardingStatusSerializer,
    PlatformAnnouncementSerializer,
    PlatformCustomerCreateSerializer,
    PublicDemoLeadCreateSerializer,
    SupportTicketSerializer,
    TenantCreateSerializer,
    TenantDetailSerializer,
    TenantSerializer,
)
from apps.tenants.services import (
    activate_tenant,
    create_branch,
    create_tenant_with_defaults,
    delete_branch,
    delete_business_logo,
    get_onboarding_status,
    reset_owner_passwords,
    suspend_tenant,
    update_branch,
    update_business_profile,
    upload_business_logo,
)


class TenantViewSet(ViewSet):
    """Platform administrator endpoints to manage tenants and provisioning."""

    serializer_class = TenantSerializer
    permission_classes = [IsPlatformAdmin]
    pagination_class = StandardResultsSetPagination

    def list(self, request: Request) -> Response:
        queryset = (
            Tenant.objects.all()
            .select_related("business_settings", "subscription")
            .order_by("-created_at")
        )
        status_filter = request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter.upper())

        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request)
        serializer = TenantSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def create(self, request: Request) -> Response:
        serializer = TenantCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        tenant, owner_user, _ = create_tenant_with_defaults(
            name=serializer.validated_data["name"],
            slug=serializer.validated_data.get("slug"),
            business_type=serializer.validated_data.get(
                "business_type", Tenant.BusinessType.RESTAURANT
            ),
            email=serializer.validated_data.get("email", ""),
            phone=serializer.validated_data.get("phone", ""),
            address=serializer.validated_data.get("address", ""),
            timezone=serializer.validated_data.get("timezone", "Asia/Kolkata"),
            currency=serializer.validated_data.get("currency", "INR"),
            owner_email=serializer.validated_data["owner_email"],
            owner_full_name=serializer.validated_data["owner_full_name"],
            owner_password=serializer.validated_data.get("owner_password", ""),
            actor=request.user,
            request=request,
        )

        data = dict(TenantSerializer(tenant).data)
        temp_password = getattr(owner_user, "temporary_password", "")
        if temp_password:
            data["owner_temporary_password"] = temp_password
        return Response(data, status=status.HTTP_201_CREATED)

    def retrieve(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.select_related("business_settings", "subscription").get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None
        return Response(TenantDetailSerializer(tenant).data)

    @extend_schema(request=None, responses={200: OpenApiTypes.OBJECT})
    @action(detail=True, methods=["post"], url_path="reset-owner-password")
    def reset_owner_password(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None
        reason = request.data.get("reason", "").strip() or "Operator initiated password reset"
        owners = reset_owner_passwords(tenant, actor=request.user, request=request)
        from apps.audit.models import AuditLog

        AuditLog.objects.create(
            tenant=tenant,
            actor=request.user,
            action="tenant.reset_password",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            after_state={"owners_count": len(owners), "reason": reason},
        )
        temp_pwd = owners[0]["temporary_password"] if owners else ""
        owner_email = owners[0]["email"] if owners else ""
        return Response(
            {"owners": owners, "temporary_password": temp_pwd, "owner_email": owner_email}
        )

    @action(detail=True, methods=["post"])
    def suspend(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None

        reason = request.data.get("reason", "").strip() or "Administrative suspension"
        updated_tenant = suspend_tenant(tenant, actor=request.user, request=request)
        from apps.audit.models import AuditLog

        AuditLog.objects.create(
            tenant=tenant,
            actor=request.user,
            action="tenant.suspend",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            after_state={"status": Tenant.Status.SUSPENDED, "reason": reason},
        )
        return Response(TenantSerializer(updated_tenant).data)

    @action(detail=True, methods=["post"])
    def activate(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None

        reason = request.data.get("reason", "").strip() or "Administrative reactivation"
        updated_tenant = activate_tenant(tenant, actor=request.user, request=request)
        from apps.audit.models import AuditLog

        AuditLog.objects.create(
            tenant=tenant,
            actor=request.user,
            action="tenant.reactivate",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            after_state={"status": Tenant.Status.ACTIVE, "reason": reason},
        )
        return Response(TenantSerializer(updated_tenant).data)

    def destroy(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None

        from django.apps import apps as django_apps
        from django.db import connection, transaction
        from django.db.models.deletion import ProtectedError

        from apps.audit.models import AuditLog
        from apps.core.context import set_current_tenant
        from apps.inventory.models import StockMovement

        logger = logging.getLogger("apps.tenants.views")

        def _delete_with_protected(obj_or_qs, depth: int = 0) -> None:
            if depth > 25:
                raise RuntimeError(
                    "Exceeded maximum recursion depth while deleting tenant objects."
                )
            for _ in range(30):
                try:
                    obj_or_qs.delete()
                    return
                except ProtectedError as exc:
                    by_model: dict[Any, list[Any]] = {}
                    for rel_obj in exc.protected_objects:
                        by_model.setdefault(type(rel_obj), []).append(rel_obj.pk)
                    deleted_any = False
                    for model_cls, pks in by_model.items():
                        mgr: Any = (
                            getattr(model_cls, "unscoped", None)
                            or getattr(model_cls, "all_objects", None)
                            or model_cls._default_manager
                        )
                        try:
                            mgr.filter(pk__in=pks).delete()
                            deleted_any = True
                        except ProtectedError:
                            continue
                    if not deleted_any:
                        first_cls, first_pks = next(iter(by_model.items()))
                        first_mgr: Any = (
                            getattr(first_cls, "unscoped", None)
                            or getattr(first_cls, "all_objects", None)
                            or first_cls._default_manager
                        )
                        _delete_with_protected(first_mgr.filter(pk__in=first_pks), depth + 1)
            raise RuntimeError("Could not resolve protected foreign keys during tenant deletion.")

        tenant_id_str = str(tenant.id)
        tenant_name = tenant.name
        set_current_tenant(tenant)
        try:
            with transaction.atomic():
                # Preserve immutable AuditLog records by detaching nullable tenant_id before deletion;
                # remove append-only StockMovement ledger rows belonging to the deleted tenant.
                with connection.cursor() as cursor:
                    cursor.execute(
                        f"UPDATE {AuditLog._meta.db_table} SET tenant_id = NULL WHERE tenant_id = %s",
                        [tenant_id_str],
                    )
                    cursor.execute(
                        f"DELETE FROM {StockMovement._meta.db_table} WHERE tenant_id = %s",
                        [tenant_id_str],
                    )

                # Clean up any orphaned legacy DB tables (removed apps like messaging_branchwhatsappconfig)
                # that still hold FK constraints to tenants_tenant or tenants_branch.
                if connection.vendor == "postgresql":
                    known_tables = {m._meta.db_table for m in django_apps.get_models()}
                    branch_ids = [
                        str(bid)
                        for bid in Branch.unscoped.filter(tenant=tenant).values_list(
                            "id", flat=True
                        )
                    ]
                    with connection.cursor() as cursor:
                        cursor.execute(
                            """
                            SELECT DISTINCT tc.table_name, kcu.column_name, ccu.table_name AS ref_table
                            FROM information_schema.table_constraints AS tc
                            JOIN information_schema.key_column_usage AS kcu
                              ON tc.constraint_name = kcu.constraint_name
                              AND tc.table_schema = kcu.table_schema
                            JOIN information_schema.constraint_column_usage AS ccu
                              ON ccu.constraint_name = tc.constraint_name
                              AND ccu.table_schema = tc.table_schema
                            WHERE tc.constraint_type = 'FOREIGN KEY'
                              AND tc.table_schema = 'public'
                              AND ccu.table_name IN ('tenants_tenant', 'tenants_branch')
                            """
                        )
                        orphaned_fks = [
                            (tbl, col, ref_tbl)
                            for tbl, col, ref_tbl in cursor.fetchall()
                            if tbl not in known_tables
                        ]
                        for tbl, col, ref_tbl in orphaned_fks:
                            if ref_tbl == "tenants_tenant":
                                cursor.execute(
                                    f'DELETE FROM "{tbl}" WHERE "{col}" = %s',
                                    [tenant_id_str],
                                )
                            elif ref_tbl == "tenants_branch" and branch_ids:
                                placeholders = ", ".join(["%s"] * len(branch_ids))
                                cursor.execute(
                                    f'DELETE FROM "{tbl}" WHERE "{col}" IN ({placeholders})',
                                    branch_ids,
                                )

                # Bottom-up cleanup of all tenant-owned models so deep PROTECT chains never exhaust passes.
                tenant_models = [
                    m
                    for m in django_apps.get_models()
                    if m not in (Tenant, AuditLog, StockMovement)
                    and any(f.name == "tenant" and f.is_relation for f in m._meta.fields)
                ]
                pending = list(tenant_models)
                for _ in range(15):
                    if not pending:
                        break
                    still_protected: list[Any] = []
                    progressed = False
                    for model_cls in pending:
                        mgr = (
                            getattr(model_cls, "unscoped", None)
                            or getattr(model_cls, "all_objects", None)
                            or model_cls._default_manager
                        )
                        qs = mgr.filter(tenant_id=tenant.id)
                        if not qs.exists():
                            progressed = True
                            continue
                        try:
                            qs.delete()
                            progressed = True
                        except ProtectedError:
                            still_protected.append(model_cls)
                    pending = still_protected
                    if not progressed:
                        break

                _delete_with_protected(tenant)
                AuditLog.objects.create(
                    tenant=None,
                    actor=request.user,
                    action="tenant.delete",
                    entity_type="Tenant",
                    entity_id=tenant_id_str,
                    before_state={"name": tenant_name},
                )
        except Exception as exc:
            logger.exception("Failed to delete tenant %s (%s)", tenant_name, tenant_id_str)
            return Response(
                {"detail": f"{type(exc).__name__}: {exc}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        finally:
            set_current_tenant(None)

        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="extend-trial")
    def extend_trial(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None

        reason = request.data.get("reason", "").strip()
        if not reason:
            return Response(
                {"reason": ["A reason is mandatory for extending trial."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            days = int(request.data.get("days", 14))
        except (ValueError, TypeError):
            days = 14

        from apps.subscriptions.models import Subscription, SubscriptionStatus

        sub = getattr(tenant, "subscription", None)
        if not sub:
            sub = Subscription.objects.create(tenant=tenant, status=SubscriptionStatus.TRIAL)
        now = timezone.now()
        current_end = sub.ends_at if (sub.ends_at and sub.ends_at > now) else now
        sub.ends_at = current_end + timedelta(days=days)
        sub.status = SubscriptionStatus.TRIAL
        sub.save(update_fields=["ends_at", "status", "updated_at"])

        from apps.audit.models import AuditLog

        AuditLog.objects.create(
            tenant=tenant,
            actor=request.user,
            action="tenant.extend_trial",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            after_state={"days": days, "new_ends_at": sub.ends_at.isoformat(), "reason": reason},
        )
        return Response(TenantDetailSerializer(tenant).data)

    @action(detail=True, methods=["post"], url_path="change-plan")
    def change_plan(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None

        reason = request.data.get("reason", "").strip()
        if not reason:
            return Response(
                {"reason": ["A reason is mandatory for changing plan."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        plan_slug = request.data.get("plan_slug", "").strip().lower()
        if plan_slug not in ("starter", "professional", "business", "enterprise"):
            return Response(
                {"plan_slug": ["Must be starter, professional, business, or enterprise."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.subscriptions.models import Plan, Subscription, SubscriptionStatus

        plan_defaults = {
            "starter": {
                "name": "Starter Plan",
                "price_paise": 149900,
                "entitlements": {"max_tables": 10, "max_branches": 1},
            },
            "professional": {
                "name": "Professional Plan",
                "price_paise": 499900,
                "entitlements": {"max_tables": 50, "max_branches": 5},
            },
            "business": {
                "name": "Business Plan",
                "price_paise": 999900,
                "entitlements": {"max_tables": 150, "max_branches": 15},
            },
            "enterprise": {
                "name": "Enterprise Plan",
                "price_paise": 2499900,
                "entitlements": {"max_tables": None, "max_branches": None},
            },
        }
        plan, _ = Plan.objects.get_or_create(slug=plan_slug, defaults=plan_defaults[plan_slug])
        sub = getattr(tenant, "subscription", None)
        if not sub:
            sub = Subscription.objects.create(
                tenant=tenant, plan=plan, status=SubscriptionStatus.ACTIVE
            )
        else:
            sub.plan = plan
            sub.save(update_fields=["plan", "updated_at"])

        from apps.audit.models import AuditLog

        AuditLog.objects.create(
            tenant=tenant,
            actor=request.user,
            action="tenant.change_plan",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            after_state={"plan_slug": plan_slug, "plan_name": plan.name, "reason": reason},
        )
        return Response(TenantDetailSerializer(tenant).data)

    @action(detail=True, methods=["post"], url_path="notes")
    def add_note(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Tenant not found.")
        try:
            tenant = Tenant.objects.get(pk=pk)
        except Tenant.DoesNotExist:
            raise Http404("Tenant not found.") from None

        note = request.data.get("note", "").strip()
        if not note:
            return Response(
                {"note": ["Note content cannot be empty."]}, status=status.HTTP_400_BAD_REQUEST
            )
        reason = request.data.get("reason", "Operator Note").strip()
        from apps.audit.models import AuditLog

        AuditLog.objects.create(
            tenant=tenant,
            actor=request.user,
            action="tenant.add_note",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            after_state={
                "note": note,
                "reason": reason,
                "author": getattr(request.user, "email", "system"),
            },
        )
        return Response({"message": "Note added successfully."}, status=status.HTTP_201_CREATED)


class BranchViewSet(ViewSet):
    """Branch management endpoints scoped to the active tenant."""

    serializer_class = BranchSerializer
    pagination_class = StandardResultsSetPagination

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [HasTenantPermission(Permission.BRANCH_VIEW)()]
        return [HasTenantPermission(Permission.BRANCH_MANAGE)()]

    def list(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=400,
            )

        queryset = Branch.objects.filter(tenant=tenant).order_by("name")

        # Branch scope restriction: Branch Manager only views assigned branches
        user_membership = getattr(request, "membership", None)
        if user_membership and user_membership.branches.exists():
            queryset = queryset.filter(id__in=user_membership.branches.values_list("id", flat=True))

        is_active = request.query_params.get("is_active")
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() in ("true", "1"))

        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request)
        serializer = BranchSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def create(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=400,
            )

        serializer = BranchCreateUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        branch = create_branch(
            tenant=tenant,
            name=serializer.validated_data["name"],
            address=serializer.validated_data.get("address", ""),
            phone=serializer.validated_data.get("phone", ""),
            venue_profile=serializer.validated_data.get("venue_profile") or None,
            operating_hours=serializer.validated_data.get("operating_hours", {}),
            actor=request.user,
            request=request,
        )

        return Response(BranchSerializer(branch).data, status=status.HTTP_201_CREATED)

    def retrieve(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Branch not found.")
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        try:
            # Query unscoped/direct to let object verification handle 404 security
            branch = Branch.unscoped.get(pk=pk)
        except Branch.DoesNotExist:
            raise Http404("Branch not found.") from None

        verify_tenant_and_branch_access(
            user=request.user,
            obj=branch,
            tenant=tenant,
            membership=getattr(request, "membership", None),
        )

        return Response(BranchSerializer(branch).data)

    def partial_update(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Branch not found.")
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        try:
            branch = Branch.unscoped.get(pk=pk)
        except Branch.DoesNotExist:
            raise Http404("Branch not found.") from None

        verify_tenant_and_branch_access(
            user=request.user,
            obj=branch,
            tenant=tenant,
            membership=getattr(request, "membership", None),
        )

        serializer = BranchCreateUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        updated_branch = update_branch(
            branch=branch,
            actor=request.user,
            request=request,
            **serializer.validated_data,
        )

        return Response(BranchSerializer(updated_branch).data)

    def destroy(self, request: Request, pk: str | None = None) -> Response:
        if not pk:
            raise Http404("Branch not found.")
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        try:
            branch = Branch.unscoped.get(pk=pk)
        except Branch.DoesNotExist:
            raise Http404("Branch not found.") from None

        verify_tenant_and_branch_access(
            user=request.user,
            obj=branch,
            tenant=tenant,
            membership=getattr(request, "membership", None),
        )

        if request.query_params.get("permanent", "").lower() in ("true", "1"):
            from django.db.models.deletion import ProtectedError

            if Branch.unscoped.filter(tenant=branch.tenant).count() <= 1:
                return Response(
                    {"detail": "Cannot delete your only branch."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            branch_id = str(branch.id)
            branch_name = branch.name
            try:
                from apps.venues.models import (
                    BranchCapabilities,
                    DiningTable,
                    QRCode,
                    Section,
                    ServiceArea,
                    TokenCounter,
                )

                QRCode.unscoped.filter(branch=branch).delete()
                DiningTable.unscoped.filter(branch=branch).delete()
                Section.unscoped.filter(branch=branch).delete()
                TokenCounter.unscoped.filter(branch=branch).delete()
                ServiceArea.unscoped.filter(branch=branch).delete()
                BranchCapabilities.unscoped.filter(branch=branch).delete()
                branch.delete()
            except ProtectedError:
                return Response(
                    {
                        "detail": "This branch has existing orders, bills, or staff records and cannot be permanently deleted. Deactivate it instead."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            from apps.audit.services import log_audit_event

            log_audit_event(
                action="branch.delete",
                entity_type="Branch",
                entity_id=branch_id,
                actor=request.user,
                tenant=tenant,
                before_state={"name": branch_name},
                request=request,
            )
            return Response(status=status.HTTP_204_NO_CONTENT)

        delete_branch(branch, actor=request.user, request=request)
        return Response({"message": "Branch deactivated successfully."}, status=status.HTTP_200_OK)


class OnboardingStatusView(APIView):
    """Retrieve onboarding checklist and completion status for active tenant."""

    permission_classes = [IsOwnerOrBranchManager]

    @extend_schema(
        responses={200: OnboardingStatusSerializer},
        summary="Get tenant onboarding status",
        description="Returns completion checklist for tenant onboarding wizard.",
    )
    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        status_data = get_onboarding_status(tenant)
        serializer = OnboardingStatusSerializer(status_data)
        return Response(serializer.data, status=status.HTTP_200_OK)


class BusinessProfileView(APIView):
    """View and update business profile and business settings for active tenant."""

    def get_permissions(self):
        if self.request.method == "PATCH":
            return [HasTenantPermission(Permission.BUSINESS_MANAGE)()]
        return [HasTenantPermission(Permission.BUSINESS_VIEW)()]

    @extend_schema(
        responses={200: BusinessProfileSerializer},
        summary="Get active business profile",
        description="Returns profile and settings for the active tenant context.",
    )
    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        from apps.tenants.models import BusinessSettings

        BusinessSettings.unscoped.get_or_create(tenant=tenant)
        serializer = BusinessProfileSerializer(tenant)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        request=BusinessProfileSerializer,
        responses={200: BusinessProfileSerializer},
        summary="Update active business profile",
        description="Update profile and settings for the active tenant context. Audited.",
    )
    def patch(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = BusinessProfileSerializer(tenant, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated_tenant = update_business_profile(
            tenant=tenant,
            data=serializer.validated_data,
            actor=request.user,
            request=request,
        )

        # Automatically generate QR codes for all active tables that don't have one yet
        from apps.venues.constants import QRTargetType
        from apps.venues.models import DiningTable, QRCode
        from apps.venues.services import generate_qr_code

        existing_table_ids = set(
            QRCode.objects.filter(
                tenant=updated_tenant,
                target_type=QRTargetType.TABLE,
                is_active=True,
                table__isnull=False,
            ).values_list("table_id", flat=True)
        )
        tables_without_qr = (
            DiningTable.objects.filter(
                tenant=updated_tenant,
                is_active=True,
            )
            .exclude(id__in=existing_table_ids)
            .select_related("branch")
        )

        qr_created_count = 0
        for tbl in tables_without_qr:
            generate_qr_code(
                branch=tbl.branch,
                target_type=QRTargetType.TABLE,
                table=tbl,
                actor=request.user,
                request=request,
            )
            qr_created_count += 1

        response_data = dict(BusinessProfileSerializer(updated_tenant).data)
        response_data["qr_codes_generated"] = qr_created_count
        return Response(response_data, status=status.HTTP_200_OK)


class BusinessLogoView(APIView):
    """Upload or delete logo image for the active tenant."""

    serializer_class = BusinessLogoResponseSerializer
    permission_classes = [HasTenantPermission(Permission.BUSINESS_MANAGE)]

    @extend_schema(
        responses={200: BusinessLogoResponseSerializer},
        summary="Upload business logo",
        description="Upload PNG, JPEG, or WebP logo (max 2MB, max 4000x4000). Strips metadata, produces 512px and 128px versions. Audited.",
    )
    def post(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        file_obj = request.FILES.get("logo") or request.FILES.get("file")
        if not file_obj:
            return Response(
                {
                    "error": {
                        "code": "NO_FILE_PROVIDED",
                        "message": "No logo file was provided in multipart body.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        result = upload_business_logo(
            tenant=tenant,
            file_obj=file_obj,
            actor=request.user,
            request=request,
        )
        response = Response(result, status=status.HTTP_200_OK)
        response["X-Content-Type-Options"] = "nosniff"
        return response

    @extend_schema(
        responses={200: BusinessLogoResponseSerializer},
        summary="Delete business logo",
        description="Delete current business logo and clear logo URLs. Audited.",
    )
    def delete(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        if not tenant:
            return Response(
                {
                    "error": {
                        "code": "NO_TENANT_CONTEXT",
                        "message": "Active tenant context required.",
                        "details": {},
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        delete_business_logo(tenant=tenant, actor=request.user, request=request)
        response = Response({"logo_url": "", "logo_128_url": ""}, status=status.HTTP_200_OK)
        response["X-Content-Type-Options"] = "nosniff"
        return response


class PlatformCustomerCreateView(APIView):
    """POST /api/v1/platform/customers/

    Platform Admin New Customer provisioning wizard.
    Creates Tenant, starting branches, business settings, trial subscription,
    initial venue presets, and owner user with a single-use temporary password.
    """

    permission_classes = [IsPlatformAdmin]

    @extend_schema(
        request=PlatformCustomerCreateSerializer,
        responses={201: OpenApiTypes.OBJECT},
    )
    def post(self, request: Request) -> Response:
        import secrets

        from django.contrib.auth import get_user_model

        from apps.audit.models import AuditLog
        from apps.subscriptions.models import Plan, Subscription, SubscriptionStatus
        from apps.venues.constants import AreaType, SectionType
        from apps.venues.models import (
            BranchCapabilities,
            Section,
            ServiceArea,
            TokenCounter,
        )

        User = get_user_model()

        serializer = PlatformCustomerCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data

        name = vd["name"].strip()
        slug = slugify(name)
        base_slug = slug
        counter = 1
        while Tenant.objects.filter(slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1

        business_type = vd["business_type"]
        city = vd.get("city", "").strip()
        language = vd.get("language", "en")
        owner_name = vd["owner_name"].strip()
        owner_phone = vd.get("owner_phone", "").strip()
        owner_email = vd["owner_email"].strip().lower()
        plan_slug = vd.get("plan_slug", "starter")
        trial_days = vd.get("trial_days", 14)
        outlets_count = vd.get("outlets_count", 1)
        outlet_names = vd.get("outlet_names", [])

        plan_defaults = {
            "starter": {
                "name": "Starter Plan",
                "price_paise": 149900,
                "entitlements": {"max_tables": 10, "max_branches": 1},
            },
            "professional": {
                "name": "Professional Plan",
                "price_paise": 499900,
                "entitlements": {"max_tables": 50, "max_branches": 5},
            },
            "business": {
                "name": "Business Plan",
                "price_paise": 999900,
                "entitlements": {"max_tables": 150, "max_branches": 15},
            },
            "enterprise": {
                "name": "Enterprise Plan",
                "price_paise": 2499900,
                "entitlements": {"max_tables": None, "max_branches": None},
            },
        }
        plan, _ = Plan.objects.get_or_create(
            slug=plan_slug, defaults=plan_defaults.get(plan_slug, plan_defaults["starter"])
        )

        # 1. Tenant
        tenant = Tenant.objects.create(
            name=name,
            slug=slug,
            business_type=business_type,
            status=Tenant.Status.ACTIVE,
            email=owner_email,
            phone=owner_phone,
            address=city,
            timezone="Asia/Kolkata",
            currency="INR",
        )

        # 2. Business Settings
        doc_lang = (
            BusinessSettings.DocumentLanguage.EN_TA
            if language == "ta"
            else BusinessSettings.DocumentLanguage.EN
        )
        BusinessSettings.objects.create(
            tenant=tenant,
            legal_name=name,
            registered_address=city,
            document_language=doc_lang,
            tax_mode=BusinessSettings.TaxMode.INCLUSIVE,
            invoice_prefix="INV-",
        )

        # 3. Branches
        if outlet_names and len(outlet_names) > 0:
            branch_names = [n.strip() for n in outlet_names if n.strip()]
        elif outlets_count <= 1:
            branch_names = [f"{name} Main"]
        else:
            branch_names = [f"{name} Outlet {i + 1}" for i in range(outlets_count)]

        venue_profile_map = {
            Tenant.BusinessType.TEA_SHOP: Branch.VenueProfile.QUICK_SERVICE,
            Tenant.BusinessType.BAKERY: Branch.VenueProfile.QUICK_SERVICE,
            Tenant.BusinessType.FOOD_COURT: Branch.VenueProfile.FOOD_COURT,
            Tenant.BusinessType.CAFE: Branch.VenueProfile.CAFE,
            Tenant.BusinessType.FINE_DINING: Branch.VenueProfile.FINE_DINING,
            Tenant.BusinessType.HOTEL: Branch.VenueProfile.HOTEL_RESTAURANT,
            Tenant.BusinessType.DHABA: Branch.VenueProfile.CASUAL_DINING,
            Tenant.BusinessType.RESTAURANT: Branch.VenueProfile.CASUAL_DINING,
        }
        venue_prof = venue_profile_map.get(business_type, Branch.VenueProfile.CASUAL_DINING)

        created_branches = []
        for b_name in branch_names:
            br = Branch.objects.create(
                tenant=tenant,
                name=b_name,
                venue_profile=venue_prof,
                address=city,
                phone=owner_phone,
                is_active=True,
            )
            created_branches.append(br)

        first_branch = created_branches[0]
        # 4. Venue Layout Presets
        is_counter = business_type in (
            Tenant.BusinessType.TEA_SHOP,
            Tenant.BusinessType.BAKERY,
            Tenant.BusinessType.FOOD_COURT,
        )
        if is_counter:
            BranchCapabilities.objects.create(
                tenant=tenant,
                branch=first_branch,
                uses_tables=False,
                uses_token_numbers=True,
                allows_takeaway=True,
                payment_timing="PAY_FIRST",
            )
            area = ServiceArea.objects.create(
                tenant=tenant,
                branch=first_branch,
                name="Main Counter",
                area_type="COUNTER",
                sort_order=1,
            )
            TokenCounter.objects.create(
                tenant=tenant,
                branch=first_branch,
                service_area=area,
                service_date=timezone.now().date(),
                last_number=0,
            )
        elif business_type == Tenant.BusinessType.HOTEL:
            BranchCapabilities.objects.create(
                tenant=tenant,
                branch=first_branch,
                uses_tables=True,
                allows_room_service=True,
                allows_room_charge=True,
            )
            area1 = ServiceArea.objects.create(
                tenant=tenant,
                branch=first_branch,
                name="Ground Floor Dining",
                area_type=AreaType.DINING,
                sort_order=1,
            )
            Section.objects.create(
                tenant=tenant,
                branch=first_branch,
                service_area=area1,
                name="Restaurant Hall",
                section_type="INDOOR",
                sort_order=1,
            )
            ServiceArea.objects.create(
                tenant=tenant,
                branch=first_branch,
                name="Room Service",
                area_type="ROOM_SERVICE",
                sort_order=2,
            )
        elif business_type == Tenant.BusinessType.DHABA:
            BranchCapabilities.objects.create(
                tenant=tenant,
                branch=first_branch,
                uses_tables=True,
                allows_takeaway=True,
            )
            area = ServiceArea.objects.create(
                tenant=tenant,
                branch=first_branch,
                name="Outdoor Huts & Lawn",
                area_type=AreaType.DINING,
                sort_order=1,
            )
            Section.objects.create(
                tenant=tenant,
                branch=first_branch,
                service_area=area,
                name="Garden Huts",
                section_type=SectionType.GARDEN_HUTS,
                sort_order=1,
            )
            Section.objects.create(
                tenant=tenant,
                branch=first_branch,
                service_area=area,
                name="Open Lawn",
                section_type=SectionType.DHABA_LAWN,
                sort_order=2,
            )
        else:
            BranchCapabilities.objects.create(
                tenant=tenant,
                branch=first_branch,
                uses_tables=True,
            )
            area = ServiceArea.objects.create(
                tenant=tenant,
                branch=first_branch,
                name="Main Dining",
                area_type=AreaType.DINING,
                sort_order=1,
            )
            Section.objects.create(
                tenant=tenant,
                branch=first_branch,
                service_area=area,
                name="Indoor Hall",
                section_type="INDOOR",
                sort_order=1,
            )

        # 5. Trial Subscription
        now = timezone.now()
        Subscription.objects.create(
            tenant=tenant,
            plan=plan,
            status=SubscriptionStatus.TRIAL,
            starts_at=now,
            ends_at=now + timedelta(days=trial_days),
        )

        # 6. Single-use Owner Temporary Password
        initial_pwd = vd.get("initial_password", "").strip()
        if initial_pwd:
            temp_password = initial_pwd
        else:
            chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%"
            temp_password = "".join(secrets.choice(chars) for _ in range(12))

        if User.objects.filter(email=owner_email, is_platform_admin=True).exists():
            raise ValidationError(
                {
                    "owner_email": (
                        "This email belongs to a Super Admin account. "
                        "Please use a separate email for the business owner."
                    )
                }
            )

        owner_user, _ = User.objects.get_or_create(
            email=owner_email,
            defaults={"full_name": owner_name, "is_active": True, "phone": owner_phone},
        )
        owner_user.set_password(temp_password)
        owner_user.must_change_password = True
        owner_user.save()

        membership, _ = Membership.objects.get_or_create(
            user=owner_user,
            tenant=tenant,
            defaults={"role": Role.OWNER, "is_active": True},
        )
        membership.branches.set(created_branches)

        # 7. Audit Log (Never log temporary password!)
        AuditLog.objects.create(
            tenant=tenant,
            actor=request.user,
            action="tenant.provision_customer",
            entity_type="Tenant",
            entity_id=str(tenant.id),
            after_state={
                "name": name,
                "business_type": business_type,
                "plan": plan.slug,
                "owner_email": owner_email,
                "trial_days": trial_days,
                "outlets_count": len(created_branches),
            },
        )

        welcome_note = (
            f"Welcome to ServeMyFood!\n\n"
            f"Your restaurant '{name}' is ready on the {plan.name}.\n"
            f"Login URL: http://localhost:5173/login\n"
            f"Email: {owner_email}\n"
            f"Temporary Password: {temp_password}\n\n"
            f"Please sign in and set your new password on first login."
        )

        return Response(
            {
                "tenant_id": str(tenant.id),
                "name": tenant.name,
                "owner_email": owner_email,
                "temporary_password": temp_password,
                "welcome_note": welcome_note,
            },
            status=status.HTTP_201_CREATED,
        )


class PlatformSummaryView(APIView):
    """GET /api/v1/platform/summary/ (PLATFORM_ADMIN only; aggregated counts only)."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: serializers.DictField()})
    def get(self, request: Request) -> Response:
        if not getattr(request.user, "is_platform_admin", False):
            raise PermissionDenied("Only platform administrators can access platform summaries.")

        now = timezone.now()
        week_ago = now - timedelta(days=7)

        total_tenants = Tenant.objects.count()
        active_tenants = Tenant.objects.filter(status=Tenant.Status.ACTIVE).count()
        suspended_tenants = Tenant.objects.filter(status=Tenant.Status.SUSPENDED).count()
        new_this_week = Tenant.objects.filter(created_at__gte=week_ago).count()

        from apps.subscriptions.models import Subscription, SubscriptionStatus

        plan_counts: dict[str, int] = {}
        mrr_paise = 0
        active_subs_with_plan = []
        for sub in Subscription.objects.select_related("plan").all():
            plan_name = sub.plan.name if sub.plan else "Unknown"
            plan_counts[plan_name] = plan_counts.get(plan_name, 0) + 1
            if sub.status == SubscriptionStatus.ACTIVE and sub.plan:
                active_subs_with_plan.append(sub)
                mrr_paise += sub.plan.price_paise

        has_set_plan_prices = len(active_subs_with_plan) > 0 and all(
            s.plan is not None and s.plan.price_paise > 0 for s in active_subs_with_plan
        )

        return Response(
            {
                "total_tenants": total_tenants,
                "active_tenants": active_tenants,
                "suspended_tenants": suspended_tenants,
                "new_this_week": new_this_week,
                "plan_distribution": plan_counts,
                "mrr_paise": mrr_paise if has_set_plan_prices else 0,
                "has_set_plan_prices": has_set_plan_prices,
                "api_health": "HEALTHY",
            }
        )


class SupportTicketViewSet(viewsets.ModelViewSet):
    """Customer support requests (A-04, R-11)."""

    serializer_class = SupportTicketSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if getattr(user, "is_platform_admin", False):
            return SupportTicket.unscoped.all().select_related("tenant")
        tenant = getattr(self.request, "tenant", None) or getattr(user, "tenant", None)
        if not tenant:
            return SupportTicket.objects.none()
        return SupportTicket.objects.filter(tenant=tenant)

    def perform_create(self, serializer: serializers.BaseSerializer[SupportTicket]) -> None:
        tenant = getattr(self.request, "tenant", None) or getattr(self.request.user, "tenant", None)
        serializer.save(tenant=tenant)


class PlatformAnnouncementViewSet(viewsets.ModelViewSet):
    """Platform-wide announcements and maintenance notices (A-05)."""

    serializer_class = PlatformAnnouncementSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if getattr(user, "is_platform_admin", False):
            return PlatformAnnouncement.objects.all()
        qs = PlatformAnnouncement.objects.filter(is_active=True)
        tenant = getattr(self.request, "tenant", None) or getattr(user, "tenant", None)
        if tenant and getattr(tenant, "business_type", None):
            qs = qs.filter(
                models.Q(target_business_type="ALL")
                | models.Q(target_business_type=tenant.business_type)
            )
        else:
            qs = qs.filter(target_business_type="ALL")
        return qs

    def perform_create(self, serializer: serializers.BaseSerializer[PlatformAnnouncement]) -> None:
        if not getattr(self.request.user, "is_platform_admin", False):
            raise PermissionDenied("Only platform administrators can create announcements.")
        serializer.save()

    def perform_update(self, serializer: serializers.BaseSerializer[PlatformAnnouncement]) -> None:
        if not getattr(self.request.user, "is_platform_admin", False):
            raise PermissionDenied("Only platform administrators can update announcements.")
        serializer.save()

    def perform_destroy(self, instance: PlatformAnnouncement) -> None:
        if not getattr(self.request.user, "is_platform_admin", False):
            raise PermissionDenied("Only platform administrators can delete announcements.")
        instance.delete()


_lead_logger = logging.getLogger("apps.tenants.leads")


class PublicDemoLeadView(APIView):
    """Public demo request endpoint with Origin check, honeypot, and IP/phone throttling."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def _is_origin_allowed(self, request: Request) -> bool:
        origin = request.META.get("HTTP_ORIGIN", "").strip()
        if not origin:
            return True
        allowed = set(getattr(settings, "MARKETING_ALLOWED_ORIGINS", [])) | set(
            getattr(settings, "CORS_ALLOWED_ORIGINS", [])
        )
        allowed |= {
            "http://localhost:4173",
            "http://localhost:5174",
            "http://127.0.0.1:4173",
            "http://127.0.0.1:5174",
            "http://localhost:5173",
        }
        return origin in allowed

    def _check_rate_limit(self, key: str, limit: int, window_seconds: int) -> bool:
        try:
            count = cache.get(key, 0)
            if int(count) >= limit:
                return False
            if count == 0:
                cache.set(key, 1, timeout=window_seconds)
            else:
                cache.incr(key)
            return True
        except Exception:
            return True

    @extend_schema(request=PublicDemoLeadCreateSerializer, responses={201: OpenApiTypes.OBJECT})
    def post(self, request: Request) -> Response:
        if not self._is_origin_allowed(request):
            return Response(
                {"error": {"code": "FORBIDDEN_ORIGIN", "message": "Origin not allowed."}},
                status=status.HTTP_403_FORBIDDEN,
            )

        client_ip = request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[
            0
        ].strip() or request.META.get("REMOTE_ADDR", "unknown")
        if not self._check_rate_limit(f"lead:ip:{client_ip}", limit=5, window_seconds=600):
            return Response(
                {
                    "error": {
                        "code": "RATE_LIMITED",
                        "message": "Too many requests. Please wait a few minutes and try again.",
                    }
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        serializer = PublicDemoLeadCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        from apps.core.turnstile import verify_turnstile_token

        if not verify_turnstile_token(
            serializer.validated_data.get("turnstile_token"), remote_ip=client_ip or None
        ):
            return Response(
                {
                    "error": {
                        "code": "CAPTCHA_FAILED",
                        "message": "Security check failed. Please refresh and try again.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        normalized_phone = serializer.validated_data["phone"]

        if not self._check_rate_limit(
            f"lead:phone:{normalized_phone}", limit=3, window_seconds=3600
        ):
            return Response(
                {
                    "error": {
                        "code": "RATE_LIMITED",
                        "message": "Too many requests. Please wait a few minutes and try again.",
                    }
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        lead = serializer.save()
        _lead_logger.info(
            "demo_lead_received business_type=%s language=%s",
            lead.business_type,
            lead.language,
        )
        return Response(
            {
                "status": "received",
                "message": "Thank you. Our team will reach out shortly.",
            },
            status=status.HTTP_201_CREATED,
        )


class PlatformDemoLeadViewSet(viewsets.ModelViewSet):
    """Platform-admin-only management of public demo leads."""

    serializer_class = DemoLeadAdminSerializer
    permission_classes = [IsPlatformAdmin]
    pagination_class = StandardResultsSetPagination
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self) -> models.QuerySet[DemoLead]:
        qs = DemoLead.objects.all()
        status_param = self.request.query_params.get("status")
        if status_param:
            qs = qs.filter(status=status_param)
        return qs

    def perform_update(self, serializer: serializers.BaseSerializer[DemoLead]) -> None:
        instance = serializer.instance
        old_status = instance.status if instance else None
        updated = serializer.save()
        if old_status != updated.status:
            from apps.audit.models import AuditLog

            AuditLog.objects.create(
                actor=self.request.user if self.request.user.is_authenticated else None,
                action="platform.lead.status_updated",
                entity_type="DemoLead",
                entity_id=str(updated.id),
                before_state={"status": old_status},
                after_state={"status": updated.status},
            )
