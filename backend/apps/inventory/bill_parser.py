from __future__ import annotations

import base64
import csv
import io
import json
import os
import re
import urllib.error
import urllib.request
from decimal import Decimal, InvalidOperation
from typing import Any

from django.conf import settings

from apps.core.exceptions import BusinessRuleError
from apps.inventory.services import sanitize_csv_cell

MAX_BILL_FILE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_BILL_ROWS = 500


def _validate_bill_magic_bytes(raw_bytes: bytes, lower_name: str) -> None:
    """Reject spoofed files whose content signature does not match the extension."""
    head = raw_bytes[:16]
    if lower_name.endswith(".pdf"):
        if not head.startswith(b"%PDF"):
            raise BusinessRuleError(
                "INVALID_FILE_CONTENT",
                "This file does not look like a valid PDF.",
                status_code=400,
            )
    elif lower_name.endswith(".xlsx"):
        if not head.startswith(b"PK\x03\x04"):
            raise BusinessRuleError(
                "INVALID_FILE_CONTENT",
                "This file does not look like a valid Excel (.xlsx) file.",
                status_code=400,
            )
    elif lower_name.endswith((".jpg", ".jpeg")):
        if not head.startswith(b"\xff\xd8\xff"):
            raise BusinessRuleError(
                "INVALID_FILE_CONTENT",
                "This file does not look like a valid JPEG image.",
                status_code=400,
            )
    elif lower_name.endswith(".png"):
        if not head.startswith(b"\x89PNG\r\n\x1a\n"):
            raise BusinessRuleError(
                "INVALID_FILE_CONTENT",
                "This file does not look like a valid PNG image.",
                status_code=400,
            )
    elif lower_name.endswith(".webp"):
        if not (len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP"):
            raise BusinessRuleError(
                "INVALID_FILE_CONTENT",
                "This file does not look like a valid WebP image.",
                status_code=400,
            )
    elif lower_name.endswith(".csv"):
        sample = raw_bytes[:512].lstrip().lower()
        if sample.startswith((b"<!doctype", b"<html", b"<script", b"<svg", b"<?xml")):
            raise BusinessRuleError(
                "INVALID_FILE_CONTENT",
                "HTML/SVG/XML files cannot be uploaded as CSV.",
                status_code=400,
            )

_NAME_HEADERS = {"name", "item", "item name", "product", "material", "ingredient", "particulars", "description"}
_QTY_HEADERS = {"qty", "quantity", "count", "units", "opening", "stock"}
_UNIT_HEADERS = {"unit", "uom", "measure"}
_COST_HEADERS = {"cost", "rate", "price", "unit price", "unit_cost", "cost_rupees", "amount", "total"}

_UNIT_ALIASES = {
    "kg": "kg",
    "kgs": "kg",
    "kilogram": "kg",
    "kilograms": "kg",
    "g": "g",
    "gm": "g",
    "gms": "g",
    "gram": "g",
    "grams": "g",
    "l": "L",
    "ltr": "L",
    "ltrs": "L",
    "litre": "L",
    "litres": "L",
    "liter": "L",
    "liters": "L",
    "ml": "ml",
    "pcs": "pcs",
    "pc": "pcs",
    "piece": "pcs",
    "pieces": "pcs",
    "nos": "pcs",
    "no": "pcs",
    "box": "box",
    "boxes": "box",
    "pkt": "pkt",
    "pack": "pkt",
    "packet": "pkt",
    "bag": "bag",
    "bags": "bag",
    "tin": "tin",
    "bottle": "bottle",
    "btl": "bottle",
}

_SKIP_PDF_LINE = re.compile(
    r"\b(total|subtotal|sub-total|grand\s*total|gst|cgst|sgst|igst|tax|discount|round\s*off|invoice|bill\s*no|date|gstin|phone|mobile|address|thank\s*you|balance|due)\b",
    re.I,
)


def _normalize_unit(raw: Any, default: str = "pcs") -> str:
    txt = str(raw or "").strip().lower()
    if not txt:
        return default
    return _UNIT_ALIASES.get(txt, str(raw).strip()[:16] or default)


def _parse_number(raw: Any) -> Decimal | None:
    if raw is None:
        return None
    txt = str(raw).strip()
    if not txt:
        return None
    # Strip currency symbols, commas, and trailing units
    cleaned = re.sub(r"[₹$,\s]", "", txt)
    cleaned = re.sub(r"[a-zA-Z]+$", "", cleaned)
    if not cleaned:
        return None
    try:
        return Decimal(cleaned)
    except (InvalidOperation, ValueError):
        return None


def _detect_column_map(header_row: list[Any]) -> dict[str, int] | None:
    col_map: dict[str, int] = {}
    for idx, cell in enumerate(header_row):
        h = str(cell or "").strip().lower()
        if not h:
            continue
        if h in _NAME_HEADERS and "name" not in col_map:
            col_map["name"] = idx
        elif h in _QTY_HEADERS and "qty" not in col_map:
            col_map["qty"] = idx
        elif h in _UNIT_HEADERS and "unit" not in col_map:
            col_map["unit"] = idx
        elif h in _COST_HEADERS and "cost" not in col_map:
            col_map["cost"] = idx
    if "name" in col_map and "qty" in col_map:
        return col_map
    return None


def _rows_from_grid(grid: list[list[Any]]) -> list[dict[str, Any]]:
    """Convert 2D table rows into normalized bill line dicts."""
    if not grid:
        return []

    col_map: dict[str, int] | None = None
    start_idx = 0
    for idx, row in enumerate(grid[:10]):
        detected = _detect_column_map(row)
        if detected:
            col_map = detected
            start_idx = idx + 1
            break

    parsed: list[dict[str, Any]] = []
    for row in grid[start_idx:]:
        if not row or all(not str(c or "").strip() for c in row):
            continue
        if col_map:
            raw_name = row[col_map["name"]] if col_map["name"] < len(row) else ""
            raw_qty = row[col_map["qty"]] if col_map["qty"] < len(row) else ""
            raw_unit = row[col_map["unit"]] if ("unit" in col_map and col_map["unit"] < len(row)) else ""
            raw_cost = row[col_map["cost"]] if ("cost" in col_map and col_map["cost"] < len(row)) else ""
        else:
            # Positional fallback: Name, Qty, Unit, Cost
            raw_name = row[0] if len(row) > 0 else ""
            raw_qty = row[1] if len(row) > 1 else ""
            raw_unit = row[2] if len(row) > 2 else ""
            raw_cost = row[3] if len(row) > 3 else ""

        name = sanitize_csv_cell(raw_name).lstrip("'").strip()
        if not name or _SKIP_PDF_LINE.search(name):
            continue

        qty = _parse_number(raw_qty)
        if qty is None or qty <= 0:
            continue

        # Also extract unit embedded in qty string if unit cell is empty (e.g. "25 kg")
        if not str(raw_unit or "").strip():
            m_unit = re.search(r"([a-zA-Z]+)\s*$", str(raw_qty or "").strip())
            if m_unit:
                raw_unit = m_unit.group(1)

        unit = _normalize_unit(raw_unit, default="pcs")
        cost = _parse_number(raw_cost)
        cost_rupees = float(cost) if cost is not None and cost >= 0 else 0.0

        parsed.append(
            {
                "name": name[:120],
                "quantity": float(qty),
                "unit": unit,
                "cost_rupees": round(cost_rupees, 2),
            }
        )
    return parsed


def _parse_csv_bytes(raw_bytes: bytes) -> list[dict[str, Any]]:
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text))
    grid = [row for row in reader]
    return _rows_from_grid(grid)


