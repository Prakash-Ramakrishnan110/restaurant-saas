from __future__ import annotations

import hashlib
import json
import os
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from typing import Any, Protocol

from django.db import transaction
from django.utils import timezone

from apps.core.exceptions import BusinessRuleError
from apps.menu.models import (
    ItemVariant,
    MenuCategory,
    MenuItem,
    MenuTranslation,
    Option,
    OptionGroup,
)


@dataclass(frozen=True)
class LanguageSpec:
    code: str
    english_name: str
    native_name: str
    direction: str  # "ltr" | "rtl"
    chrome_ready: bool


LANGUAGE_REGISTRY: list[LanguageSpec] = [
    LanguageSpec("en", "English", "English", "ltr", True),
    LanguageSpec("ta", "Tamil", "தமிழ்", "ltr", True),
    LanguageSpec("hi", "Hindi", "हिन्दी", "ltr", False),
    LanguageSpec("te", "Telugu", "తెలుగు", "ltr", False),
    LanguageSpec("ml", "Malayalam", "മലയാളം", "ltr", False),
    LanguageSpec("kn", "Kannada", "ಕನ್ನಡ", "ltr", False),
    LanguageSpec("ar", "Arabic", "العربية", "rtl", False),
    LanguageSpec("fr", "French", "Français", "ltr", False),
    LanguageSpec("es", "Spanish", "Español", "ltr", False),
]

LANGUAGE_MAP: dict[str, LanguageSpec] = {lang.code: lang for lang in LANGUAGE_REGISTRY}


def compute_source_hash(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()


class TranslationProvider(Protocol):
    name: str
    is_automated: bool

    def translate_batch(self, texts: list[str], target_language: str) -> list[str]: ...


class ManualProvider:
    name = "manual"
    is_automated = False

    def translate_batch(self, texts: list[str], target_language: str) -> list[str]:
        return ["" for _ in texts]


DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest"
GEMINI_FALLBACK_MODELS = ("gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-3.8-flash")


class LLMProvider:
    """Environment-configured LLM translation provider (no keys hardcoded)."""

    def __init__(self, provider_name: str, api_key: str, model: str = "") -> None:
        self.name = provider_name
        self.api_key = api_key
        self.model = model
        self.is_automated = True

    def _translate_via_gemini(self, texts: list[str], target_language: str) -> list[str]:
        lang_spec = LANGUAGE_MAP.get(target_language)
        target_label = (
            f"{lang_spec.english_name} ({lang_spec.native_name})" if lang_spec else target_language
        )
        candidate_models: list[str] = []
        for m in (self.model or DEFAULT_GEMINI_MODEL, *GEMINI_FALLBACK_MODELS):
            if m and m not in candidate_models:
                candidate_models.append(m)

        prompt = (
            f"You are a professional restaurant menu translator. Translate or naturally "
            f"transliterate each restaurant menu item, category, option, or description "
            f"into {target_label} so it reads naturally to local diners (for example, keep "
            f"well-known dish names natural in script rather than awkward literal word-for-word "
            f"translations). Return ONLY a valid JSON array of strings of the exact same length "
            f"and order as the input array. Do not add commentary or numbering.\n\n"
            f"Input JSON array:\n{json.dumps(texts, ensure_ascii=False)}"
        )

        payload = json.dumps(
            {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {
                    "temperature": 0.1,
                    "responseMimeType": "application/json",
                },
            }
        ).encode("utf-8")

        encoded_key = urllib.parse.quote(self.api_key, safe="")
        raw_body = ""
        last_http_error: tuple[int, str] | None = None

        for model_id in candidate_models:
            encoded_model = urllib.parse.quote(model_id, safe=".-_")
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{encoded_model}:generateContent?key={encoded_key}"
            )
            req = urllib.request.Request(
                url,
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=25) as resp:
                    raw_body = resp.read().decode("utf-8")
                    last_http_error = None
                    break
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", errors="ignore")[:200]
                last_http_error = (exc.code, detail)
                if exc.code == 404:
                    continue
                raise BusinessRuleError(
                    "TRANSLATION_PROVIDER_ERROR",
                    f"Gemini translation request failed (HTTP {exc.code}). {detail}".strip(),
                    status_code=502,
                ) from exc
            except (urllib.error.URLError, TimeoutError) as exc:
                raise BusinessRuleError(
                    "TRANSLATION_PROVIDER_UNAVAILABLE",
                    "Could not reach Gemini translation service. Please try again.",
                    status_code=503,
                ) from exc

        if last_http_error is not None:
            code, detail = last_http_error
            raise BusinessRuleError(
                "TRANSLATION_PROVIDER_ERROR",
                f"Gemini translation request failed (HTTP {code}). {detail}".strip(),
                status_code=502,
            )

        try:
            data = json.loads(raw_body)
            candidate_text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
            if candidate_text.startswith("```"):
                candidate_text = candidate_text.strip("`")
                if candidate_text.lower().startswith("json"):
                    candidate_text = candidate_text[4:].strip()
            parsed = json.loads(candidate_text)
            if not isinstance(parsed, list):
                raise ValueError("Expected JSON list")
            results = [str(item).strip() for item in parsed]
            if len(results) != len(texts):
                # Pad or trim defensively so batch alignment never breaks
                results = (results + [""] * len(texts))[: len(texts)]
            return results
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise BusinessRuleError(
                "TRANSLATION_PROVIDER_INVALID_RESPONSE",
                "Gemini returned an unexpected response format. Please retry.",
                status_code=502,
            ) from exc

    def translate_batch(self, texts: list[str], target_language: str) -> list[str]:
        if not self.api_key:
            raise BusinessRuleError(
                "TRANSLATION_PROVIDER_NOT_CONFIGURED",
                "Automatic translation provider is not configured.",
                status_code=400,
            )
        if not texts:
            return []
        if self.name.lower() == "gemini":
            return self._translate_via_gemini(texts, target_language)
        raise BusinessRuleError(
            "TRANSLATION_PROVIDER_UNAVAILABLE",
            "Automatic suggestions require a live configured provider endpoint.",
            status_code=503,
        )


