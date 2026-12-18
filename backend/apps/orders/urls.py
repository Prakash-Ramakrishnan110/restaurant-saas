from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.orders.expense_views import DailyExpenseDetailView, DailyExpenseListCreateView
from apps.orders.loyalty_views import (
    PublicOrderStampClaimView,
    PublicStampCardDetailView,
    PublicStampJoinView,
    PublicStampProgramView,
    StaffStampActionView,
    StaffStampCardListView,
    StampProgramView,
)
from apps.orders.views import (
    BillingViewSet,
    CustomerViewSet,
    DailyClosingWhatsAppView,
    InvoiceViewSet,
    KDSViewSet,
    OrderFeedbackViewSet,
    OrderViewSet,
    ServiceRequestViewSet,
    ShiftCloseoutViewSet,
    WaiterActivityView,
    WSTicketView,
)
from apps.orders.whatsapp_webhook import PublicEBillView, WhatsAppWebhookView

router = DefaultRouter()
router.register(r"kds", KDSViewSet, basename="kds")
router.register(r"service-requests", ServiceRequestViewSet, basename="service-requests")
router.register(r"feedback", OrderFeedbackViewSet, basename="order-feedback")
router.register(r"customers", CustomerViewSet, basename="customers")
router.register(r"billing", BillingViewSet, basename="billing")
router.register(r"invoices", InvoiceViewSet, basename="invoices")
router.register(r"shifts", ShiftCloseoutViewSet, basename="shifts")
router.register(r"", OrderViewSet, basename="orders")

urlpatterns = [
    path("ws-ticket/", WSTicketView.as_view(), name="orders-ws-ticket"),
    path("waiter-activity/", WaiterActivityView.as_view(), name="orders-waiter-activity"),
    path("closing-whatsapp/", DailyClosingWhatsAppView.as_view(), name="orders-closing-whatsapp"),
    path("public/ebill/<uuid:invoice_id>/", PublicEBillView.as_view(), name="public-ebill"),
    path("whatsapp/webhook/", WhatsAppWebhookView.as_view(), name="whatsapp-webhook"),
    path("loyalty/program/", StampProgramView.as_view(), name="loyalty-program"),
    path("loyalty/cards/", StaffStampCardListView.as_view(), name="loyalty-cards-list"),
    path(
        "loyalty/cards/<str:card_code>/stamp/",
        StaffStampActionView.as_view(),
        name="loyalty-card-stamp",
    ),
    path(
        "public/loyalty/<slug:tenant_slug>/",
        PublicStampProgramView.as_view(),
        name="public-loyalty-program",
    ),
    path(
        "public/loyalty/<slug:tenant_slug>/join/",
        PublicStampJoinView.as_view(),
        name="public-loyalty-join",
    ),
    path(
        "public/loyalty/card/<str:card_code>/",
        PublicStampCardDetailView.as_view(),
        name="public-loyalty-card",
    ),
    path(
        "public/loyalty/order/<str:tracking_token>/claim/",
        PublicOrderStampClaimView.as_view(),
        name="public-loyalty-order-claim",
    ),
    path("expenses/", DailyExpenseListCreateView.as_view(), name="daily-expenses-list"),
    path("expenses/<uuid:pk>/", DailyExpenseDetailView.as_view(), name="daily-expenses-detail"),
    path("", include(router.urls)),
]
