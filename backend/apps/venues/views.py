from __future__ import annotations

from typing import Any

from django.core.signing import TimestampSigner
from django.http import Http404, HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.renderers import BaseRenderer
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.audit.services import log_audit_event
from apps.core.context import get_current_tenant, set_current_tenant
from apps.rbac.constants import Permission
from apps.rbac.permissions import HasTenantPermission, verify_tenant_and_branch_access
from apps.subscriptions.services import enforce_limit, is_tenant_allowed
from apps.tenants.models import Branch
from apps.tenants.services import get_public_qr_code
from apps.venues.constants import (
    OpenedVia,
    QROrderingMode,
    QRSessionPolicy,
    QRTargetType,
    SessionStatus,
)
from apps.venues.layout_templates import get_template_catalog
from apps.venues.models import (
    BranchCapabilities,
    DiningTable,
    QRCode,
    Section,
    ServiceArea,
    StaffSectionAssignment,
    TableGroup,
    TableReservation,
    TableSession,
)
from apps.venues.presets import VENUE_CAPABILITY_PRESETS
from apps.venues.serializers import (
    BranchCapabilitiesSerializer,
    BulkTableCreateSerializer,
    DiningTableSerializer,
    GenerateQRCodeSerializer,
    LayoutTemplateApplyResponseSerializer,
    LayoutTemplateCatalogItemSerializer,
    OpenSessionSerializer,
    PublicQRDetailSerializer,
    PublicQROpenSessionResponseSerializer,
    PublicQROpenSessionSerializer,
    QRCodeSerializer,
    QRCodeSheetItemSerializer,
    SectionSerializer,
    ServiceAreaSerializer,
    StaffSectionAssignmentSerializer,
    TableGroupSerializer,
    TableJoinSerializer,
    TableLayoutUpdateSerializer,
    TableReservationSerializer,
    TableSessionSerializer,
    TableSplitSerializer,
    TableStatusTransitionSerializer,
)
from apps.venues.services import (
    apply_layout_template,
    bulk_create_tables,
    close_session,
    deactivate_qr_code,
    generate_qr_code,
    get_qr_sheet_data,
    join_tables,
    open_session,
    render_qr_image,
    rotate_qr_code,
    split_tables,
    transition_table_status,
    update_capabilities,
)


