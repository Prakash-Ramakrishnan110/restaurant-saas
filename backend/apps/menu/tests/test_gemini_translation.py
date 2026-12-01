import json
from unittest.mock import patch

import pytest

from apps.core.exceptions import BusinessRuleError
from apps.menu.translation_service import (
    DEFAULT_GEMINI_MODEL,
    LLMProvider,
    get_translation_provider,
)


class _FakeHTTPResponse:
    def __init__(self, body: dict):
        self._raw = json.dumps(body).encode("utf-8")

    def read(self) -> bytes:
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


def test_get_translation_provider_detects_gemini_api_key(monkeypatch):
    monkeypatch.delenv("TRANSLATION_PROVIDER", raising=False)
    monkeypatch.delenv("TRANSLATION_API_KEY", raising=False)
    monkeypatch.delenv("TRANSLATION_MODEL", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")

    provider = get_translation_provider()
    assert provider.name == "gemini"
    assert provider.is_automated is True
    assert isinstance(provider, LLMProvider)
    assert provider.model == DEFAULT_GEMINI_MODEL


def test_gemini_provider_translates_menu_batch():
    fake_resp = _FakeHTTPResponse(
        {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": json.dumps(
                                    ["மசாலா தோசை", "பில்டர் காபி"],
                                    ensure_ascii=False,
                                )
                            }
                        ]
                    }
                }
            ]
        }
    )

    provider = LLMProvider("gemini", "test-key", "gemini-2.5-flash")
    with patch("urllib.request.urlopen", return_value=fake_resp) as mock_open:
        out = provider.translate_batch(["Masala Dosa", "Filter Coffee"], "ta")

    assert out == ["மசாலா தோசை", "பில்டர் காபி"]
    req = mock_open.call_args.args[0]
    assert "gemini-2.5-flash:generateContent" in req.full_url
    assert "key=test-key" in req.full_url


def test_gemini_provider_handles_network_failure():
    provider = LLMProvider("gemini", "test-key", "gemini-2.5-flash")
    with (
        patch("urllib.request.urlopen", side_effect=TimeoutError("timeout")),
        pytest.raises(BusinessRuleError) as exc,
    ):
        provider.translate_batch(["Tea"], "hi")
    assert exc.value.error_code == "TRANSLATION_PROVIDER_UNAVAILABLE"


def test_gemini_provider_handles_invalid_json_response():
    fake_resp = _FakeHTTPResponse(
        {"candidates": [{"content": {"parts": [{"text": "not-json"}]}}]}
    )
    provider = LLMProvider("gemini", "test-key", "gemini-2.5-flash")
    with (
        patch("urllib.request.urlopen", return_value=fake_resp),
        pytest.raises(BusinessRuleError) as exc,
    ):
        provider.translate_batch(["Tea"], "ta")
    assert exc.value.error_code == "TRANSLATION_PROVIDER_INVALID_RESPONSE"
