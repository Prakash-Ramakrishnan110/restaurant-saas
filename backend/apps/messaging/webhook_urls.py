from django.urls import path

from apps.messaging.views import WhatsAppWebhookView

urlpatterns = [
    path("webhook/", WhatsAppWebhookView.as_view(), name="wa-webhook"),
]