def _parse_xlsx_bytes(raw_bytes: bytes) -> list[dict[str, Any]]:
    try:
        import openpyxl
    except ImportError as exc:
        raise BusinessRuleError(
            "EXCEL_PARSER_MISSING",
            "Excel support (openpyxl) is not installed on the server.",
            status_code=500,
        ) from exc

    wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
    try:
        sheet = wb.active
        if sheet is None:
            return []
        grid = [list(row) for row in sheet.iter_rows(values_only=True)]
        return _rows_from_grid(grid)
    finally:
        wb.close()


def _parse_pdf_bytes(raw_bytes: bytes) -> list[dict[str, Any]]:
    try:
        import pdfplumber
    except ImportError as exc:
        raise BusinessRuleError(
            "PDF_PARSER_MISSING",
            "PDF support (pdfplumber) is not installed on the server.",
            status_code=500,
        ) from exc

    table_rows: list[list[Any]] = []
    text_lines: list[str] = []
    with pdfplumber.open(io.BytesIO(raw_bytes)) as pdf:
        for page in pdf.pages[:10]:
            tables = page.extract_tables() or []
            for tbl in tables:
                for row in tbl:
                    if row:
                        table_rows.append(row)
            page_text = page.extract_text() or ""
            for line in page_text.splitlines():
                if line.strip():
                    text_lines.append(line.strip())

    if table_rows:
        parsed = _rows_from_grid(table_rows)
        if parsed:
            return parsed

    # Fallback: parse line items from plain PDF text (e.g. "Basmati Rice 25 kg 1800.00")
    line_re = re.compile(
        r"^(?P<name>[A-Za-z][A-Za-z0-9\s\-\.\(\)/&]{1,80}?)\s+"
        r"(?P<qty>\d+(?:\.\d+)?)\s*"
        r"(?P<unit>kg|kgs|g|gm|gms|l|ltr|ml|pcs|pc|nos|box|pkt|bag|tin|bottle)?\s+"
        r"(?:₹|Rs\.?|INR)?\s*(?P<cost>\d+(?:,\d+)*(?:\.\d+)?)$",
        re.I,
    )
    fallback: list[dict[str, Any]] = []
    for line in text_lines:
        if _SKIP_PDF_LINE.search(line):
            continue
        m = line_re.match(line)
        if not m:
            continue
        name = sanitize_csv_cell(m.group("name")).lstrip("'").strip()
        qty = _parse_number(m.group("qty"))
        cost = _parse_number(m.group("cost"))
        if not name or qty is None or qty <= 0:
            continue
        fallback.append(
            {
                "name": name[:120],
                "quantity": float(qty),
                "unit": _normalize_unit(m.group("unit"), default="pcs"),
                "cost_rupees": round(float(cost), 2) if cost is not None else 0.0,
            }
        )
    if fallback:
        return fallback

    # Scanned image PDF fallback via Gemini Vision if configured
    if _get_gemini_api_key():
        return _parse_with_gemini_vision(raw_bytes, "application/pdf")
    return []