class VenuePresetsView(APIView):
    """List standard venue capability presets."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.BRANCH_VIEW)]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request) -> Response:
        return Response(VENUE_CAPABILITY_PRESETS)


class BranchCapabilitiesView(APIView):
    """Retrieve or update capabilities configuration for a branch."""

    serializer_class = BranchCapabilitiesSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self) -> list[Any]:
        if self.request.method == "PATCH":
            return [IsAuthenticated(), HasTenantPermission(Permission.BRANCH_MANAGE)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.BRANCH_VIEW)()]

    def get_branch(self, branch_id: str) -> Branch:
        try:
            branch = Branch.objects.get(id=branch_id)
        except (Branch.DoesNotExist, ValueError):
            raise Http404("Branch not found.") from None
        verify_tenant_and_branch_access(self.request.user, branch)
        return branch

    def get(self, request: Request, branch_id: str) -> Response:
        branch = self.get_branch(branch_id)
        capabilities, _ = BranchCapabilities.objects.get_or_create(
            branch=branch,
            defaults={"tenant": branch.tenant},
        )
        serializer = BranchCapabilitiesSerializer(capabilities)
        return Response(serializer.data)

    def patch(self, request: Request, branch_id: str) -> Response:
        branch = self.get_branch(branch_id)
        capabilities, _ = BranchCapabilities.objects.get_or_create(
            branch=branch,
            defaults={"tenant": branch.tenant},
        )
        serializer = BranchCapabilitiesSerializer(capabilities, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        capabilities = update_capabilities(
            branch=branch,
            capabilities_data=serializer.validated_data,
            actor=request.user,
            request=request,
        )
        return Response(BranchCapabilitiesSerializer(capabilities).data)


class ServiceAreaViewSet(viewsets.ModelViewSet):
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    """CRUD for branch service areas."""

    serializer_class = ServiceAreaSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self) -> list[Any]:
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated(), HasTenantPermission(Permission.AREA_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.AREA_MANAGE)()]

    def get_queryset(self) -> Any:
        qs = ServiceArea.objects.all().select_related("branch")
        branch_id = self.request.query_params.get("branch_id")
        is_active = self.request.query_params.get("is_active")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        if is_active is not None:
            if is_active.lower() == "true":
                qs = qs.filter(is_active=True)
            elif is_active.lower() == "false":
                qs = qs.filter(is_active=False)
        return qs.order_by("sort_order", "name")

    def perform_create(self, serializer: Any) -> None:
        tenant = getattr(self.request, "tenant", None)
        branch = serializer.validated_data.get("branch")
        verify_tenant_and_branch_access(self.request.user, branch)

        # Enforce plan limits
        current_count = ServiceArea.objects.filter(branch=branch).count()
        enforce_limit(tenant, "max_service_areas", current_count)

        instance = serializer.save(tenant=tenant)
        log_audit_event(
            action="service_area.create",
            entity_type="ServiceArea",
            entity_id=str(instance.id),
            actor=self.request.user,
            tenant=tenant,
            after_state={"name": instance.name, "area_type": instance.area_type},
            request=self.request,
        )

    def perform_destroy(self, instance: Any) -> None:
        tenant = getattr(self.request, "tenant", None) or instance.tenant
        verify_tenant_and_branch_access(self.request.user, instance.branch)
        QRCode.objects.filter(service_area=instance, is_active=True).update(is_active=False)
        area_id = str(instance.id)
        area_name = instance.name
        instance.delete()
        log_audit_event(
            action="service_area.delete",
            entity_type="ServiceArea",
            entity_id=area_id,
            actor=self.request.user,
            tenant=tenant,
            after_state={"deleted": True, "name": area_name},
            request=self.request,
        )


class SectionViewSet(viewsets.ModelViewSet):
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    """CRUD for floor/area sections."""

    serializer_class = SectionSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self) -> list[Any]:
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated(), HasTenantPermission(Permission.AREA_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.AREA_MANAGE)()]

    def get_queryset(self) -> Any:
        qs = Section.objects.all().select_related("service_area", "branch")
        service_area_id = self.request.query_params.get("service_area_id")
        branch_id = self.request.query_params.get("branch_id")
        section_type = self.request.query_params.get("section_type")
        is_active = self.request.query_params.get("is_active")

        if service_area_id:
            qs = qs.filter(service_area_id=service_area_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        if section_type:
            qs = qs.filter(section_type=section_type)
        if is_active is not None:
            if is_active.lower() == "true":
                qs = qs.filter(is_active=True)
            elif is_active.lower() == "false":
                qs = qs.filter(is_active=False)

        return qs.order_by("sort_order", "name")

    def perform_create(self, serializer: Any) -> None:
        tenant = getattr(self.request, "tenant", None)
        branch = serializer.validated_data.get("branch")
        service_area = serializer.validated_data.get("service_area")
        verify_tenant_and_branch_access(self.request.user, branch)
        verify_tenant_and_branch_access(self.request.user, service_area)

        instance = serializer.save(tenant=tenant)
        log_audit_event(
            action="section.create",
            entity_type="Section",
            entity_id=str(instance.id),
            actor=self.request.user,
            tenant=tenant,
            after_state={"name": instance.name, "color": instance.color},
            request=self.request,
        )


class DiningTableViewSet(viewsets.ModelViewSet):
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    """CRUD and lifecycle operations for dining tables."""

    serializer_class = DiningTableSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self) -> list[Any]:
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_VIEW)()]
        if self.action == "status_transition":
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_STATUS_UPDATE)()]
        if self.action in ("join", "split"):
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_MERGE)()]
        if self.action == "layout":
            return [IsAuthenticated(), HasTenantPermission(Permission.FLOOR_MANAGE)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_MANAGE)()]

    def get_queryset(self) -> Any:
        qs = DiningTable.objects.all().select_related("section", "branch", "group")
        section_id = self.request.query_params.get("section_id")
        area_id = self.request.query_params.get("area_id") or self.request.query_params.get(
            "service_area_id"
        )
        branch_id = self.request.query_params.get("branch_id")
        status_filter = self.request.query_params.get("status")
        is_active = self.request.query_params.get("is_active")
        search = self.request.query_params.get("search")

        if section_id:
            qs = qs.filter(section_id=section_id)
        if self.request.query_params.get("assigned_to_me") in ("1", "true"):
            if DiningTable.objects.filter(assigned_waiter__user=self.request.user, is_active=True).exists():
                qs = qs.filter(assigned_waiter__user=self.request.user)
            else:
                assigned_sections = list(
                    StaffSectionAssignment.objects.filter(
                        membership__user=self.request.user
                    ).values_list("section_id", flat=True)
                )
                if assigned_sections:
                    qs = qs.filter(section_id__in=assigned_sections)
        if area_id:
            qs = qs.filter(section__service_area_id=area_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        if status_filter:
            qs = qs.filter(status=status_filter)
        if is_active is not None:
            if is_active.lower() == "true":
                qs = qs.filter(is_active=True)
            elif is_active.lower() == "false":
                qs = qs.filter(is_active=False)
        if search:
            qs = qs.filter(label__icontains=search.strip())
        return qs.order_by("label_prefix", "label_number", "label")

    def perform_create(self, serializer: Any) -> None:
        tenant = getattr(self.request, "tenant", None) or get_current_tenant()
        branch = serializer.validated_data.get("branch")
        section = serializer.validated_data.get("section")
        verify_tenant_and_branch_access(self.request.user, branch)
        verify_tenant_and_branch_access(self.request.user, section)

        current_count = DiningTable.objects.filter(tenant=tenant, is_active=True).count()
        enforce_limit(tenant, "max_tables", current_count)

        instance = serializer.save(tenant=tenant)
        generate_qr_code(
            branch=instance.branch,
            target_type=QRTargetType.TABLE,
            table=instance,
            actor=self.request.user,
            request=self.request,
        )
        log_audit_event(
            action="table.create",
            entity_type="DiningTable",
            entity_id=str(instance.id),
            actor=self.request.user,
            tenant=tenant,
            after_state={"label": instance.label, "status": instance.status},
            request=self.request,
        )

    def destroy(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        from django.db.models.deletion import ProtectedError

        table = self.get_object()
        tenant = getattr(request, "tenant", None) or get_current_tenant()
        verify_tenant_and_branch_access(request.user, table.branch)
        table_id = str(table.id)
        table_label = table.label
        try:
            QRCode.objects.filter(table=table).delete()
            table.delete()
        except ProtectedError:
            return Response(
                {
                    "detail": "This table has existing orders or bills and cannot be deleted. Deactivate it instead."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        log_audit_event(
            action="table.delete",
            entity_type="DiningTable",
            entity_id=table_id,
            actor=request.user,
            tenant=tenant,
            before_state={"label": table_label},
            request=request,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="status")
    def status_transition(self, request: Request, pk: str | None = None) -> Response:
        table = self.get_object()
        serializer = TableStatusTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        target_status = serializer.validated_data["status"]
        reason = serializer.validated_data.get("reason", "")

        table = transition_table_status(
            table=table,
            target_status=target_status,
            actor=request.user,
            reason=reason,
            request=request,
        )
        return Response(DiningTableSerializer(table).data)

    @action(detail=False, methods=["post"], url_path="join")
    def join(self, request: Request) -> Response:
        serializer = TableJoinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        table_ids = serializer.validated_data["table_ids"]
        label = serializer.validated_data.get("label", "")

        first_table = None
        for tid in table_ids:
            table_obj = DiningTable.objects.filter(id=tid).first()
            if not table_obj:
                raise ValidationError(
                    {"table_ids": ["Invalid reference - object does not exist."]},
                    code="INVALID_REFERENCE",
                )
            verify_tenant_and_branch_access(request.user, table_obj)
            if first_table is None:
                first_table = table_obj
        assert first_table is not None

        group = join_tables(
            branch=first_table.branch,
            table_ids=table_ids,
            label=label,
            actor=request.user,
            request=request,
        )
        return Response(TableGroupSerializer(group).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"], url_path="split")
    def split(self, request: Request) -> Response:
        serializer = TableSplitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        group_id = serializer.validated_data["group_id"]
        try:
            group = TableGroup.objects.get(id=group_id)
        except TableGroup.DoesNotExist:
            raise ValidationError(
                {"group_id": ["Invalid reference - object does not exist."]},
                code="INVALID_REFERENCE",
            ) from None
        verify_tenant_and_branch_access(request.user, group)

        split_tables(group=group, actor=request.user, request=request)
        return Response({"detail": "Tables split successfully."})

    @action(detail=False, methods=["post"], url_path="bulk-create")
    def bulk_create(self, request: Request) -> Response:
        serializer = BulkTableCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        data = serializer.validated_data
        try:
            section = Section.objects.get(id=data["section_id"])
        except (Section.DoesNotExist, ValueError):
            raise ValidationError(
                {"section_id": ["Invalid reference - object does not exist."]},
                code="INVALID_REFERENCE",
            ) from None
        verify_tenant_and_branch_access(request.user, section)

        tables = bulk_create_tables(
            section=section,
            prefix=data.get("prefix", "T"),
            start=data.get("start_number", 1),
            count=data.get("count", 10),
            table_type=data.get("table_type", "TABLE"),
            capacity=data.get("capacity", 4),
            shape=data.get("shape", "SQUARE"),
            actor=request.user,
            request=request,
        )
        return Response(
            DiningTableSerializer(tables, many=True).data, status=status.HTTP_201_CREATED
        )

    @action(detail=False, methods=["post"], url_path="layout")
    def layout(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        enforce_limit(tenant, "floor_editor")

        serializer = TableLayoutUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        tables_data = serializer.validated_data["tables"]
        updated_count = 0

        for item in tables_data:
            table_id = item["id"]
            try:
                table = DiningTable.objects.get(id=table_id)
            except (DiningTable.DoesNotExist, ValueError):
                raise ValidationError(
                    {"tables": ["Invalid reference - object does not exist."]},
                    code="INVALID_REFERENCE",
                ) from None
            verify_tenant_and_branch_access(request.user, table)

            fields_to_update = []
            for field in ("x", "y", "width", "height", "rotation", "shape"):
                if field in item:
                    setattr(table, field, item[field])
                    fields_to_update.append(field)
            if fields_to_update:
                table.save(update_fields=fields_to_update + ["updated_at"])
                updated_count += 1

        return Response({"detail": f"Updated layout for {updated_count} tables."})


class TableGroupViewSet(viewsets.ReadOnlyModelViewSet):
    """View active table groups."""

    serializer_class = TableGroupSerializer
    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.TABLE_VIEW)]

    def get_queryset(self) -> Any:
        return TableGroup.objects.filter(is_active=True).prefetch_related("tables")


class TableSessionViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    """Manage table dining sessions."""

    serializer_class = TableSessionSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self) -> list[Any]:
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_VIEW)()]
        if self.action == "open":
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_SESSION_OPEN)()]
        if self.action == "close":
            return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_SESSION_CLOSE)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_VIEW)()]

    def get_queryset(self) -> Any:
        qs = TableSession.objects.all().select_related("table", "table_group", "opened_by__user")
        branch_id = self.request.query_params.get("branch_id")
        table_id = self.request.query_params.get("table_id")
        status_filter = self.request.query_params.get("status")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        if table_id:
            qs = qs.filter(table_id=table_id)
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs

    @action(detail=True, methods=["get"], url_path="bill")
    def bill(self, request: Request, pk: str | None = None) -> Response:
        """Server-computed session bill (whole paise), optionally grouped by seat (?by=seat)."""
        from apps.orders.services import calculate_bill

        session = self.get_object()
        verify_tenant_and_branch_access(request.user, session)
        by_seat = request.query_params.get("by") == "seat"
        return Response(calculate_bill(session, by_seat=by_seat))

    @action(detail=True, methods=["get"], url_path="upi-qr")
    def upi_qr(self, request: Request, pk: str | None = None) -> Response:
        """Build server-authoritative UPI payment URI for a table session (or seat)."""
        from apps.orders.services import calculate_bill
        from apps.orders.upi_utils import build_upi_payment_uri

        session = self.get_object()
        verify_tenant_and_branch_access(request.user, session)
        seat_raw = request.query_params.get("seat")
        seat_num: int | None = None
        if seat_raw is not None and str(seat_raw).strip() != "":
            try:
                seat_num = int(seat_raw)
            except ValueError:
                raise ValidationError(
                    {"seat": "Seat must be an integer between 1 and 4."}
                ) from None
            if seat_num < 1 or seat_num > 4:
                raise ValidationError({"seat": "Seat must be between 1 and 4."})

        bill = calculate_bill(session, by_seat=(seat_num is not None))
        if seat_num is not None:
            seat_row = next(
                (s for s in bill.get("seat_subtotals", []) if s["seat_number"] == seat_num),
                None,
            )
            amount_paise = int(seat_row["subtotal_paise"]) if seat_row else 0
            label = f"Table {bill['table_label']} C{seat_num}"
        else:
            amount_paise = int(bill["total_paise"])
            label = f"Table {bill['table_label']}"

        effective_upi = (session.branch.upi_id or "").strip() if getattr(session.branch, "upi_enabled", True) else ""
        upi_uri = (
            build_upi_payment_uri(
                upi_id=effective_upi,
                payee_name=session.branch.name,
                amount_paise=amount_paise,
                transaction_ref=f"{session.session_code}-{label}",
            )
            if effective_upi
            else ""
        )
        from apps.orders.models import Order

        guest_phone = (
            Order.objects.filter(table_session=session)
            .exclude(guest_phone="")
            .values_list("guest_phone", flat=True)
            .first()
            or ""
        )
        return Response(
            {
                "upi_enabled": bool(effective_upi),
                "upi_uri": upi_uri,
                "upi_id": effective_upi,
                "amount_paise": amount_paise,
                "label": label,
                "customer_phone": guest_phone,
                "require_upi_reference": bool(session.branch.require_upi_reference),
            }
        )

    @action(detail=False, methods=["post"], url_path="open")
    def open(self, request: Request) -> Response:
        serializer = OpenSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        data = serializer.validated_data
        table = None
        group = None

        if data.get("table_id"):
            try:
                table = DiningTable.objects.get(id=data["table_id"])
            except DiningTable.DoesNotExist:
                raise ValidationError(
                    {"table_id": ["Invalid reference - object does not exist."]},
                    code="INVALID_REFERENCE",
                ) from None
            verify_tenant_and_branch_access(request.user, table)
            branch = table.branch
        elif data.get("table_group_id"):
            try:
                group = TableGroup.objects.get(id=data["table_group_id"])
            except TableGroup.DoesNotExist:
                raise ValidationError(
                    {"table_group_id": ["Invalid reference - object does not exist."]},
                    code="INVALID_REFERENCE",
                ) from None
            verify_tenant_and_branch_access(request.user, group)
            branch = group.branch
        else:
            raise ValidationError("Either table_id or table_group_id must be provided.")

        membership = getattr(request, "membership", None)
        session = open_session(
            branch=branch,
            table=table,
            table_group=group,
            opened_via=OpenedVia.STAFF,
            opened_by=membership,
            guest_count=data.get("guest_count", 1),
            actor=request.user,
            request=request,
        )
        return Response(TableSessionSerializer(session).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="close")
    def close(self, request: Request, pk: str | None = None) -> Response:
        session = self.get_object()
        if session.orders.exists() and not HasTenantPermission(
            Permission.BILLING_MANAGE
        )().has_permission(request, self):
            raise ValidationError(
                {"detail": "Only a Cashier or Manager can close a table with active orders."},
                code="CASHIER_REQUIRED",
            )
        session = close_session(session=session, actor=request.user, request=request)
        return Response(TableSessionSerializer(session).data)

    @action(detail=True, methods=["post"], url_path="transfer")
    def transfer(self, request: Request, pk: str | None = None) -> Response:
        from apps.orders.services import transfer_table_session

        session = self.get_object()
        new_table_id = request.data.get("new_table_id")
        if not new_table_id:
            raise ValidationError({"new_table_id": "new_table_id is required."})
        try:
            new_table = DiningTable.objects.get(id=new_table_id)
        except (DiningTable.DoesNotExist, ValueError):
            raise ValidationError(
                {"new_table_id": ["Invalid reference - object does not exist."]},
                code="INVALID_REFERENCE",
            ) from None
        verify_tenant_and_branch_access(request.user, new_table)
        membership = getattr(request, "membership", None)
        updated = transfer_table_session(
            table_session=session,
            new_table=new_table,
            user_membership=membership,
        )
        return Response(TableSessionSerializer(updated).data)


class StaffSectionAssignmentViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Assign staff members to sections."""

    serializer_class = StaffSectionAssignmentSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self) -> list[Any]:
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]
        return [IsAuthenticated(), HasTenantPermission(Permission.TABLE_ASSIGN)()]

    def get_queryset(self) -> Any:
        qs = StaffSectionAssignment.objects.all().select_related("membership__user", "section")
        tenant = getattr(self.request, "tenant", None)
        user = self.request.user
        membership = getattr(self.request, "membership", None)
        if tenant and user.is_authenticated:
            if membership is None:
                from apps.accounts.models import Membership

                membership = Membership.objects.filter(
                    user=user, tenant=tenant, is_active=True
                ).first()
            if membership is not None:
                if not HasTenantPermission(Permission.STAFF_VIEW)().has_permission(
                    self.request, self
                ):
                    qs = qs.filter(membership=membership)
                elif membership.role != "OWNER" and membership.branches.exists():
                    qs = qs.filter(
                        section__service_area__branch_id__in=membership.branches.values_list(
                            "id", flat=True
                        )
                    )
        return qs

    def perform_create(self, serializer: Any) -> None:
        tenant = getattr(self.request, "tenant", None)
        section = serializer.validated_data.get("section")
        branch = serializer.validated_data.get("branch")
        membership = serializer.validated_data.get("membership")
        verify_tenant_and_branch_access(self.request.user, section)
        if branch:
            verify_tenant_and_branch_access(self.request.user, branch)
        if membership and tenant and membership.tenant_id != tenant.id:
            raise ValidationError(
                {"membership": ["Invalid reference - object does not exist."]},
                code="does_not_exist",
            )

        serializer.save(tenant=tenant)


