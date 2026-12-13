# Waiter UI Gap Audit (Stage 0)

**Comparison:** Current Phone Screens (`/pos`, `/serve`, `/orders`, Requests, More) vs. `docs/design/waiter-app/spec.md` (`412x915` reference viewport).

---

## Screen-by-Screen Comparison

1. **Shell & BrandBar:**
   - Current: Uses generic `AppShell` header with inconsistent height, no dedicated navy gradient `BrandBar`, no orange hat tile, and speaker/live indicators are not unified.
   - Target: Navy gradient `BrandBar` (`#0B1F3B`), orange hat tile (`#FF6A00` + navy icon), branch name, green `Live` pill, and speaker button.
2. **Bottom Navigation (`TabBar`):**
   - Current: 5-tab bar (`Home`, `Orders`, `Menu`, `Reports`, `More`) with `Reports` exposed to waiters and no orange top-bar indicator.
   - Target: 4-tab bar (`Tables`/`Orders`, `Ready to Serve`, `Requests`, `More`) with `#FF6A00` top-bar indicator, navy active label, and server-driven count badges.
3. **Dashboard & Tables (`/pos`):**
   - Current: No dedicated Waiter Dashboard with 6 `StatCard`s and `QuickAction` tiles; table grid uses inconsistent occupied colours (orange in some places, red in others) and lacks `>= 22px` table labels and `>= 56px` tile heights.
   - Target: Plain-text greeting (`Hello, <FirstName>`), 6 tappable `StatCard`s from `GET /api/v1/waiter/summary/?branch=`, 6 `QuickAction` tiles, and 3-column `TableTile` grid with rose Occupied status.
4. **Live Orders (`/orders`) & Ready to Serve (`/serve`):**
   - Current: Dense cards with small `< 12px` metadata, missing `Late` tags (amber >= 3m, red >= 6m), and inconsistent status pill colours.
   - Target: `OrderCard`s with large table/token label, order number, item count, waiting timer + `Late` tag, and `StatusPill` (`New` blue, `Preparing` amber, `Ready` green).
5. **All Options (`More`):**
   - Current: Flat list without `FLOOR SERVICE` grouping, missing active-page orange highlight, and inconsistent dark-mode/language toggles.
   - Target: Grouped `All Options` with Sound, Language (`English` / `தமிழ்`), Dark/Light, Keep screen on, Test sound/voice, `FLOOR SERVICE`, and red-outline Sign out.

---

## Defect List (26 Defects)

1. **Missing `BrandBar`:** Current mobile header lacks `#0B1F3B` navy gradient, orange hat tile, and unified `Live` + speaker controls.
2. **White text on orange CTAs:** Current buttons use `#FFFFFF` on `#FF6A00` (~2.9:1 contrast, fails WCAG AA; violates D1).
3. **Inconsistent Occupied status colour:** Tables use orange/amber in some views and red in others instead of unified rose (`#BE123C` / `#FFF1F2`, violates D2).
4. **Status shown by colour alone:** Several badges omit the icon + word pair (violates D2).
5. **Tap targets under 44px/56px:** Filter chips (`h-8` / `32px`) and secondary buttons are below `44px`; table tiles are below `56px` (violates D4).
6. **Text smaller than 12px:** `text-[10px]` and `text-[11px]` used in order metadata and table sub-labels (violates D4).
7. **Missing Waiter Dashboard:** No home summary screen with 6 `StatCard`s and 6 `QuickAction` tiles for `WAITER`.
8. **Client-side count summing:** Current UI derives counts by filtering/summing client arrays instead of `GET /api/v1/waiter/summary/?branch=` (violates D8).
9. **Missing `GET /api/v1/waiter/summary/` endpoint:** Backend lacks dedicated waiter summary endpoint with branch-scoped counts.
10. **Table word shown for counter venues:** Counter/tea-shop venues still display "Table" labels instead of "Counter orders" / "Tokens" (violates D7).
11. **5-tab bottom bar exposes `Reports`:** Waiter bottom nav includes `Reports` instead of the 4-tab `Tables`, `Ready to Serve`, `Requests`, `More` layout.
12. **Missing active tab orange top-bar:** `MobileBottomNav` lacks the `#FF6A00` top-bar indicator on the active tab.
13. **TableTile label font too small:** Table labels are `14px`–`16px` instead of `>= 22px` bold.
14. **Missing Food Ready badge on TableTile:** Tables with `READY` orders do not consistently show a `Food Ready` badge on the tile.
15. **Missing `Late` tag on KOT/Ready cards:** Orders waiting >= 3m (amber) or >= 6m (red) lack the `Late` tag (violates D6).
16. **Missing dark mode tokens:** Dark theme surfaces (`#071426` canvas, `#0B1F3B` card, `#1E3A5F` border) are not systematically applied across phone components.
17. **No automated token contrast test:** No Vitest check verifies `>= 4.5:1` text and `>= 3:1` graphics contrast in both light and dark themes.
18. **Missing `ScreenHeader` component:** Sub-screens use ad-hoc back buttons and titles without count badges or search triggers.
19. **Missing `StatCard` & `QuickAction` components:** No reusable 2-column stat or quick-action tile primitives.
20. **Missing `FilterChip` component:** Filter pills lack `>= 44px` height, `12px` spacing, and server count badges.
21. **Missing `StatusPill` component:** Order status pills (`New` blue, `Preparing` amber, `Ready` green) are not standardized.
22. **Missing `ConfirmSheet` & `ErrorState`:** Destructive/bulk actions and API failures lack standardized mobile sheets and retryable error states (dashboard shows `0`s on error instead of `ErrorState`).
23. **Missing `OfflineBanner` integration:** Offline state is not surfaced as a compact phone banner with queued-order visibility.
24. **Veg/Non-veg/Egg marks lack word:** Food type indicators rely on coloured dots/squares without accompanying text.
25. **Horizontal overflow at `320x568`:** Long Tamil labels and filter rows overflow horizontally on narrow viewports.
26. **Missing `docs/product/backlog.md`:** Out-of-scope items (waiter shifts/assignments, offline order queue, push notifications, cashier/kitchen redesign, tablet/iPhone) are not yet documented in `docs/product/backlog.md`.
