# Stage 1 Delivery Report — Staff Mobile Screens Program (`v1.11.0-staff-ui-a`)

**Commit:** Current `HEAD` (`main`)  
**Target Tag:** `v1.11.0-staff-ui-a`  
**API Base URL:** `https://servemyfood.up.railway.app`

## Stage 0 & Stage 1 Summary

| Step | Description | Status | Evidence / File |
|---|---|---|---|
| Stage 0 | Current phone experience audit (34 concrete defects, KEEP/REWRITE/REMOVE) | PASS | `docs/audit/staff-mobile-state.md` |
| Stage 0 | Screen spec, bilingual EN/TA copy (`needs native review`), target tap counts | PASS | `docs/product/staff-mobile-screens.md` |
| Design System | `TopBar`, `TabBar`, `StatusChip`, `VegMark`, `EmptyState`, `ErrorState`, `OfflineBanner`, `Toast`, `BottomSheet`, `ConfirmSheet`, `QtyStepper`, `TableTile`, `DishRow`, `CartBar` | PASS | `frontend/src/components/mobile/PhonePrimitives.tsx`, `PhoneSheets.tsx` |
| 1.1 | Role 4-tab bottom bars (`WAITER`, `CASHIER`, `KITCHEN`, `OWNER/BRANCH_MANAGER`), `PLATFORM_ADMIN` & `INVENTORY_MANAGER` web-only screen, `sidebar-map.md` updated | PASS | `frontend/src/components/layout/MobileBottomNav.tsx`, `AppShell.tsx`, `docs/product/sidebar-map.md` |
| 1.2 | Sign-in screen with `Staff app` label, password show/hide toggle, `#FF6A00` + `#0B1F3B` contrast | PASS | `frontend/src/pages/auth/LoginPage.tsx` |
| 1.3 | First-run `Hear orders even when the phone is locked` 3-step screen, `Send test alert`, `Done`, `Skip` once-warning | PASS | `frontend/src/components/native/NativeShellGuards.tsx` |
| 1.4 | Tables home (`Free / Busy / Ready`), `Seat guests` BottomSheet (<= 3 taps), `Cleaning -> Mark free`, `Reserved` sheet, Counter venue `Counter orders` (no `table` word) | PASS | `frontend/src/pages/orders/FloorPOSPage.tsx` |
| 1.5 | Vitest golden role/venue tab tests & Design System component tests (`7 passed`) | PASS | `frontend/src/tests/mobile-waiter-shell.test.tsx`, `native-bridge.test.tsx` |
| Build | Native Vite bundle (`VITE_NATIVE=1`, ~121 KB gzip initial JS < 400 KB limit) + `cap sync android` + `assembleDebug` | PASS | `mobile/android/app/build/outputs/apk/debug/app-debug.apk` |

## Tap Counts (Measured Flow)
- **Seat a Free table:** `3 taps` (Tables -> tap Free table -> tap `Seat guests`, or `2 taps` with default 2 guests).
- **Mark Cleaning table free:** `2 taps` (tap Cleaning table -> tap `Mark free`).

## Open Items / Next Stage
- Stage 2 will add `GET /api/v1/menu/top-items/?branch=`, variant/option `BottomSheet`, `Table detail` rounds + `Request bill`, `30s Cancel` toast, `Serve all`, `Got it -> Done` requests, `Approvals` segment, and Playwright 2-user E2E tests.
- Real-device testing on 3 Android phones to be recorded in `docs/mobile/device-tests.md`.
