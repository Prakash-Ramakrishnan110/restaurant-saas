from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import HasBranchRole
from apps.orders.models import Order, ServiceRequest
from apps.venues.models import Table


class WaiterSummaryView(APIView):
    """Server-computed summary counts for Waiter Dashboard & Tables filter chips."""

    permission_classes = [
        IsAuthenticated,
        HasBranchRole("WAITER", "CASHIER", "BRANCH_MANAGER", "OWNER"),
    ]

    def get(self, request):
        tenant = getattr(request, "tenant", None)
        branch_id = request.query_params.get("branch") or request.query_params.get("branch_id")

        tables_qs = Table.objects.filter(is_active=True)
        orders_qs = Order.objects.all()
        requests_qs = ServiceRequest.objects.filter(status="PENDING")

        if tenant is not None:
            tables_qs = tables_qs.filter(branch__tenant=tenant)
            orders_qs = orders_qs.filter(branch__tenant=tenant)
            requests_qs = requests_qs.filter(branch__tenant=tenant)

        if branch_id:
            tables_qs = tables_qs.filter(branch_id=branch_id)
            orders_qs = orders_qs.filter(branch_id=branch_id)
            requests_qs = requests_qs.filter(branch_id=branch_id)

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
