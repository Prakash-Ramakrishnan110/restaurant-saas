from django.urls import path

from apps.subscriptions.views import (
    AdminPlanRequestApproveView,
    AdminPlanRequestListView,
    AdminPlanRequestRejectView,
    AdminTenantSubscriptionUpdateView,
    EntitlementsView,
    PlanChangeRequestCreateView,
    PlanDetailView,
    PlanListView,
)

urlpatterns = [
    path("plans/", PlanListView.as_view(), name="plans-list"),
    path("plans/<uuid:pk>/", PlanDetailView.as_view(), name="plan-detail"),
    path("entitlements/", EntitlementsView.as_view(), name="entitlements-summary"),
    path("request-change/", PlanChangeRequestCreateView.as_view(), name="plan-change-request"),
    path("admin/requests/", AdminPlanRequestListView.as_view(), name="admin-plan-requests"),
    path(
        "admin/requests/<uuid:pk>/approve/",
        AdminPlanRequestApproveView.as_view(),
        name="admin-plan-request-approve",
    ),
    path(
        "admin/requests/<uuid:pk>/reject/",
        AdminPlanRequestRejectView.as_view(),
        name="admin-plan-request-reject",
    ),
    path(
        "admin/tenants/<uuid:pk>/subscription/",
        AdminTenantSubscriptionUpdateView.as_view(),
        name="admin-tenant-subscription-update",
    ),
]
