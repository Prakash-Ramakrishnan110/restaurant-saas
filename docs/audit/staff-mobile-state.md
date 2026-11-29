# Staff Mobile State Audit (Stage 0)

**Audited At:** 2026-11-29  
**Viewports Reviewed:** `390x844` (Pixel / iPhone 14) and `360x640` (Compact Android)  
**Scope:** Current mobile web & native Capacitor shell across Waiter, Cashier, Kitchen, and Owner/Branch Manager roles (`/pos`, `/orders/ready`, `/kds`, `/billing`, `/orders/live`, Requests, Approvals, Sound Settings).

---

## Screen Decisions (`KEEP` / `REWRITE` / `REMOVE`)

| Screen / Route | Current State Summary | Decision |
|---|---|---|
| `/login` (Sign-in) | Split web hero works on desktop; native mode uses dedicated single-card view, missing show/hide password toggle | **REWRITE** (add show/hide password toggle, full state coverage) |
| First-run Alert Setup | Native-only 3-step onboarding exists; needs live permission status, `Skip` once-warning, and battery guide link | **REWRITE** |
| `/pos` (Tables & Take Order) | Desktop uses 3-column grid; native mode has 2-step Tables -> Take Order, but lacks `Seat guests` sheet, `Recent` top items, variant/option `BottomSheet`, `Table detail` rounds, and Counter-venue wording | **REWRITE** (shared phone-first Design System) |
| `/orders/ready` (`/serve`) | Native card layout exists; lacks color-coded age edge (<3m green, 3-6m amber, >=6m red), `Serve all` confirm sheet, Counter `Collected` wording, and 2-step `Got it -> Done` requests | **REWRITE** |
| `/orders/live` (`/orders`) | Card list works on desktop, cramped filter chips and header actions on `360x640`; Approvals buried in Live Orders | **REWRITE** (move Approvals into `Requests` tab on phone; keep full list on desktop) |
| `/kds` (Kitchen) | Multi-column KDS grid overflows on `360px` phones; needs `New \| Cooking \| Ready` segmented control on phone | **REWRITE** (phone segmented view; keep desktop KDS untouched) |
| `/billing` (Cashier) | Multi-panel desktop billing form scrolls excessively on phones and exposes complex desktop controls | **REWRITE** (Stage 3 phone Billing + `Cash / UPI / Card` + `DEMO RECEIPT`) |
| `/dashboard` (Manager Home) | Dense multi-chart onboarding/analytics page; too heavy for `360x640` phones | **REWRITE** (Stage 3 compact phone Home cards + `/reports/today/` error state) |
| `/settings/sound` & `More` | `MobileMoreSheet` exists for native only; phone web lacks unified `More` sheet and detected voices test | **REWRITE** |
| Desktop-only admin/reports on phone | Complex tables & charts clip horizontally on `360x640` | **REMOVE** from phone primary tabs (`PLATFORM_ADMIN` / `INVENTORY_MANAGER` show `"Please use the web app"`) |

---

## Concrete Defects Found (34 Defects)

### Header, Navigation & Layout (1–10)
1. **Top bar truncation on 360px phone web:** Brand logo + venue name + 5 right-side icons collide when `!isNativeApp()` on `360x640`.
2. **Inconsistent phone web vs native APK shell:** Phone web (`!isNativeApp()`) shows the old sidebar drawer & 5-icon header instead of the shared phone `TopBar` + 4-tab `TabBar`.
3. **Bottom tab bar role mismatch:** `CASHIER`, `KITCHEN`, and `OWNER/MANAGER` tabs on phone web do not match the 4-tab role spec (`Billing/Orders/Requests/More`, `Kitchen/Availability/More`, `Home/Orders/Tables/More`).
4. **`PLATFORM_ADMIN` and `INVENTORY_MANAGER` on phone:** Currently render full desktop admin/inventory screens with horizontal table overflow instead of `"Please use the web app"`.
5. **Sub-12px micro-labels:** Multiple badges and helper labels use `text-[10px]` or `text-[11px]`, failing the `>= 12px` minimum readability rule at 100% and 200% scale.
6. **Sub-56px tap targets:** Header icon buttons (`32px–36px`), filter chips (`30px–32px`), and dish `- / +` steppers (`36px`) are below the `56px` phone touch target minimum.
7. **Tight neighbour spacing:** Action buttons in headers and cards use `gap-1` (`4px`) or `gap-1.5` (`6px`) instead of `>= 12px`.
8. **Page-level double scrolling:** `FloorPOSPage` and `ReadyToServePage` rely on outer window scroll on mobile web rather than fixed `TopBar` + scrollable `dvh` content + fixed `TabBar`.
9. **200% text scale clipping:** Fixed heights (`h-9`, `h-[64px]`, `truncate`) clip Tamil and English labels when font scale is 200%.
10. **Missing pull-to-refresh:** Waiters on phone web and APK must tap a small refresh icon rather than pulling down to refresh.

