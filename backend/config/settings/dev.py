from .base import *  # noqa: F403
from .base import WA_APP_SECRET as _BASE_WA_APP_SECRET
from .base import WA_CLIENT_BACKEND as _BASE_WA_CLIENT_BACKEND
from .base import WA_VERIFY_TOKEN as _BASE_WA_VERIFY_TOKEN

DEBUG = True
ALLOWED_HOSTS = ["*"]

CORS_ALLOW_CREDENTIALS = True
CORS_ALLOWED_ORIGINS = [
    "http://localhost",
    "https://localhost",
    "capacitor://localhost",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]
CSRF_TRUSTED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]

REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {  # noqa: F405
    "anon": "10000/minute",
    "user": "10000/minute",
    "login_ip": "10000/minute",
    "login_email": "10000/minute",
    "change_password": "10000/minute",
    "public_qr_ip": "10000/minute",
    "public_qr_token": "10000/minute",
    "public_order_track": "10000/minute",
    "wa_webhook_ip": "10000/minute",
    "wa_order_ip": "10000/minute",
    "wa_order_customer": "10000/minute",
}

PUBLIC_QR_ORDER_LIMITS = {  # noqa: F405
    **PUBLIC_QR_ORDER_LIMITS,  # noqa: F405
    "MAX_OPEN_QR_ORDERS_PER_SESSION": 15,
    "MAX_QR_ORDERS_PER_10_MIN": 50,
}

DATABASES["default"]["CONN_MAX_AGE"] = 60  # noqa: F405

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
    *PASSWORD_HASHERS,  # noqa: F405
]

# Safe dev/simulator defaults when WA_CLIENT_BACKEND=fake (zero real network sends or phone numbers)
if _BASE_WA_CLIENT_BACKEND == "fake":
    if not _BASE_WA_APP_SECRET:
        WA_APP_SECRET = "dev-wa-app-secret"
    if not _BASE_WA_VERIFY_TOKEN:
        WA_VERIFY_TOKEN = "dev-wa-verify-token-at-least-32-chars-long"
