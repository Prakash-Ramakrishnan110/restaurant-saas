from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import SECRET_KEY, env

DEBUG = False

if not SECRET_KEY or SECRET_KEY.startswith("django-insecure-default-dev-key"):
    raise ImproperlyConfigured(
        "SECRET_KEY must be set to a strong, unique value in production."
    )

ALLOWED_HOSTS = env.list(
    "ALLOWED_HOSTS",
    default=[
        "servemyfood.fusionengine.in",
        "servemyfood.up.railway.app",
        "api.servemyfood.in",
        "localhost",
    ],
)

CSRF_TRUSTED_ORIGINS = env.list(
    "CSRF_TRUSTED_ORIGINS",
    default=[
        "https://servemyfood.fusionengine.in",
        "https://servemyfood.up.railway.app",
        "https://app.servemyfood.in",
        "https://localhost",
        "capacitor://localhost",
    ],
)

CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = env.list(
    "CORS_ALLOWED_ORIGINS",
    default=[
        "https://servemyfood.fusionengine.in",
        "https://servemyfood.up.railway.app",
        "https://app.servemyfood.in",
        "https://localhost",
        "capacitor://localhost",
    ],
)

COOKIE_SECURE = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_BROWSER_XSS_FILTER = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
X_FRAME_OPTIONS = "DENY"
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
USE_X_FORWARDED_HOST = True
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = env.bool("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=False)
SECURE_HSTS_PRELOAD = False
ENABLE_API_DOCS = env.bool("ENABLE_API_DOCS", default=False)