def _get_gemini_api_key() -> str:
    return (
        (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
        or os.environ.get("GEMINI_API_KEY", "").strip()
        or os.environ.get("TRANSLATION_API_KEY", "").strip()
        or os.environ.get("GOOGLE_API_KEY", "").strip()
    )


def _parse_with_gemini_vision(raw_bytes: bytes, mime_type: str) -> list[dict[str, Any]]:
    """Extract line items from a bill photo or scanned PDF using Gemini Vision."""
    api_key = _get_gemini_api_key()
    if not api_key:
        raise BusinessRuleError(
            "AI_OCR_NOT_CONFIGURED",
            "Add GEMINI_API_KEY in Railway Variables to extract items from bill photos.",
            status_code=400,
        )

    b64_data = base64.b64encode(raw_bytes).decode("ascii")
    prompt = (
        "Extract every purchased food/supply line item from this supplier bill. "
        "Ignore subtotal, tax/GST, grand total, and store header lines. "
        "Return ONLY JSON array of objects with keys: "
        "name (string), quantity (number), unit (one of kg, g, L, ml, pcs, box, pkt, bag, tin, bottle), cost_rupees (number, total line amount or rate in INR)."
    )
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime_type, "data": b64_data}},
                ]
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.1,
        },
    }
    models_to_try = [
        os.environ.get("TRANSLATION_MODEL", "").strip(),
        "gemini-2.5-flash",
        "gemini-flash-lite-latest",
        "gemini-2.0-flash",
    ]
    data = None
    last_err: Exception | None = None
    for model_name in [m for m in models_to_try if m]:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_name}:generateContent?key={api_key}"
        )
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                detail = exc.read().decode("utf-8", errors="ignore")[:200]
            except Exception:
                pass
            last_err = BusinessRuleError(
                "AI_OCR_FAILED",
                f"Could not read bill image (Gemini HTTP {exc.code}): {detail}".strip(),
                status_code=502,
            )
            if exc.code in (404, 400):
                continue
            raise last_err from exc
        except Exception as exc:
            last_err = BusinessRuleError(
                "AI_OCR_FAILED",
                f"Could not read bill image: {exc}",
                status_code=502,
            )
            raise last_err from exc

    if data is None:
        raise last_err or BusinessRuleError(
            "AI_OCR_FAILED",
            "Could not read bill image.",
            status_code=502,
        )

    raw_text = ""
    for cand in data.get("candidates") or []:
        for part in (cand.get("content") or {}).get("parts") or []:
            if part.get("text"):
                raw_text = part["text"]
                break
        if raw_text:
            break

    if not raw_text:
        return []
    try:
        items_json = json.loads(raw_text)
    except json.JSONDecodeError:
        return []
    if isinstance(items_json, dict):
        items_json = items_json.get("items") or []
    if not isinstance(items_json, list):
        return []

    parsed: list[dict[str, Any]] = []
    for row in items_json:
        if not isinstance(row, dict):
            continue
        name = sanitize_csv_cell(row.get("name") or "").lstrip("'").strip()
        qty = _parse_number(row.get("quantity"))
        cost = _parse_number(row.get("cost_rupees"))
        if not name or qty is None or qty <= 0:
            continue
        parsed.append(
            {
                "name": name[:120],
                "quantity": float(qty),
                "unit": _normalize_unit(row.get("unit"), default="pcs"),
                "cost_rupees": round(float(cost), 2) if cost is not None and cost >= 0 else 0.0,
            }
        )
    return parsed


