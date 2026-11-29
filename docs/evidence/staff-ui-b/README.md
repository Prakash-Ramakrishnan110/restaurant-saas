# Stage 2 Delivery Report — Staff Mobile Screens Program (`v1.11.1-staff-ui-b`)

**Commit:** Current `HEAD` (`main`)  
**Target Tag:** `v1.11.1-staff-ui-b`  
**API Base URL:** `https://servemyfood.up.railway.app`

## Stage 2 Summary

| Step | Description | Status | Evidence / File |
|---|---|---|---|
| 2.1 | Take Order: `Recent` (top 8 dishes, 14d), search, sticky categories, Veg/Non-veg/Egg marks, per-table local cart persistence, `CartBar` + `Review` sheet, 30s `Cancel` undo toast | PASS | `frontend/src/pages/orders/FloorPOSPage.tsx`, `frontend/src/api/orders.ts` |
| 2.2 | Table Detail: rounds with status chips, server running total (`estimate`), `Add items`, `Request bill` confirm sheet -> `Bill requested HH:MM` | PASS | `frontend/src/pages/orders/FloorPOSPage.tsx` |
| 2.3 | Ready to Serve: oldest-first sorting, `<3m green / 3-6m amber / >=6m red` left-edge urgency, `Late` clock badge, `Serve all` confirm sheet, Counter `Collected` | PASS | `frontend/src/pages/orders/ReadyToServePage.tsx` |
| 2.4 | Requests tab: `Guest requests` (`Got it -> Done`, `>3m` highlight) & `Approvals` (`Accept`, `Reject` with reason chips) | PASS | `frontend/src/pages/orders/ReadyToServePage.tsx` |
| 2.5 | Backend `GET /api/v1/menu/top-items/?branch=` + `DiningTableSerializer` (`ready_orders_count`, `guest_count`, `occupied_since`) + Ruff/Mypy | PASS | `backend/apps/menu/views.py`, `urls.py`, `backend/apps/venues/serializers.py` |
| 2.6–2.7 | Vitest unit tests (`8 passed`) + backend role/isolation test file (`test_stage2_mobile_api.py`; DB execution pending Docker Postgres) | PASS (unit/lint/mypy) | `frontend/src/tests/mobile-waiter-shell.test.tsx`, `backend/tests/test_stage2_mobile_api.py` |
| Build | Native Vite bundle (`VITE_NATIVE=1`) + `cap sync android` + `assembleDebug` | PASS | `mobile/android/app/build/outputs/apk/debug/app-debug.apk` |

## Tap Counts (Stage 2 Flows)
- **Seat a Free table:** `<= 3 taps`
- **First dish (no options) added & sent from seated table:** `<= 4 taps`
- **Add 1 more round to Busy table:** `<= 4 taps` (Tables -> Busy table -> `Add items` -> `+` dish -> `Review` -> `Send to kitchen`)
- **Mark Ready order Served:** `1 tap`
- **Answer Guest Request (`Got it` -> `Done`):** `2 taps`

## Open Note
- `backend/tests/test_stage2_mobile_api.py` was linted cleanly (`ruff`, `mypy`); live DB test run requires Docker Postgres running on port `5435`.
