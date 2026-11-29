# Stage 3 Delivery Report — Staff Mobile Screens Program (`v1.11.2-staff-ui-c`)

**Commit:** Current `HEAD` (`main`)  
**Target Tag:** `v1.11.2-staff-ui-c`  
**API Base URL:** `https://servemyfood.up.railway.app`

## Stage 3 Summary

| Step | Description | Status | Evidence / File |
|---|---|---|---|
| 3.1 | Cashier phone UI: unpaid tables & pay-first tokens, line items, server total, `Cash / UPI / Card` full payment, `DEMO RECEIPT - NOT A TAX INVOICE` print | PASS | `frontend/src/pages/billing/BillingPage.tsx` |
| 3.2 | Kitchen phone UI: `New \| Cooking \| Ready` segmented control, `<10m / 10-20m / >=20m` timer colors, `Start cooking` / `Ready`, sound-off warning bar | PASS | `frontend/src/pages/kds/KDSPage.tsx` |
| 3.3 | Owner & Manager Home: `/reports/today/` cards (sales, orders, average order, late kitchen), `ErrorState` with `Retry` (never zeros), availability link | PASS | `frontend/src/pages/dashboard/DashboardPage.tsx` |
| 3.4 | Expanded More: `Keep Screen On` (`@capacitor-community/keep-awake`), `Test Sound & Voice` (detected voices count), language, theme, sign out | PASS | `frontend/src/components/layout/MobileMoreSheet.tsx` |
| 3.5 | Bilingual alert copy catalog (`EN` + `TA` `needs native review`) + privacy tests proving no names/notes/prices and Counter `Token` rule | PASS | `frontend/src/native/notificationCopy.ts`, `docs/mobile/NOTIFICATION_COPY.md` |
| 3.6–3.7 | Vitest (`9 passed`, `2 files`), native Vite build (`VITE_NATIVE=1`), `cap sync android`, `assembleDebug` (`5,226,885` bytes / `4.98 MB`) | PASS | `frontend/src/tests/mobile-waiter-shell.test.tsx`, `mobile/android/app/build/outputs/apk/debug/app-debug.apk` |