class FreeWebTranslationProvider:
    """Zero-config Google Translate web endpoint fallback when no LLM API key is set."""

    name = "google-free"
    is_automated = True

    def translate_batch(self, texts: list[str], target_language: str) -> list[str]:
        import json
        import urllib.parse
        import urllib.request

        results: list[str] = []
        tl = (target_language or "ta").strip() or "ta"
        for text in texts:
            clean = (text or "").strip()
            if not clean:
                results.append("")
                continue
            qs = urllib.parse.urlencode(
                {
                    "client": "gtx",
                    "sl": "en",
                    "tl": tl,
                    "dt": "t",
                    "q": clean,
                }
            )
            url = f"https://translate.googleapis.com/translate_a/single?{qs}"
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "Mozilla/5.0"},
                method="GET",
            )
            try:
                with urllib.request.urlopen(req, timeout=8) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                segments = payload[0] if isinstance(payload, list) and payload else []
                translated = "".join(
                    str(seg[0]) for seg in segments if isinstance(seg, list) and seg and seg[0]
                ).strip()
                results.append(translated)
            except Exception:
                results.append("")
        return results


def get_translation_provider() -> TranslationProvider:
    provider_name = os.environ.get("TRANSLATION_PROVIDER", "").strip()
    api_key = os.environ.get("TRANSLATION_API_KEY", "").strip()
    model = os.environ.get("TRANSLATION_MODEL", "").strip()
    if provider_name and api_key:
        return LLMProvider(provider_name=provider_name, api_key=api_key, model=model)

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        return LLMProvider(
            provider_name="gemini",
            api_key=gemini_key,
            model=model or DEFAULT_GEMINI_MODEL,
        )
    return FreeWebTranslationProvider()


def mark_translations_outdated(
    tenant: Any,
    entity_type: str,
    entity_id: Any,
    field: str,
    new_source_text: str,
) -> int:
    """Marks existing translations as OUTDATED when original source text changes (never deletes)."""
    new_hash = compute_source_hash(new_source_text)
    qs = MenuTranslation.objects.filter(
        tenant=tenant,
        entity_type=entity_type,
        entity_id=entity_id,
        field=field,
    ).exclude(source_hash=new_hash)
    return qs.update(status=MenuTranslation.Status.OUTDATED)


