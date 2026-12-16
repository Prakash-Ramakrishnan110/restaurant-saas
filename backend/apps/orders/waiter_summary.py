from django.db.models import Q
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.orders.models import Order, ServiceRequest
from apps.venues.models import DiningTable, ServiceArea, StaffSectionAssignment


class WaiterSummaryView(APIView):
    """Server-computed summary counts for Waiter Dashboard & Tables filter chips."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        tenant = getattr(request, "tenant", None)
        branch_id = request.query_params.get("branch") or request.query_params.get("branch_id")

        tables_qs = DiningTable.objects.filter(is_active=True)
        areas_qs = ServiceArea.objects.filter(is_active=True)
        orders_qs = Order.objects.all()
        requests_qs = ServiceRequest.objects.filter(status="PENDING")

        if tenant is not None:
            tables_qs = tables_qs.filter(branch__tenant=tenant)
            areas_qs = areas_qs.filter(branch__tenant=tenant)
            orders_qs = orders_qs.filter(branch__tenant=tenant)
            requests_qs = requests_qs.filter(branch__tenant=tenant)

        if branch_id:
            tables_qs = tables_qs.filter(branch_id=branch_id)
            areas_qs = areas_qs.filter(branch_id=branch_id)
            orders_qs = orders_qs.filter(branch_id=branch_id)
            requests_qs = requests_qs.filter(branch_id=branch_id)

        parcel_assigned_to_me = areas_qs.filter(assigned_waiter__user=request.user).exists()
        any_parcel_assigned = areas_qs.filter(assigned_waiter__isnull=False).exists()
        include_parcel = parcel_assigned_to_me or not any_parcel_assigned

        if tables_qs.filter(assigned_waiter__user=request.user).exists():
            tables_qs = tables_qs.filter(assigned_waiter__user=request.user)
            order_filter = Q(table_session__table__assigned_waiter__user=request.user)
            if include_parcel:
                order_filter |= Q(order_workflow="COUNTER_TOKEN")
            orders_qs = orders_qs.filter(order_filter)
            requests_qs = requests_qs.filter(table__assigned_waiter__user=request.user)
        else:
            assigned_sections = list(
                StaffSectionAssignment.objects.filter(
                    membership__user=request.user
                ).values_list("section_id", flat=True)
            )
            if assigned_sections:
                tables_qs = tables_qs.filter(section_id__in=assigned_sections)
                order_filter = Q(table_session__table__section_id__in=assigned_sections)
                if include_parcel:
                    order_filter |= Q(order_workflow="COUNTER_TOKEN")
                orders_qs = orders_qs.filter(order_filter)
                requests_qs = requests_qs.filter(table__section_id__in=assigned_sections)
            elif any_parcel_assigned and not parcel_assigned_to_me:
                orders_qs = orders_qs.exclude(order_workflow="COUNTER_TOKEN")

        total_tables = tables_qs.count()
        available_tables = tables_qs.filter(status="AVAILABLE").count()
        occupied_tables = tables_qs.filter(status="OCCUPIED").count()
        reserved_tables = tables_qs.filter(status="RESERVED").count()

        active_orders = orders_qs.filter(status__in=["PLACED", "PREPARING", "READY"]).count()
        ready_orders = orders_qs.filter(status="READY").count()
        pending_guest_requests = requests_qs.count()

        return Response(
            {
                "total_tables": total_tables,
                "available_tables": available_tables,
                "occupied_tables": occupied_tables,
                "reserved_tables": reserved_tables,
                "active_orders": active_orders,
                "ready_orders": ready_orders,
                "pending_guest_requests": pending_guest_requests,
            }
        )
