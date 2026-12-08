from datetime import timedelta
from pathlib import Path

import environ
from corsheaders.defaults import default_headers

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env()
# Read .env file from root or backend if present
environ.Env.read_env(BASE_DIR.parent / ".env")
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env.str(
    "SECRET_KEY", default="django-insecure-default-dev-key-change-in-production-1234567890"
)
DEBUG = env.bool("DEBUG", default=False)
ALLOWED_HOSTS = env.list(
    "ALLOWED_HOSTS",
    default=["*", ".railway.app", ".up.railway.app", "localhost", "127.0.0.1", "0.0.0.0"],
)

# Application definition
DJANGO_APPS = [
    "daphne",  # ASGI / Channels server integration must precede django.contrib.staticfiles
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
]

THIRD_PARTY_APPS = [
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "drf_spectacular",
    "channels",
]

LOCAL_APPS = [
    "apps.core",
    "apps.tenants",
    "apps.accounts",
    "apps.rbac",
    "apps.audit",
    "apps.subscriptions",
    "apps.venues",
    "apps.menu",
    "apps.orders",
    "apps.inventory",
    "apps.messaging",
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "apps.core.middleware.SecurityHeadersMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.core.middleware.TenantContextMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# Custom user model
AUTH_USER_MODEL = "accounts.User"

# Password hashing using Argon2 as primary
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
    "django.contrib.auth.hashers.BCryptSHA256PasswordHasher",
]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Database configuration
# Database configuration - supports DATABASE_URL, DATABASE_PRIVATE_URL, DATABASE_PUBLIC_URL,
# Railway PG* variables, or local development defaults
_db_url = (
    env.str("DATABASE_URL", default="").strip()
    or env.str("DATABASE_PRIVATE_URL", default="").strip()
    or env.str("DATABASE_PUBLIC_URL", default="").strip()
)
# If unrendered Railway template like ${{...}}, treat as empty
if _db_url.startswith("${{"):
    _db_url = ""

if not _db_url:
    _pg_host = env.str("PGHOST", default="").strip() or env.str("DB_HOST", default="").strip()
    if _pg_host and not _pg_host.startswith("${{"):
        _pg_user = env.str("PGUSER", default=env.str("DB_USER", default="postgres")).strip()
        _pg_pass = env.str("PGPASSWORD", default=env.str("DB_PASSWORD", default="postgres")).strip()
        _pg_port = env.int("PGPORT", default=env.int("DB_PORT", default=5432))
        _pg_name = env.str("PGDATABASE", default=env.str("DB_NAME", default="fusion_saas")).strip()
        _db_url = f"postgres://{_pg_user}:{_pg_pass}@{_pg_host}:{_pg_port}/{_pg_name}"
    else:
        POSTGRES_HOST_PORT = env.int("POSTGRES_HOST_PORT", default=5436)
        _db_url = f"postgres://{env.str('DB_USER', 'postgres')}:{env.str('DB_PASSWORD', 'postgres')}@{env.str('DB_HOST', '127.0.0.1')}:{env.int('DB_PORT', POSTGRES_HOST_PORT)}/{env.str('DB_NAME', 'fusion_saas')}"

DATABASES = {"default": env.db_url_config(_db_url)}


def enforce_non_prod_db_guard(
    env_name: str, db_host: str, prod_hosts: list[str] | None = None
) -> None:
    """Refuse to start local/dev/test against Railway or configured PROD_HOSTS database hosts."""
    clean_env = (env_name or "").strip().lower()
    if clean_env not in ("local", "development", "dev", "test"):
        return
    host_l = (db_host or "").strip().lower()
    if not host_l:
        return
    blocked = [h.strip().lower() for h in (prod_hosts or []) if h and h.strip()]
    if "railway.app" in host_l or "rlwy.net" in host_l or any(b in host_l for b in blocked):
        raise RuntimeError(
            f"REFUSING TO START: ENV={clean_env!r} must not connect to production DB host {host_l!r}."
        )


_runtime_env = env.str("ENV", default="").strip().lower()
if not _runtime_env:
    _dsm = env.str("DJANGO_SETTINGS_MODULE", default="")
    if _dsm.endswith(".dev"):
        _runtime_env = "development"
    elif _dsm.endswith(".test"):
        _runtime_env = "test"
_prod_hosts = env.list("PROD_HOSTS", default=["servemyfood.up.railway.app", "api.servemyfood.in"])
enforce_non_prod_db_guard(_runtime_env, str(DATABASES["default"].get("HOST", "")), _prod_hosts)

# Redis & Channels Layer
REDIS_URL = (
    env.str("REDIS_URL", default="").strip()
    or env.str("REDIS_PRIVATE_URL", default="").strip()
    or env.str("REDIS_PUBLIC_URL", default="").strip()
    or env.str("CELERY_BROKER_URL", default="").strip()
)
if not REDIS_URL or REDIS_URL.startswith("${{"):
    _redis_host = env.str("REDISHOST", default="").strip()
    if _redis_host and not _redis_host.startswith("${{"):
        _redis_port = env.int("REDISPORT", default=6379)
        _redis_pass = env.str("REDISPASSWORD", default="").strip()
        _redis_user = env.str("REDISUSER", default="default").strip()
        if _redis_pass:
            REDIS_URL = f"redis://{_redis_user}:{_redis_pass}@{_redis_host}:{_redis_port}/0"
        else:
            REDIS_URL = f"redis://{_redis_host}:{_redis_port}/0"
    else:
        REDIS_URL = "redis://127.0.0.1:6379/0"

CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {
            "hosts": [REDIS_URL],
        },
    },
}

# Celery settings
CELERY_BROKER_URL = env.str("CELERY_BROKER_URL", default=REDIS_URL)
CELERY_RESULT_BACKEND = env.str("CELERY_RESULT_BACKEND", default=REDIS_URL)
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = env.str("DEFAULT_TIMEZONE", default="Asia/Kolkata")
CELERY_BEAT_SCHEDULE = {
    "expire-idle-sessions-every-30-minutes": {
        "task": "apps.core.tasks.expire_idle_sessions_task",
        "schedule": 1800.0,
    },
    "wa-pending-approval-reminders": {
        "task": "apps.messaging.tasks.send_pending_approval_reminders_task",
        "schedule": 60.0,
    },
    "wa-customer-pii-retention": {
        "task": "apps.messaging.tasks.run_pii_retention_task",
        "schedule": 86400.0,
    },
}

# CORS & CSRF
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = [
    *default_headers,
    "idempotency-key",
    "x-tenant-id",
    "x-client",
]
CORS_ALLOWED_ORIGINS = env.list(
    "CORS_ALLOWED_ORIGINS",
    default=["http://localhost:5173", "http://127.0.0.1:5173"],
)
CSRF_TRUSTED_ORIGINS = env.list(
    "CSRF_TRUSTED_ORIGINS",
    default=["http://localhost:5173", "http://127.0.0.1:5173"],
)

# Internationalization
LANGUAGE_CODE = "en-us"
TIME_ZONE = env.str("DEFAULT_TIMEZONE", default="Asia/Kolkata")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / "media"
PUBLIC_MENU_BASE_URL = env("PUBLIC_MENU_BASE_URL", default="http://localhost:5173/q")

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# REST Framework settings
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.StandardResultsSetPagination",
    "PAGE_SIZE": 20,
    "EXCEPTION_HANDLER": "apps.core.exceptions.custom_exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "100/minute",
        "user": "1000/minute",
        "login_ip": "10/minute",
        "login_email": "5/minute",
        "change_password": "5/minute",
        "public_qr_ip": "30/minute",
        "public_qr_token": "20/minute",
        "public_order_track": "60/minute",
        "wa_webhook_ip": "60/minute",
        "wa_order_ip": "20/minute",
        "wa_order_customer": "20/minute",
        "device_register": "30/minute",
        "test_push": "3/minute",
    },
}

PUBLIC_QR_ORDER_LIMITS = {
    "MAX_LINES_PER_ORDER": env.int("QR_MAX_LINES_PER_ORDER", default=30),
    "MIN_QTY_PER_LINE": env.int("QR_MIN_QTY_PER_LINE", default=1),
    "MAX_QTY_PER_LINE": env.int("QR_MAX_QTY_PER_LINE", default=10),
    "MAX_LINE_NOTE_CHARS": env.int("QR_MAX_LINE_NOTE_CHARS", default=200),
    "MAX_ORDER_NOTE_CHARS": env.int("QR_MAX_ORDER_NOTE_CHARS", default=300),
    "MAX_OPEN_QR_ORDERS_PER_SESSION": env.int("QR_MAX_OPEN_ORDERS_PER_SESSION", default=3),
    "MAX_QR_ORDERS_PER_10_MIN": env.int("QR_MAX_ORDERS_PER_10_MIN", default=10),
    "MAX_ORDER_TOTAL_PAISE": env.int("QR_MAX_ORDER_TOTAL_PAISE", default=1_000_000),
    "TRACKING_EXPIRE_HOURS": env.int("QR_TRACKING_EXPIRE_HOURS", default=12),
}

# SimpleJWT settings
ACCESS_TOKEN_LIFETIME = timedelta(minutes=env.int("ACCESS_TOKEN_LIFETIME_MINUTES", default=15))
REFRESH_TOKEN_LIFETIME = timedelta(days=env.int("REFRESH_TOKEN_LIFETIME_DAYS", default=7))
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": ACCESS_TOKEN_LIFETIME,
    "REFRESH_TOKEN_LIFETIME": REFRESH_TOKEN_LIFETIME,
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "ALGORITHM": "HS256",
    "SIGNING_KEY": env.str("JWT_SIGNING_KEY", default=SECRET_KEY),
    "AUTH_HEADER_TYPES": ("Bearer",),
    "AUTH_HEADER_NAME": "HTTP_AUTHORIZATION",
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}

# Cookie Settings for Refresh Token
REFRESH_COOKIE_NAME = "refresh_token"
COOKIE_SECURE = env.bool("COOKIE_SECURE", default=False)