### Sign-in & First-Run Alerts (11–14)
11. **Missing password show/hide toggle:** `LoginPage` password input has no visibility toggle button (`56px` accessible control).
12. **Native-only Sign-in styling:** Phone web users on `360x640` see the desktop card with marketing/dev footer links instead of the clean Staff Sign-in layout.
13. **Missing `Skip` once-warning on Allow Alerts:** `NativeShellGuards` has `Done` and `Send test alert`, but lacks a `Skip` link with a one-time warning when alerts are skipped.
14. **Test alert disabled state:** `Send test alert` does not indicate clearly when push/local alerts are unconfigured vs ready.

### Tables, Counter & Take Order (15–24)
15. **Missing `Seat guests` BottomSheet on Free table tap:** Tapping a Free table currently skips directly to Take Order (auto-seating 2 guests) instead of offering a 1-tap `Seat guests` stepper sheet (`1..20`, default `2`, <= 3 taps total).
16. **Missing `Table detail` screen for Busy tables:** Tapping a Busy table jumps straight to Take Order without showing existing rounds, running server total, `Request bill`, or table requests.
17. **Missing `Mark free` flow on `Cleaning` tables:** Tapping a `Cleaning` table does not offer a 1-tap `Mark free` action.
18. **Counter venue uses the word `Table`:** Counter/tea-shop/bakery venues still see `"Floor Tables"` / `"Table"` labels in mobile headers or fallbacks instead of `Counter orders` and `Token #`.
19. **Missing `Recent` (Top 8 dishes) row:** Waiters must search or browse categories instead of tapping top-ordered dishes from the last 14 days (`GET /api/v1/menu/top-items/?branch=`).
20. **Missing variant & option-group `BottomSheet`:** Dishes with variants/add-ons cannot be customized cleanly in a drag-handle `BottomSheet` with radio buttons and min/max option rules.
21. **Missing `30s Cancel` toast after sending order:** Sending an order shows a static toast without a 30-second undo `Cancel` link while status is `PLACED`.
22. **No per-table local cart persistence:** Switching between two tables overwrites or mixes the active cart instead of persisting item IDs, quantities, and notes per table.
23. **Sold-out race protection:** If an item becomes unavailable mid-order, the cart does not highlight the unavailable item and block `Send` until removed.
24. **Veg / Non-veg / Egg mark missing word:** Dish rows in desktop/legacy views show icons without always pairing the mark shape with the text word (`Veg`, `Non-veg`, `Egg`).

### Ready, Requests, Approvals & Role Screens (25–34)
25. **Missing left-edge urgency colour on Ready cards:** `ReadyToServePage` lacks `<3m green / 3-6m amber / >=6m red` left-border threshold indicators.
26. **Missing `Serve all` confirm sheet:** Tables with multiple ready orders require tapping `Served` separately for each ticket instead of offering `Serve all`.
27. **Single-step `Done` on Guest Requests:** Requests jump straight to `Done` without the `Got it -> Done` 2-step acknowledgment and `> 3 min` overdue highlight.
28. **Approvals separated from Requests:** Pending QR order approvals live on `/orders/live` instead of a segment inside the `Requests` tab on phones.
29. **Reject without quick reason chips:** Rejecting a QR order requires typing into a text box instead of 1-tap reason chips (`Out of stock`, `Wrong table`, `Kitchen closed`, `Other`).
30. **Kitchen `/kds` horizontal overflow on 360px:** KDS multi-column board overflows horizontally on phones instead of showing `New | Cooking | Ready` segmented tabs.
31. **Cashier `/billing` cramped on phone:** Desktop billing split-pane with discount/loyalty/split forms is unusable on `360x640`.
32. **Manager `/dashboard` shows zeros on failed API:** Failed widget fetches can display `0` instead of an explicit `ErrorState` with `Retry`.
33. **Missing `Keep screen on` & detected-voices test in `More`:** Staff cannot keep the screen awake or inspect available SpeechSynthesis voices from `More`.
34. **Missing `notificationCopy.ts` & `NOTIFICATION_COPY.md`:** Bilingual EN/TA lock-screen copy catalog is not centralized with privacy unit tests.