def list_translatable_entries(
    tenant: Any,
    language: str,
    status_filter: str = "",
    branch_id: Any = None,
) -> list[dict[str, Any]]:
    """Collects all translatable entities for a tenant and joins MenuTranslation rows."""
    existing_map: dict[tuple[str, str, str], MenuTranslation] = {
        (t.entity_type, str(t.entity_id), t.field): t
        for t in MenuTranslation.objects.filter(tenant=tenant, language=language)
    }

    entries: list[dict[str, Any]] = []

    def _append(
        entity_type: str, entity_id: Any, field: str, original_text: str, label: str
    ) -> None:
        if not original_text and field in ("description", "ingredients_note", "allergen_note"):
            return
        eid = str(entity_id)
        tr = existing_map.get((entity_type, eid, field))
        cur_hash = compute_source_hash(original_text)
        st: str
        src: str
        if tr is None:
            st = MenuTranslation.Status.MISSING
            txt = ""
            src = MenuTranslation.Source.MANUAL
        else:
            txt = tr.text
            src = tr.source
            if (
                tr.source_hash
                and tr.source_hash != cur_hash
                and tr.status != MenuTranslation.Status.OUTDATED
            ):
                st = MenuTranslation.Status.OUTDATED
            else:
                st = tr.status

        if status_filter and st != status_filter:
            return
        entries.append(
            {
                "id": str(tr.id) if tr else None,
                "entity_type": entity_type,
                "entity_id": eid,
                "entity_label": label,
                "language": language,
                "field": field,
                "original_text": original_text,
                "text": txt,
                "status": st,
                "source": src,
            }
        )

    cat_qs = MenuCategory.objects.filter(tenant=tenant)
    item_qs = MenuItem.objects.filter(tenant=tenant)
    if branch_id:
        try:
            parsed_bid = uuid.UUID(str(branch_id))
            cat_qs = cat_qs.filter(branch_id=parsed_bid)
            item_qs = item_qs.filter(branch_id=parsed_bid)
        except (ValueError, TypeError):
            pass

    for cat in cat_qs.order_by("sort_order", "name"):
        _append(
            MenuTranslation.EntityType.CATEGORY, cat.id, "name", cat.name, f"Category: {cat.name}"
        )

    for item in item_qs.order_by("sort_order", "name"):
        _append(MenuTranslation.EntityType.ITEM, item.id, "name", item.name, f"Item: {item.name}")
        _append(
            MenuTranslation.EntityType.ITEM,
            item.id,
            "description",
            item.description,
            f"Item: {item.name}",
        )
        _append(
            MenuTranslation.EntityType.ITEM,
            item.id,
            "ingredients_note",
            item.ingredients_note,
            f"Item: {item.name}",
        )
        _append(
            MenuTranslation.EntityType.ITEM,
            item.id,
            "allergen_note",
            item.allergen_note,
            f"Item: {item.name}",
        )
        for v in item.variants.all():
            _append(
                MenuTranslation.EntityType.VARIANT,
                v.id,
                "name",
                v.name,
                f"Variant: {item.name} - {v.name}",
            )

    for grp in OptionGroup.objects.filter(tenant=tenant).prefetch_related("options"):
        _append(
            MenuTranslation.EntityType.OPTION_GROUP,
            grp.id,
            "name",
            grp.name,
            f"Option Group: {grp.name}",
        )
        for opt in grp.options.all():
            _append(
                MenuTranslation.EntityType.OPTION,
                opt.id,
                "name",
                opt.name,
                f"Option: {grp.name} - {opt.name}",
            )

    return entries


@transaction.atomic
def suggest_translations_batch(
    *,
    tenant: Any,
    language: str,
    provider: TranslationProvider | None = None,
    daily_limit: int = 500,
    batch_size: int = 40,
) -> dict[str, Any]:
    """Generates DRAFT machine translation suggestions in batches of up to 40 strings."""
    active_provider = provider or get_translation_provider()
    if not active_provider.is_automated:
        raise BusinessRuleError(
            "TRANSLATION_PROVIDER_NOT_CONFIGURED",
            "Automatic suggestions are not set up. You can type translations yourself.",
            status_code=400,
        )

    pending = [
        e
        for e in list_translatable_entries(tenant, language)
        if e["status"] in (MenuTranslation.Status.MISSING, MenuTranslation.Status.OUTDATED)
        and e["original_text"]
    ]
    today = timezone.localdate()
    used_today = MenuTranslation.objects.filter(
        tenant=tenant,
        source=MenuTranslation.Source.MACHINE,
        updated_at__date=today,
    ).count()
    remaining_quota = max(0, daily_limit - used_today)
    if remaining_quota <= 0:
        raise BusinessRuleError(
            "TRANSLATION_DAILY_LIMIT_REACHED",
            f"Daily machine translation limit ({daily_limit} strings) reached.",
            status_code=429,
        )

    to_process = pending[: min(batch_size, remaining_quota)]
    if not to_process:
        return {"suggested_count": 0, "remaining_quota": remaining_quota}

    translated = active_provider.translate_batch([e["original_text"] for e in to_process], language)
    saved = 0
    for entry, suggestion in zip(to_process, translated, strict=False):
        MenuTranslation.objects.update_or_create(
            tenant=tenant,
            entity_type=entry["entity_type"],
            entity_id=entry["entity_id"],
            language=language,
            field=entry["field"],
            defaults={
                "text": suggestion,
                "status": MenuTranslation.Status.DRAFT,
                "source": MenuTranslation.Source.MACHINE,
                "source_hash": compute_source_hash(entry["original_text"]),
            },
        )
        saved += 1

    return {
        "suggested_count": saved,
        "remaining_quota": max(0, remaining_quota - saved),
    }