# Native Android Staff App Settings
NATIVE_ALLOWED_ROLES = env.list(
    "NATIVE_ALLOWED_ROLES",
    default=["OWNER", "BRANCH_MANAGER", "CASHIER", "WAITER", "KITCHEN"],
)
ANDROID_APP_CONFIG = {
    "minimum_version_code": env.int("ANDROID_MINIMUM_VERSION_CODE", default=1),
    "latest_version_code": env.int("ANDROID_LATEST_VERSION_CODE", default=1),
    "download_url": env.str("ANDROID_DOWNLOAD_URL", default=""),
    "maintenance_message": env.str("ANDROID_MAINTENANCE_MESSAGE", default=""),
}
COOKIE_SAMESITE = env.str("COOKIE_SAMESITE", default="Lax")
COOKIE_PATH = "/api/v1/auth/"

# Frontend URL for QR codes and client links
FRONTEND_URL = env.str("FRONTEND_URL", default="http://localhost:3000")

# --- WhatsApp Cloud API (Central Bill Receipt) ---
WHATSAPP_ACCESS_TOKEN = env.str("WHATSAPP_ACCESS_TOKEN", default="")
WHATSAPP_PHONE_NUMBER_ID = env.str("WHATSAPP_PHONE_NUMBER_ID", default="")
WHATSAPP_BILL_TEMPLATE_NAME = env.str(
    "WHATSAPP_BILL_TEMPLATE_NAME", default="servemyfood_bill_receipt"
)
WHATSAPP_ORDER_READY_TEMPLATE_NAME = env.str(
    "WHATSAPP_ORDER_READY_TEMPLATE_NAME", default="servemyfood_order_ready"
)
WHATSAPP_OFFER_TEMPLATE_NAME = env.str(
    "WHATSAPP_OFFER_TEMPLATE_NAME", default="servemyfood_special_offer"
)
WHATSAPP_API_VERSION = env.str("WHATSAPP_API_VERSION", default="v22.0")

# --- WhatsApp Ordering Phase 3 (Single Platform WABA) ---
WA_CLIENT_BACKEND = env.str("WA_CLIENT_BACKEND", default="fake")
WA_PHONE_NUMBER_ID = env.str("WA_PHONE_NUMBER_ID", default="")
WA_DISPLAY_NUMBER = env.str("WA_DISPLAY_NUMBER", default="")
WA_ACCESS_TOKEN = env.str("WA_ACCESS_TOKEN", default="")
WA_APP_SECRET = env.str("WA_APP_SECRET", default="")
WA_VERIFY_TOKEN = env.str("WA_VERIFY_TOKEN", default="")
WA_FIELD_ENCRYPTION_KEY = env.str("WA_FIELD_ENCRYPTION_KEY", default="")
WA_APP_URL = env.str("WA_APP_URL", default="http://localhost:5173").rstrip("/")
WA_CONFIRM_TEMPLATE_NAME = env.str("WA_CONFIRM_TEMPLATE_NAME", default="servemyfood_order_received")
WA_OUT_FOR_DELIVERY_TEMPLATE_NAME = env.str(
    "WA_OUT_FOR_DELIVERY_TEMPLATE_NAME", default="servemyfood_out_for_delivery"
)
WA_PICKUP_TEMPLATE_NAME = env.str("WA_PICKUP_TEMPLATE_NAME", default="order_pickup")
WA_RECEIPT_TEMPLATE_NAME = env.str("WA_RECEIPT_TEMPLATE_NAME", default="servemyfood_bill_receipt")
WA_REJECTED_TEMPLATE_NAME = env.str(
    "WA_REJECTED_TEMPLATE_NAME", default="servemyfood_order_rejected"
)

# drf-spectacular settings
SPECTACULAR_SETTINGS = {
    "TITLE": "Fusion Engine Restaurant SaaS API",
    "DESCRIPTION": "Multi-tenant Restaurant Management SaaS backend foundation API",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
    "SCHEMA_PATH_PREFIX": r"/api/v[0-9]+",
    "ENUM_NAME_OVERRIDES": {
        "TenantStatus": "apps.tenants.models.Tenant.Status",
        "BusinessType": "apps.tenants.models.Tenant.BusinessType",
        "TaxMode": "apps.tenants.models.BusinessSettings.TaxMode",
        "VenueProfile": "apps.tenants.models.Branch.VenueProfile",
        "MembershipRole": "apps.rbac.constants.Role.CHOICES",
        "SubscriptionStatus": "apps.subscriptions.models.SubscriptionStatus",
        "TableStatus": "apps.venues.constants.TableStatus",
        "SessionStatus": "apps.venues.constants.SessionStatus",
        "OpenedVia": "apps.venues.constants.OpenedVia",
        "AreaType": "apps.venues.constants.AreaType",
        "TableType": "apps.venues.constants.TableType",
        "TableShape": "apps.venues.constants.TableShape",
        "PaymentTiming": "apps.venues.constants.PaymentTiming",
        "QrOrderingMode": "apps.venues.constants.QROrderingMode",
        "QrSessionPolicy": "apps.venues.constants.QRSessionPolicy",
        "QRTargetType": "apps.venues.constants.QRTargetType",
        "OrderWorkflow": "apps.venues.constants.OrderWorkflow",
    },
}
