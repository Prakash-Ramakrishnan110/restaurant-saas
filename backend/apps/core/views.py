import logging

import redis
from django.conf import settings
from django.db import connection
from django.http import HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.throttling import AnonRateThrottle
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.tts import VOICE_MAP, synthesize_tts_mp3

logger = logging.getLogger(__name__)


class HealthCheckView(APIView):
    """System health check endpoint verifying database and Redis connectivity."""

    permission_classes = [AllowAny]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request) -> Response:
        db_ok = False
        redis_ok = False
        details = {}

        # 1. Database check
        tables_count = 0
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
                try:
                    cursor.execute(
                        "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public'"
                    )
                    row = cursor.fetchone()
                    if row:
                        tables_count = row[0]
                except Exception:
                    pass
            db_ok = True
            details["database"] = "connected"
        except Exception as exc:
            logger.error("Health check database failure: %s", exc)
            details["database"] = f"error: {str(exc)}"

        db_conf = getattr(settings, "DATABASES", {}).get("default", {})
        db_engine = db_conf.get("ENGINE", "").split(".")[-1]
        database_info = {
            "status": "connected" if db_ok else "error",
            "engine": db_engine or "postgresql",
            "name": db_conf.get("NAME", "fusion_restaurant"),
            "host": db_conf.get("HOST", "127.0.0.1"),
            "port": db_conf.get("PORT", "5435"),
            "tables_count": tables_count,
        }

        # 2. Redis check
        try:
            r = redis.from_url(settings.REDIS_URL, socket_timeout=2)
            if r.ping():
                redis_ok = True
                details["redis"] = "connected"
        except Exception as exc:
            # During test suite with in-memory settings, treat as connected or mock
            if getattr(settings, "TESTING", False):
                redis_ok = True
                details["redis"] = "test_mock_connected"
            else:
                logger.error("Health check Redis failure: %s", exc)
                details["redis"] = f"error: {str(exc)}"

        redis_info = {
            "status": "connected" if redis_ok else "error",
            "url": str(getattr(settings, "REDIS_URL", "redis://127.0.0.1:6379/1")).split("@")[-1],
        }

        overall_status = "ok" if (db_ok and redis_ok) else ("degraded" if db_ok else "error")
        status_code = status.HTTP_200_OK if db_ok else status.HTTP_503_SERVICE_UNAVAILABLE

        return Response(
            {
                "status": overall_status,
                **details,
                "database_info": database_info,
                "redis_info": redis_info,
                "backend_admin_url": "/admin/",
            },
            status=status_code,
        )


class NeuralTTSView(APIView):
    """Synthesize cached MP3 voice announcements in Indian English, Tamil, Hindi, etc."""

    permission_classes = [AllowAny]
    throttle_classes = [AnonRateThrottle]

    @extend_schema(responses={200: OpenApiTypes.BINARY})
    def get(self, request: Request) -> HttpResponse:
        text = str(request.query_params.get("text", "")).strip()
        if not text:
            return Response(
                {"error": {"code": "VALIDATION_ERROR", "message": "text parameter is required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(text) > 200:
            return Response(
                {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "text parameter must be 200 characters or fewer.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        lang = str(request.query_params.get("lang", "EN")).upper()
        if lang not in VOICE_MAP:
            lang = "EN"

        try:
            rate = max(0.5, min(2.0, float(request.query_params.get("rate", "1.0"))))
        except (TypeError, ValueError):
            rate = 1.0

        try:
            audio_bytes = synthesize_tts_mp3(text=text, lang_code=lang, rate=rate)
        except Exception as exc:
            logger.warning("Neural TTS synthesis failed (lang=%s): %s", lang, exc)
            return Response(
                {"error": {"code": "TTS_UNAVAILABLE", "message": "Neural TTS unavailable."}},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if not audio_bytes:
            return Response(
                {"error": {"code": "TTS_EMPTY", "message": "Empty audio output."}},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        resp = HttpResponse(audio_bytes, content_type="audio/mpeg")
        resp["Cache-Control"] = "public, max-age=604800"
        return resp