def parse_uploaded_bill(
    *,
    raw_bytes: bytes,
    filename: str,
    existing_items: list[Any] | None = None,
    last_cost_paise_map: dict[str, int] | None = None,
) -> list[dict[str, Any]]:
    """Parse a CSV, Excel (.xlsx), or PDF supplier bill and match existing inventory items."""
    if len(raw_bytes) > MAX_BILL_FILE_BYTES:
        raise BusinessRuleError(
            "FILE_TOO_LARGE",
            "Uploaded file exceeds the 5 MB limit.",
            status_code=400,
        )

    lower = (filename or "").lower().strip()
    _validate_bill_magic_bytes(raw_bytes, lower)
    if lower.endswith(".csv"):
        rows = _parse_csv_bytes(raw_bytes)
    elif lower.endswith(".xlsx"):
        rows = _parse_xlsx_bytes(raw_bytes)
    elif lower.endswith(".pdf"):
        rows = _parse_pdf_bytes(raw_bytes)
    elif lower.endswith((".jpg", ".jpeg")):
        rows = _parse_with_gemini_vision(raw_bytes, "image/jpeg")
    elif lower.endswith(".png"):
        rows = _parse_with_gemini_vision(raw_bytes, "image/png")
    elif lower.endswith(".webp"):
        rows = _parse_with_gemini_vision(raw_bytes, "image/webp")
    else:
        raise BusinessRuleError(
            "UNSUPPORTED_FILE_TYPE",
            "Please upload a .csv, .xlsx (Excel), .pdf, or photo (.jpg / .png) file.",
            status_code=400,
        )

    if len(rows) > MAX_BILL_ROWS:
        raise BusinessRuleError(
            "TOO_MANY_ROWS",
            f"Bill has too many items (maximum {MAX_BILL_ROWS} rows per upload).",
            status_code=400,
        )

    # Smart item matching + price hike calculation against existing InventoryItems
    items = list(existing_items or [])
    cost_map = last_cost_paise_map or {}
    exact_map: dict[str, Any] = {}
    token_list: list[tuple[set[str], Any]] = []
    for item in items:
        iname = (getattr(item, "name", "") or "").strip()
        if not iname:
            continue
        exact_map[iname.lower()] = item
        tokens = set(re.findall(r"[a-z0-9]+", iname.lower()))
        if tokens:
            token_list.append((tokens, item))

    enriched: list[dict[str, Any]] = []
    for row in rows:
        rname = row["name"].lower()
        matched = exact_map.get(rname)
        if not matched:
            r_tokens = set(re.findall(r"[a-z0-9]+", rname))
            best_score = 0.0
            for i_tokens, item in token_list:
                if not i_tokens or not r_tokens:
                    continue
                overlap = len(i_tokens & r_tokens) / max(len(i_tokens), 1)
                if overlap >= 0.6 and overlap > best_score:
                    best_score = overlap
                    matched = item

        last_cost_paise = int(cost_map.get(str(matched.id), 0) or 0) if matched else 0
        new_cost_paise = int(round(row["cost_rupees"] * 100))
        price_change_pct: float | None = None
        if matched and last_cost_paise > 0 and new_cost_paise > 0:
            price_change_pct = round(((new_cost_paise - last_cost_paise) / last_cost_paise) * 100, 1)

        enriched.append(
            {
                **row,
                "matched_item_id": str(matched.id) if matched else None,
                "matched_item_name": matched.name if matched else None,
                "last_cost_rupees": round(last_cost_paise / 100, 2) if last_cost_paise > 0 else None,
                "price_change_pct": price_change_pct,
            }
        )
    return enriched
