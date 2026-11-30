from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.orders.views import (
    BillingViewSet,
    CustomerViewSet,
    InvoiceViewSet,
    KDSViewSet,
    OrderFeedbackViewSet,
    OrderViewSet,
    ServiceRequestViewSet,
    ShiftCloseoutViewSet,
    WSTicketView,
)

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
    path("", include(router.urls)),
]
