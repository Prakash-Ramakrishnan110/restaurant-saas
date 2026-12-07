"""Read-only loader and filter helpers for the global Stock Library catalog."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

_CATALOG_PATH = Path(__file__).resolve().parent / "data" / "stock_catalog.json"


@lru_cache(maxsize=1)
def load_stock_catalog() -> tuple[dict[str, Any], ...]:
    """Load the bundled universal stock catalog once into memory."""
    with _CATALOG_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    return tuple(data)


@lru_cache(maxsize=1)
def _catalog_index() -> dict[str, dict[str, Any]]:
    return {item["code"]: item for item in load_stock_catalog()}


@lru_cache(maxsize=1)
def get_catalog_facets() -> tuple[list[str], list[str]]:
    """Return sorted unique main categories and business types."""
    categories: set[str] = set()
    businesses: set[str] = set()
    for item in load_stock_catalog():
        if item.get("main_category"):
            categories.add(item["main_category"])
        for biz in item.get("businesses", []):
            if biz and biz != "All Food Businesses":
                businesses.add(biz)
    return sorted(categories), sorted(businesses)


def get_stock_catalog_item(code: str) -> dict[str, Any] | None:
    """Look up a single catalog entry by its code (e.g. FE-INV-000001 or GAP-0001)."""
    return _catalog_index().get(code)


def filter_stock_catalog(
    *,
    q: str = "",
    category: str = "",
    business: str = "",
    item_type: str = "",
) -> list[dict[str, Any]]:
    """Filter stock catalog entries by search text, main category, business type, and item type."""
    q_low = q.strip().lower()
    cat_low = category.strip().lower()
    biz_low = business.strip().lower()
    type_up = item_type.strip().upper()

    results: list[dict[str, Any]] = []
    for item in load_stock_catalog():
        if cat_low and item.get("main_category", "").lower() != cat_low:
            continue
        if type_up and item.get("inventory_item_type", "").upper() != type_up:
            continue
        if biz_low:
            biz_list = [b.lower() for b in item.get("businesses", [])]
            if biz_low not in biz_list and "all food businesses" not in biz_list:
                continue
        if q_low:
            haystack = " ".join(
                [
                    item.get("name", ""),
                    item.get("name_ta", ""),
                    item.get("main_category", ""),
                    item.get("subcategory", ""),
                    item.get("code", ""),
                ]
            ).lower()
            if q_low not in haystack:
                continue
        results.append(item)
    return results