def sync_tamil_name_field(
    *,
    tenant: Any,
    entity_type: str,
    entity_id: Any,
    field: str,
    text: str,
) -> None:
    """Keeps model.name_ta in sync when a Tamil 'name' translation is published."""
    clean = (text or "").strip()
    if field != "name" or not clean:
        return
    if entity_type == MenuTranslation.EntityType.CATEGORY:
        MenuCategory.objects.filter(tenant=tenant, id=entity_id).update(name_ta=clean[:100])
    elif entity_type == MenuTranslation.EntityType.ITEM:
        MenuItem.objects.filter(tenant=tenant, id=entity_id).update(name_ta=clean[:150])
    elif entity_type == MenuTranslation.EntityType.VARIANT:
        ItemVariant.objects.filter(item__tenant=tenant, id=entity_id).update(name_ta=clean[:100])
    elif entity_type == MenuTranslation.EntityType.OPTION_GROUP:
        OptionGroup.objects.filter(tenant=tenant, id=entity_id).update(name_ta=clean[:100])
    elif entity_type == MenuTranslation.EntityType.OPTION:
        Option.objects.filter(group__tenant=tenant, id=entity_id).update(name_ta=clean[:100])


@transaction.atomic
def publish_all_translations(
    *,
    tenant: Any,
    language: str,
    reviewer: Any = None,
) -> dict[str, Any]:
    """Publishes all DRAFT and REVIEWED translations for a language in one click.

    Allergen and ingredient notes still require individual safety confirmation.
    """
    candidates = list(
        MenuTranslation.objects.filter(
            tenant=tenant,
            language=language,
            status__in=[MenuTranslation.Status.DRAFT, MenuTranslation.Status.REVIEWED],
        ).exclude(field__in=["ingredients_note", "allergen_note"])
    )
    now = timezone.now()
    published_count = 0
    for tr in candidates:
        if not (tr.text or "").strip():
            continue
        tr.status = MenuTranslation.Status.PUBLISHED
        tr.reviewed_by = reviewer
        tr.reviewed_at = now
        tr.save(update_fields=["status", "reviewed_by", "reviewed_at", "updated_at"])
        if language == "ta":
            sync_tamil_name_field(
                tenant=tenant,
                entity_type=tr.entity_type,
                entity_id=tr.entity_id,
                field=tr.field,
                text=tr.text,
            )
        published_count += 1
    return {"published_count": published_count}


def review_all_translations(
    *,
    tenant: Any,
    language: str,
    reviewer: Any = None,
) -> dict[str, Any]:
    """Marks all non-empty DRAFT translations for a language as REVIEWED in one click."""
    candidates = list(
        MenuTranslation.objects.filter(
            tenant=tenant,
            language=language,
            status=MenuTranslation.Status.DRAFT,
        ).exclude(field__in=["ingredients_note", "allergen_note"])
    )
    now = timezone.now()
    reviewed_count = 0
    for tr in candidates:
        if not (tr.text or "").strip():
            continue
        tr.status = MenuTranslation.Status.REVIEWED
        tr.reviewed_by = reviewer
        tr.reviewed_at = now
        tr.save(update_fields=["status", "reviewed_by", "reviewed_at", "updated_at"])
        reviewed_count += 1
    return {"reviewed_count": reviewed_count}


def get_published_translations_map(tenant: Any, language: str) -> dict[tuple[str, str, str], str]:
    """Returns ONLY PUBLISHED translations for public guest consumption."""
    return {
        (t.entity_type, str(t.entity_id), t.field): t.text
        for t in MenuTranslation.objects.filter(
            tenant=tenant,
            language=language,
            status=MenuTranslation.Status.PUBLISHED,
        )
        if t.text
    }
