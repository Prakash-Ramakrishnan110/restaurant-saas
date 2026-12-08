from __future__ import annotations

import html
import re
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any

from django.core.cache import cache
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

NEWS_CACHE_TTL_SECONDS = 15 * 60
NEWS_FETCH_TIMEOUT_SECONDS = 3
MAX_NEWS_ITEMS = 8

RSS_FEEDS: dict[tuple[str, str], str] = {
    ("en", "top"): "https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en",
    (
        "en",
        "sports",
    ): "https://news.google.com/rss/headlines/section/topic/SPORTS?hl=en-IN&gl=IN&ceid=IN:en",
    (
        "en",
        "tech",
    ): "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-IN&gl=IN&ceid=IN:en",
    (
        "en",
        "food",
    ): "https://news.google.com/rss/search?q=Indian+food+OR+recipes+OR+restaurants&hl=en-IN&gl=IN&ceid=IN:en",
    ("ta", "top"): "https://news.google.com/rss?hl=ta&gl=IN&ceid=IN:ta",
    (
        "ta",
        "sports",
    ): "https://news.google.com/rss/headlines/section/topic/SPORTS?hl=ta&gl=IN&ceid=IN:ta",
    (
        "ta",
        "tech",
    ): "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=ta&gl=IN&ceid=IN:ta",
    (
        "ta",
        "food",
    ): "https://news.google.com/rss/search?q=%E0%AE%89%E0%AE%A3%E0%AE%B5%E0%AF%81+%E0%AE%9A%E0%AE%AE%E0%AF%88%E0%AE%AF%E0%AE%B2%E0%AF%8D&hl=ta&gl=IN&ceid=IN:ta",
}

FALLBACK_READS: dict[str, list[dict[str, str]]] = {
    "en": [
        {
            "title": "Did you know? Filter coffee in South India is traditionally brewed with a 80:20 coffee-to-chicory blend.",
            "source": "Food Facts",
            "published_at": "",
            "url": "",
        },
        {
            "title": "Dosa batter fermentation naturally increases Vitamin B and makes the dosa light and crisp.",
            "source": "Food Facts",
            "published_at": "",
            "url": "",
        },
        {
            "title": "Cardamom, known as the 'Queen of Spices', has been harvested in South India for over 2,000 years.",
            "source": "Food Facts",
            "published_at": "",
            "url": "",
        },
        {
            "title": "Eating on a fresh banana leaf adds natural polyphenols and subtle aroma to hot meals.",
            "source": "Food Facts",
            "published_at": "",
            "url": "",
        },
    ],
    "ta": [
        {
            "title": "தென்னிந்திய பில்டர் காபி பாரம்பரியமாக 80:20 காபி-சிக்கரி கலவையில் தயாரிக்கப்படுகிறது.",
            "source": "உணவு தகவல்கள்",
            "published_at": "",
            "url": "",
        },
        {
            "title": "தோசை மாவு இயற்கையாக புளிப்பதால் வைட்டமின் B அதிகரித்து எளிதில் ஜீரணமாகும்.",
            "source": "உணவு தகவல்கள்",
            "published_at": "",
            "url": "",
        },
        {
            "title": "வாழை இலையில் சூடான உணவு பரிமாறுவது இயற்கை நறுமணத்தையும் சத்தையும் சேர்க்கிறது.",
            "source": "உணவு தகவல்கள்",
            "published_at": "",
            "url": "",
        },
        {
            "title": "'மசாலாக்களின் ராணி' எனப்படும் ஏலக்காய் 2,000 ஆண்டுகளுக்கும் மேலாக தென்னிந்தியாவில் விளைகிறது.",
            "source": "உணவு தகவல்கள்",
            "published_at": "",
            "url": "",
        },
    ],
}

_TAG_RE = re.compile(r"<[^>]+>")


def _clean_text(raw: str | None) -> str:
    if not raw:
        return ""
    cleaned = _TAG_RE.sub("", html.unescape(raw))
    return " ".join(cleaned.split()).strip()


def _parse_rss_xml(xml_bytes: bytes) -> list[dict[str, str]]:
    root = ET.fromstring(xml_bytes)
    items: list[dict[str, str]] = []
    for item_el in root.findall(".//item")[:MAX_NEWS_ITEMS]:
        title_el = item_el.find("title")
        raw_title = _clean_text("".join(title_el.itertext()) if title_el is not None else "")
        link = _clean_text(item_el.findtext("link"))
        pub_date = _clean_text(item_el.findtext("pubDate"))
        source_el = item_el.find("source")
        source = _clean_text(source_el.text if source_el is not None else "")

        # Google News titles often append " - Source Name"; split cleanly
        if " - " in raw_title and not source:
            parts = raw_title.rsplit(" - ", 1)
            raw_title, source = parts[0].strip(), parts[1].strip()
        elif source and raw_title.endswith(f" - {source}"):
            raw_title = raw_title[: -(len(source) + 3)].strip()

        if not raw_title:
            continue
        safe_url = link if link.startswith("https://") else ""
        items.append(
            {
                "title": raw_title[:220],
                "source": (source or "News")[:60],
                "published_at": pub_date[:40],
                "url": safe_url,
            }
        )
    return items


def _fetch_rss_items(lang: str, category: str) -> tuple[list[dict[str, str]], bool]:
    feed_url = RSS_FEEDS.get((lang, category)) or RSS_FEEDS[("en", "top")]
    req = urllib.request.Request(
        feed_url,
        headers={"User-Agent": "ServeMyFood-GuestReader/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=NEWS_FETCH_TIMEOUT_SECONDS) as resp:
            raw_bytes = resp.read(256 * 1024)
        parsed = _parse_rss_xml(raw_bytes)
        if parsed:
            return parsed, False
    except Exception:
        pass
    return FALLBACK_READS.get(lang, FALLBACK_READS["en"]), True


class PublicNewsThrottle(AnonRateThrottle):
    rate = "60/min"


class PublicNewsFeedView(APIView):
    """Public cached free RSS news feed for customers waiting on their order."""

    permission_classes = [AllowAny]
    authentication_classes: list[Any] = []
    throttle_classes = [PublicNewsThrottle]

    def get(self, request: Request) -> Response:
        lang = (request.query_params.get("lang") or "en").lower()
        if lang not in ("en", "ta"):
            lang = "en"
        category = (request.query_params.get("category") or "top").lower()
        if category not in ("top", "sports", "tech", "food"):
            category = "top"

        cache_key = f"public_news_v1:{lang}:{category}"
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached, status=status.HTTP_200_OK)

        items, is_fallback = _fetch_rss_items(lang, category)
        payload = {
            "lang": lang,
            "category": category,
            "is_fallback": is_fallback,
            "items": items,
        }
        cache.set(cache_key, payload, NEWS_CACHE_TTL_SECONDS if not is_fallback else 120)
        return Response(payload, status=status.HTTP_200_OK)
