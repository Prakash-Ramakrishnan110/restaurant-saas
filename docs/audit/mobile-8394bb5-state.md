# Audit: Commit `8394bb5` Mobile & Billing State

- **Commit:** `8394bb54193b5a75f645293d09682db12c82f564`
- **Message:** `feat(mobile): fast live sync, shared-table customer split, custom prep notes, and UPI QR billing`
- **Date:** `2026-11-29`
- **Tests added in `8394bb5`:** **0** (no test files modified or added; existing mobile tests remained `9` tests across `2` files).

---

## 1. Files Changed in `8394bb5`

| File | Diff | Summary |
|---|---:|---|
| `frontend/src/api/orders.ts` | `+10` | Added `getOrderTableLabel()` normalizing `table_number` / `table_label`. |
| `frontend/src/components/mobile/UpiQrSheet.tsx` | `+96` | New mobile UPI QR bottom sheet generating `upi://pay?...` client-side with `servemyfood@upi` fallback. |
| `frontend/src/pages/billing/BillingPage.tsx` | `+279 / -` | Added 4s/12s fallback polling, mobile GST display, client-side split sheet (`EQUAL`/`ITEMS`), mobile UPI QR settle button, Share receipt, and Refresh button. |
| `frontend/src/pages/orders/FloorPOSPage.tsx` | `+883 / -` | Fixed `table_session_id`/`table_label` matching; added `fetchLiveFloor()`, 4s/12s polling, Refresh buttons, `Customer 1–4` (`seat_number`) selector, client-side `estGstPaise` (5%), client-side `customerTotals`, custom prep notes + order kitchen note, payment hint, and read-only `UpiQrSheet`. (Also carried a duplicate `TABLE_DETAIL` branch.) |
| `frontend/src/pages/orders/LiveOrdersPage.tsx` | `+17 / -` | Switched `table_number` display/search to `getOrderTableLabel()`. |
| `frontend/src/pages/orders/ReadyToServePage.tsx` | `+46 / -` | Switched `table_number` to `getOrderTableLabel()`; changed polling to 4s/12s. |
| `frontend/src/realtime/liveSync.ts` | `+37 / -` | Added `isLiveSyncConnected()`, 800ms–5s reconnect backoff, `visibilitychange` and `online` triggers. Still passes JWT in WebSocket query string (`?token=...`). |

---

## 2. Inventory of Sensitive Subsystems

### Tax / GST / 5% References
- **Introduced in `8394bb5` (Client-side violations):**
  - `frontend/src/pages/orders/FloorPOSPage.tsx`: `estGstPaise = Math.round(runningEstimate * 0.05)`, `"Est. with 5% GST"`, `custWithTax = info.totalPaise + Math.round(info.totalPaise * 0.05)` (duplicated in second `TABLE_DETAIL` branch).
  - `frontend/src/pages/billing/BillingPage.tsx`: `GST ({previewRate}%)` line on mobile bill view; `previewTaxPaise` client calculation (`Math.round`).
- **Pre-existing tax/GST code in repo:**
  - Frontend: `ReceiptTaxAndQrBlock.tsx`, `BillingPage.tsx` (desktop), `InvoicesHistoryPage.tsx`, `RoomChargesPage.tsx`, `BrandingSettingsPage.tsx`, `CustomerDetailPage.tsx`, `api/orders.ts`, `i18n` EN/TA strings.
  - Backend: `orders/services.py` (`calculate_bill`, `settle_bill`), `orders/migrations/0012_billinvoice_cgst_...`, `core/management/commands/seed.py`, `seed_demo.py`.

### Split Bill & `seat_number`
- **Migration:** `backend/apps/orders/migrations/0004_orderitem_seat_number.py` (`OrderItem.seat_number = PositiveIntegerField(null=True, blank=True)`).
- **Backend endpoints & services:**
  - `orders/services.py:624`: stores `seat_number` on `OrderItem` creation without 1..4 range validation.
  - `orders/views.py:370` (`session_bill` -> `orders/services.py:752` `calculate_bill`): returns whole-session bill; does **not** yet support `?by=seat`.
  - `orders/views.py:459` (`split_preview` -> `orders/services.py:2204` `preview_split_bill`): preview only; no multi-payment split settlement model (`BillPayment` per seat/share, partial payment tracking, idempotency per payment).
- **Frontend:** `FloorPOSPage.tsx` sums `customerTotals` client-side; `BillingPage.tsx` computes equal splits via `computeEqualSplitShares` and item splits via client `reduce` (`subA`/`subB`).