class PNGRenderer(BaseRenderer):
    media_type = "image/png"
    format = "png"

    def render(
        self,
        data: Any,
        accepted_media_type: str | None = None,
        renderer_context: Any = None,
    ) -> Any:
        return data


class SVGRenderer(BaseRenderer):
    media_type = "image/svg+xml"
    format = "svg"

    def render(
        self,
        data: Any,
        accepted_media_type: str | None = None,
        renderer_context: Any = None,
    ) -> Any:
        return data


class QRCodeViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Staff management of cryptographic QR tokens."""

    serializer_class = QRCodeSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self) -> list[Any]:
        if self.action in ("list", "retrieve", "image"):
            return [IsAuthenticated(), HasTenantPermission(Permission.QR_VIEW)()]
        return [IsAuthenticated(), HasTenantPermission(Permission.QR_MANAGE)()]

    def get_queryset(self) -> Any:
        qs = QRCode.objects.all().select_related("branch", "table", "service_area")
        if self.action == "list" and self.request.query_params.get("include_inactive") != "true":
            qs = qs.filter(is_active=True)
        branch_id = self.request.query_params.get("branch_id")
        table_id = self.request.query_params.get("table_id")
        service_area_id = self.request.query_params.get("service_area_id")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        if table_id:
            qs = qs.filter(table_id=table_id)
        if service_area_id:
            qs = qs.filter(service_area_id=service_area_id)
        return qs

    def destroy(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        qr = self.get_object()
        deactivate_qr_code(qr_code=qr, actor=request.user, request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"], url_path="generate")
    def generate(self, request: Request) -> Response:
        serializer = GenerateQRCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        data = serializer.validated_data
        try:
            branch = Branch.objects.get(id=data["branch_id"])
        except (Branch.DoesNotExist, ValueError):
            raise ValidationError(
                {"branch_id": ["Invalid reference - object does not exist."]},
                code="INVALID_REFERENCE",
            ) from None
        verify_tenant_and_branch_access(request.user, branch)

        table = None
        if data.get("table_id"):
            try:
                table = DiningTable.objects.get(id=data["table_id"])
            except (DiningTable.DoesNotExist, ValueError):
                raise ValidationError(
                    {"table_id": ["Invalid reference - object does not exist."]},
                    code="INVALID_REFERENCE",
                ) from None
            verify_tenant_and_branch_access(request.user, table)

        service_area = None
        if data.get("service_area_id"):
            try:
                service_area = ServiceArea.objects.get(id=data["service_area_id"])
            except (ServiceArea.DoesNotExist, ValueError):
                raise ValidationError(
                    {"service_area_id": ["Invalid reference - object does not exist."]},
                    code="INVALID_REFERENCE",
                ) from None
            verify_tenant_and_branch_access(request.user, service_area)

        target_type = data.get("target_type", "TABLE")
        existing_qr = QRCode.objects.filter(
            branch=branch,
            target_type=target_type,
            table=table,
            service_area=service_area,
            is_active=True,
        ).first()
        if existing_qr:
            return Response(QRCodeSerializer(existing_qr).data, status=status.HTTP_200_OK)

        qr = generate_qr_code(
            branch=branch,
            target_type=target_type,
            table=table,
            service_area=service_area,
            actor=request.user,
            request=request,
        )
        return Response(QRCodeSerializer(qr).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="rotate")
    def rotate(self, request: Request, pk: str | None = None) -> Response:
        qr = self.get_object()
        qr = rotate_qr_code(qr_code=qr, actor=request.user, request=request)
        return Response(QRCodeSerializer(qr).data)

    @action(
        detail=True,
        methods=["get"],
        url_path="image",
        renderer_classes=[PNGRenderer, SVGRenderer],
    )
    def image(self, request: Request, pk: str | None = None) -> HttpResponse:
        qr = self.get_object()
        image_format = request.query_params.get("format", "png")
        try:
            size = int(request.query_params.get("size", 400))
        except (ValueError, TypeError):
            size = 400
        branded = str(request.query_params.get("branded", "false")).lower() in ("true", "1", "yes")
        color = request.query_params.get("color", "#000000")

        image_bytes, content_type = render_qr_image(
            qr_code=qr,
            image_format=image_format,
            size=size,
            branded=branded,
            color=color,
        )
        return HttpResponse(image_bytes, content_type=content_type)


class QRCodeSheetDataView(APIView):
    """Returns active QR codes data for print sheets."""

    permission_classes = [HasTenantPermission(Permission.QR_VIEW)]

    @extend_schema(
        responses={200: QRCodeSheetItemSerializer(many=True)},
        summary="Get QR code sheet data",
        description="Returns list of active QR codes with table, area, section names, and public URLs.",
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
        branch_id = request.query_params.get("branch")
        target_type = request.query_params.get("target_type")
        data = get_qr_sheet_data(tenant=tenant, branch_id=branch_id, target_type=target_type)
        return Response(data, status=status.HTTP_200_OK)


class LayoutTemplateListView(APIView):
    """List available layout templates with optional filter by venue_profile."""

    permission_classes = [HasTenantPermission(Permission.AREA_VIEW)]

    @extend_schema(
        responses={200: LayoutTemplateCatalogItemSerializer(many=True)},
        summary="List layout templates",
        description="Returns catalog of predefined layout templates for venue onboarding and layout setup.",
    )
    def get(self, request: Request) -> Response:
        profile = request.query_params.get("venue_profile")
        catalog = get_template_catalog()
        if profile:
            profile_upper = profile.upper()
            catalog = [t for t in catalog if profile_upper in t.get("recommended_profiles", [])]
        return Response(catalog, status=status.HTTP_200_OK)


class LayoutTemplateApplyView(APIView):
    """Atomic application or dry-run validation of a layout template onto a branch."""

    serializer_class = LayoutTemplateApplyResponseSerializer

    def get_permissions(self):
        # Requires area.manage + table.manage + floor.manage
        from apps.rbac.matrix import role_has_permission
        from apps.rbac.permissions import BasePermission

        class HasLayoutManagePermissions(BasePermission):
            def has_permission(self, req: Request, view: Any) -> bool:
                membership = getattr(req, "membership", None)
                if not membership or not membership.is_active:
                    return False
                return (
                    role_has_permission(membership.role, Permission.AREA_MANAGE)
                    and role_has_permission(membership.role, Permission.TABLE_MANAGE)
                    and role_has_permission(membership.role, Permission.FLOOR_MANAGE)
                )

        return [HasLayoutManagePermissions()]

    @extend_schema(
        responses={200: LayoutTemplateApplyResponseSerializer},
        summary="Apply layout template",
        description="Atomically creates areas, sections, and tables or counters from template. Pre-checks subscription entitlements.",
    )
    def post(self, request: Request, branch_id: str, key: str) -> Response:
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

        # Enforce deterministic isolation: foreign branch id returns 404
        try:
            branch = Branch.objects.get(pk=branch_id, tenant=tenant, is_active=True)
        except (Branch.DoesNotExist, ValueError):
            raise Http404("Branch not found.") from None

        # Check user branch scope if restricted
        verify_tenant_and_branch_access(request.user, branch, tenant=tenant)

        params = request.data.get("params") or {}
        dry_run = bool(request.data.get("dry_run", False))
        mode = request.data.get("mode", "new")

        result = apply_layout_template(
            branch=branch,
            key=key,
            params=params,
            dry_run=dry_run,
            mode=mode,
            actor=request.user,
            request=request,
        )
        return Response(result, status=status.HTTP_200_OK)


class PublicQRDetailView(APIView):
    """Public unauthenticated endpoint to resolve a scanned QR code token."""

    serializer_class = PublicQRDetailSerializer
    permission_classes = [AllowAny]
    throttle_classes = [AnonRateThrottle]

    def get(self, request: Request, token: str) -> Response:
        qr = get_public_qr_code(token)
        if not qr or not qr.is_active:
            raise Http404("QR code is invalid or deactivated.")

        tenant = qr.branch.tenant
        if not is_tenant_allowed(tenant):
            raise Http404("QR code is invalid or deactivated.")

        # Establish request-scoped tenant context
        set_current_tenant(tenant)
        request.tenant = tenant  # type: ignore[attr-defined]

        capabilities = getattr(qr.branch, "capabilities", None)
        active_session = (
            TableSession.objects.filter(table=qr.table, status=SessionStatus.OPEN).first()
            if qr.table
            else None
        )

        can_open = False
        requires_staff = False
        ordering_mode = QROrderingMode.ORDER_WITH_APPROVAL

        if capabilities:
            ordering_mode = capabilities.qr_ordering_mode
            if (
                capabilities.qr_session_policy == QRSessionPolicy.CUSTOMER_CAN_OPEN
                and capabilities.allows_qr_ordering
            ):
                can_open = True
            elif capabilities.qr_session_policy == QRSessionPolicy.STAFF_ONLY:
                requires_staff = True

        business_settings = getattr(tenant, "business_settings", None)
        logo_url = business_settings.logo_url if business_settings else ""
        brand_color = business_settings.brand_primary_color if business_settings else "#FF6A00"
        display_name = (
            business_settings.legal_name
            if business_settings and business_settings.legal_name
            else tenant.name
        )

        payload = {
            "tenant_name": tenant.name,
            "display_name": display_name,
            "tenant_logo_url": logo_url,
            "logo_url": logo_url,
            "brand_primary_color": brand_color,
            "branch_name": qr.branch.name,
            "area_name": (
                qr.table.section.service_area.name
                if (qr.table and qr.table.section and qr.table.section.service_area)
                else (qr.service_area.name if qr.service_area else "")
            ),
            "table_label": qr.table.label if qr.table else "",
            "ordering_mode": ordering_mode,
            "active_session_status": active_session.status if active_session else None,
            "can_open_session": can_open,
            "open_table_requires_staff": requires_staff,
        }
        return Response(PublicQRDetailSerializer(payload).data)


class PublicQROpenSessionView(APIView):
    """Public unauthenticated endpoint for diner to open or rejoin a table session."""

    serializer_class = PublicQROpenSessionSerializer
    permission_classes = [AllowAny]
    throttle_classes = [AnonRateThrottle]

    @extend_schema(
        request=PublicQROpenSessionSerializer,
        responses={
            200: PublicQROpenSessionResponseSerializer,
            201: PublicQROpenSessionResponseSerializer,
        },
    )
    def post(self, request: Request, token: str) -> Response:
        qr = get_public_qr_code(token)
        if not qr or not qr.table:
            raise Http404("QR code is invalid or not associated with a dining table.")

        tenant = qr.branch.tenant
        if not is_tenant_allowed(tenant):
            raise Http404("Venue is currently unavailable.")

        # Establish request-scoped tenant context
        set_current_tenant(tenant)
        request.tenant = tenant  # type: ignore[attr-defined]

        capabilities = getattr(qr.branch, "capabilities", None)
        if capabilities and (
            capabilities.qr_session_policy == QRSessionPolicy.STAFF_ONLY
            or not capabilities.allows_qr_ordering
        ):
            return Response(
                {
                    "detail": "This table requires staff to open a session.",
                    "code": "STAFF_ACTION_REQUIRED",
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = PublicQROpenSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        guest_count = serializer.validated_data.get("guest_count", 1)

        # Check if table already has an active session (multi-diner rejoin)
        existing_session = TableSession.objects.filter(
            table=qr.table,
            status=SessionStatus.OPEN,
        ).first()

        http_status: int = status.HTTP_200_OK
        if existing_session:
            session = existing_session
        else:
            session = open_session(
                branch=qr.branch,
                table=qr.table,
                opened_via=OpenedVia.QR_CUSTOMER,
                guest_count=guest_count,
                actor=None,
                request=request,
            )
            http_status = status.HTTP_201_CREATED

        signer = TimestampSigner(salt="qr-session")
        session_token = signer.sign(session.session_code)

        response_data = {
            "session_code": session.session_code,
            "session_token": session_token,
            "status": session.status,
            "guest_count": session.guest_count,
        }
        return Response(
            PublicQROpenSessionResponseSerializer(response_data).data, status=http_status
        )


class QRCodeAnalyticsView(APIView):
    """Stage D5: Privacy-safe daily QR scan counts, orders, and conversion by table and day."""

    permission_classes = [IsAuthenticated, HasTenantPermission(Permission.QR_VIEW)]

    def get(self, request: Request) -> Response:
        from apps.orders.models import Order, OrderSource
        from apps.venues.models import QRDailyScan

        tenant = getattr(request, "tenant", None)
        if not tenant:
            return Response({"rows": []})

        scans = (
            QRDailyScan.objects.filter(tenant=tenant)
            .select_related("qr_code", "qr_code__table", "branch")
            .order_by("-scan_date")[:200]
        )
        rows = []
        for s in scans:
            table_label = (
                s.qr_code.table.label
                if s.qr_code.table
                else (s.qr_code.service_area.name if s.qr_code.service_area else "Counter")
            )
            orders_count = Order.objects.filter(
                tenant=tenant,
                branch=s.branch,
                source=OrderSource.QR,
                placed_at__date=s.scan_date,
            ).count()
            conversion_pct = (
                round((orders_count * 100.0) / s.scan_count, 1) if s.scan_count > 0 else 0.0
            )
            rows.append(
                {
                    "scan_date": s.scan_date.isoformat(),
                    "branch_name": s.branch.name,
                    "table_label": table_label,
                    "scan_count": s.scan_count,
                    "orders_count": orders_count,
                    "conversion_percent": conversion_pct,
                }
            )
        return Response({"rows": rows})


class TableReservationViewSet(viewsets.ModelViewSet):
    """CRUD and seating action for advance table reservations."""

    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    serializer_class = TableReservationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self) -> Any:
        qs = TableReservation.objects.all().select_related("table", "branch")
        status_param = self.request.query_params.get("status")
        if status_param:
            qs = qs.filter(status=status_param)
        return qs.order_by("reserved_for")

    def perform_create(self, serializer: Any) -> None:
        tenant = getattr(self.request, "tenant", None) or get_current_tenant()
        branch = serializer.validated_data.get("branch")
        verify_tenant_and_branch_access(self.request.user, branch)
        instance = serializer.save(tenant=tenant)
        if instance.table and instance.table.status == "AVAILABLE":
            instance.table.status = "RESERVED"
            instance.table.save(update_fields=["status", "updated_at"])
        if instance.guest_phone:
            try:
                from django.utils import timezone as dj_tz
                from apps.orders.models import Customer
                from apps.orders.whatsapp_service import (
                    is_whatsapp_configured,
                    send_whatsapp_table_reservation,
                )

                clean_phone = "".join(ch for ch in str(instance.guest_phone) if ch.isdigit())[-10:]
                if len(clean_phone) == 10 and tenant is not None:
                    Customer.objects.get_or_create(
                        tenant=tenant,
                        phone=clean_phone,
                        defaults={"name": instance.guest_name or "Guest", "consent_given": True},
                    )

                if is_whatsapp_configured():
                    local_dt = dj_tz.localtime(instance.reserved_for)
                    send_whatsapp_table_reservation(
                        phone=instance.guest_phone,
                        guest_name=instance.guest_name,
                        restaurant_name=getattr(tenant, "name", "") or instance.branch.name,
                        table_label=instance.table.label if instance.table else "Any Table",
                        party_size=instance.party_size,
                        reserved_for_str=local_dt.strftime("%d %b, %I:%M %p"),
                    )
            except Exception:
                pass

    @action(detail=True, methods=["post"], url_path="seat")
    def seat(self, request: Request, pk: str | None = None) -> Response:
        reservation = self.get_object()
        reservation.status = TableReservation.ReservationStatus.SEATED
        reservation.save(update_fields=["status", "updated_at"])
        if reservation.table:
            reservation.table.status = "OCCUPIED"
            reservation.table.save(update_fields=["status", "updated_at"])
        return Response(TableReservationSerializer(reservation).data)

    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request: Request, pk: str | None = None) -> Response:
        reservation = self.get_object()
        reservation.status = TableReservation.ReservationStatus.CANCELLED
        reservation.save(update_fields=["status", "updated_at"])
        if reservation.table and reservation.table.status == "RESERVED":
            reservation.table.status = "AVAILABLE"
            reservation.table.save(update_fields=["status", "updated_at"])
        return Response(TableReservationSerializer(reservation).data)