### UPI QR & Manual Confirmation
- **Frontend:** `frontend/src/components/mobile/UpiQrSheet.tsx` builds `upi://pay?pa=...` on the client using hardcoded fallback `servemyfood@upi` and client-computed `amountPaise`. `BillingPage.tsx` settles UPI with zero transaction reference requirement and no warning copy.
- **Backend:** `Branch` has no `upi_id` field or UPI QR string endpoint, no `require_upi_reference` setting, no `UPI confirmed by hand` report or manager alert.

### WebSocket & Live Sync
- **Backend:** `backend/apps/orders/consumers.py` (`BranchStreamConsumer`) and `routing.py` (`ws/v1/branch/<uuid:branch_id>/stream/`).
  - **Gap 1:** Reads JWT from URL query string (`?token=...`).
  - **Gap 2:** Group name is `branch_{tenant_id}_{branch_id}` (tenant + branch scoped), but no per-role event filtering, no periodic deactivation disconnect (<=60s), no per-user connection cap, and no payload privacy allowlist enforcement.
- **Frontend:** `frontend/src/realtime/liveSync.ts` passes `?token=<jwt>` in the WebSocket URL.

---

## 3. Computed Totals: Server vs Client Audit

| Total / Calculation | Location | Where Computed | Compliance |
|---|---|---|---|
| `runningEstimate` (table orders sum) | `FloorPOSPage.tsx` | **Client** (`reduce` over `allOrdersList`) | Non-compliant (should come from server bill endpoint) |
| `estGstPaise` (`* 0.05`) / `estWithTaxPaise` | `FloorPOSPage.tsx` | **Client** (float `* 0.05`) | **Violation** (remove tax completely in S1) |
| `customerTotals` / `custWithTax` | `FloorPOSPage.tsx` | **Client** (`reduce` + `* 0.05`) | **Violation** (must come from server `?by=seat`, no tax) |
| `previewTaxPaise` / `grandTotalPaise` | `BillingPage.tsx` | **Client** (`Math.round` float) | **Violation** (remove tax; total = server sum) |
| `computeEqualSplitShares` / `subA` / `subB` | `BillingPage.tsx` | **Client** | **Violation** (must be server-authoritative or hidden) |
| `BillCalculation.total_paise` | `orders/services.py:calculate_bill` | **Server** (whole paise) | Compliant once tax = 0 |
| `BillInvoice.total_paise` | `orders/services.py:settle_bill` | **Server** (whole paise) | Compliant once tax = 0 |

---

## 4. Production (Railway) Seed / Demo Check (Read-Only)
- `GET https://servemyfood.up.railway.app/health` returned **`200 OK`**.
- Unauthenticated HTTP cannot enumerate user accounts on production (which is expected). Verifying whether demo accounts or seed data exist on Railway requires running `scripts/deploy/preflight.ps1` with read-only admin credentials or Railway shell inspection (tracked in S6).

---

## 5. Feature Decisions (`KEEP` / `REWRITE` / `HIDE`)

| Feature from `8394bb5` | Decision | Rationale |
|---|---|---|
| `getOrderTableLabel()` + `table_session_id`/`table_label` matching | **KEEP** | Fixes real production bug where table orders showed `₹0.00` / `Takeaway`. Add unit tests in S7. |
| Duplicate `TABLE_DETAIL` JSX branch in `FloorPOSPage.tsx` | **REWRITE (DELETE duplicate)** | Dead duplicate code causing double maintenance. |
| 5% GST estimate & GST breakdown lines | **REWRITE (REMOVE)** | Violates S1 (no tax rates/names/lines anywhere). |
| `fetchLiveFloor()` + 4s/12s fallback polling + Refresh buttons | **KEEP** | Improves real-time reliability; add offline fallback tests in S7. |
| WebSocket `?token=` auth in `liveSync.ts` / `consumers.py` | **REWRITE** | Replace URL token with one-time ticket endpoint, role filtering, connection limits, payload allowlist, deactivation disconnect (S4). |
| Custom dish prep notes & order kitchen note | **KEEP (HARDEN)** | Add length limits (100/300), escaping verification, privacy check (never in voice/push), and tests (S7). |
| `seat_number` (1..4) tagging + per-customer totals | **REWRITE** | Validate `1..4` on server, show `Customer N` on KDS, serve totals from `GET /api/v1/table-sessions/{id}/bill/?by=seat` (S2). |
| Client-side Mobile Split Bill UI | **REWRITE or HIDE** | Implement server-authoritative split payments per `ADR-0027` or hide split UI and log gaps in `docs/product/backlog.md` (S2). |
| Client-side `UpiQrSheet` (`servemyfood@upi`, no ref check) | **REWRITE** | Server-built UPI URI from `Branch.upi_id`, reference validation, warning copy, audit + daily report per `ADR-0028` (S3). |
| Share Receipt text | **KEEP (UPDATE)** | Ensure `DEMO RECEIPT - NOT A TAX INVOICE` appears in every shared receipt and zero tax lines (S1). |
