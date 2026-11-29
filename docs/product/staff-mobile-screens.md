# Staff Mobile Screens Specification (Stage 0)

**Scope:** Shared mobile-first phone UI (`360px–430px`, usable in landscape and at `200%` text scale) across Android Staff APK (`VITE_NATIVE=1`) and phone web app (`< 768px`), without altering desktop layouts.

## 1. Role Bottom Navigation Tabs (4 Tabs Max)

| Role | Tab 1 | Tab 2 | Tab 3 | Tab 4 |
|---|---|---|---|---|
| `WAITER` | Tables (`/pos`) | Ready (`/serve`) | Requests (`/serve?tab=requests`) | More |
| `CASHIER` | Billing (`/billing`) | Orders (`/orders`) | Requests (`/serve?tab=requests`) | More |
| `KITCHEN` | Kitchen (`/kds`) | Availability (`/menu/availability`) | — | More |
| `OWNER` / `BRANCH_MANAGER` | Home (`/dashboard`) | Orders (`/orders`) | Tables (`/pos`) | More |
| `PLATFORM_ADMIN` / `INVENTORY_MANAGER` | — | — | — | Plain `"Please use the web app"` screen |

> Counter venues (`TEA_SHOP`, `BAKERY`, `FOOD_COURT`, `QUICK_SERVICE`, `!usesTables`): `Tables` tab displays **`Counter`** (`கவுண்டர்` — needs native review) and the word `table` never appears anywhere in English or Tamil.

---

## 2. Screen List & States

1. **Sign-in (`/login`)** — States: default, show/hide password, submitting, wrong password (generic), rate-limit countdown, forced password change, restaurant suspended, offline.
2. **Allow Alerts (native first-run & `More`)** — States: step 1 (`Allow notifications`), step 2 (`Allow background activity`), step 3 (`Keep the phone volume up`), `Send test alert` (enabled vs push unconfigured message), `Done`, `Skip` (once-warning).
3. **Tables / Counter Home (`/pos`)** — States: area switcher chips, `Free N / Busy N / Ready N` summary chips, `TableTile` (`Free`, `Busy`, `Reserved`, `Cleaning`, `Blocked`, `Food ready` badge), Hotel `Room 201`, Counter `New order` + token list, loading/error/empty/offline.
4. **Seat Guests Sheet** — States: guest count stepper `1..20` (default `2`), `Seat guests` primary button.
5. **Take Order** — States: `< T4 · 2 guests` header, search (EN + TA), sticky category chips, `Recent` (top 8 items, 14 days), `DishRow` (`Veg` / `Non-veg` / `Egg` mark + word, `Sold out`), Variant/Option `BottomSheet` (min/max rules, quick note chips, 100-char note), `CartBar`, `Review` sheet, `Sent to kitchen. Order #N` toast with 30s `Cancel`.
6. **Table Detail** — States: `T4 · 2 guests · seated HH:MM`, rounds with `Placed / Cooking / Ready / Served`, `Add items`, server `Running total (estimate)`, `Request bill` confirm sheet -> `Bill requested HH:MM`, table requests, `Free table` (only after payment).
7. **Ready to Serve (`/serve`)** — States: oldest-first `TicketCard`s (`<3m` green, `3–6m` amber, `>=6m` red + `Late`), `Served`, `Serve all` confirm sheet, Counter `Collected`.
8. **Requests (`/serve?tab=requests`)** — Two segments: `Guest requests` (`Got it` -> `Done`, `>3m` highlight) and `Approvals` (`Accept`, `Reject` with reason chips).
9. **Cashier Billing (`/billing`)** — Unpaid tables & pay-first tokens, server total, `Cash / UPI / Card` (full payment only), optional cash tendered/change, `DEMO RECEIPT - NOT A TAX INVOICE`.
10. **Kitchen Phone (`/kds`)** — Segmented `New | Cooking | Ready` with counts, `TicketCard` (`<10m` green, `10–20m` amber, `>=20m` red), `Start cooking` / `Ready`, Sound-off warning bar.
11. **Manager Home (`/dashboard`)** — `/reports/today/` cards (sales, orders, open orders, average order), late tickets & sold-out count, error state with `Retry`, link to Today's availability.
12. **More** — Language (`English` / `தமிழ்`), Theme (`Light` / `Dark` / `Auto`), Sound & alerts (Start sound, volume, per-event tests, detected voices list), Keep screen on, Notification status & setup (native), Battery guide, Help, About (version), Switch outlet (managers), Sign out.

---

## 3. Target Tap Counts

| Flow | Target Taps |
|---|---|
| Seat a Free table (Tables -> tap Free table -> Seat guests) | **<= 3 taps** |
| First dish (no options) added & sent from seated table | **<= 4 taps** |
| Add 1 more round (1 dish) to a Busy table | **<= 4 taps** |
| Mark a Ready order as Served | **1 tap** |
| Answer a Guest Request (`Got it` -> `Done`) | **2 taps** |

---

## 4. Bilingual Copy (English & Tamil)

> All new Tamil strings below are marked **`needs native review`** until reviewed by a native Tamil speaker.

| Key | English | Tamil | Review Status |
|---|---|---|---|
| `tab.tables` | Tables | மேசைகள் | needs native review |
| `tab.counter` | Counter | கவுண்டர் | needs native review |
| `tab.ready` | Ready | தயார் | needs native review |
| `tab.requests` | Requests | அழைப்புகள் | needs native review |
| `tab.more` | More | அனைத்தும் | needs native review |
| `tab.billing` | Billing | பில்லிங் | needs native review |
| `tab.orders` | Orders | ஆர்டர்கள் | needs native review |
| `tab.kitchen` | Kitchen | சமையலறை | needs native review |
| `tab.availability` | Availability | இருப்பு | needs native review |
| `tab.home` | Home | முகப்பு | needs native review |
| `status.free` | Free | காலி | needs native review |
| `status.busy` | Busy | பயன்பாட்டில் | needs native review |
| `status.cleaning` | Cleaning | சுத்தம் | needs native review |
| `status.reserved` | Reserved | முன்பதிவு | needs native review |
| `status.blocked` | Blocked | முடக்கப்பட்டது | needs native review |
| `status.foodReady` | Food ready | உணவு தயார் | needs native review |
| `status.late` | Late | தாமதம் | needs native review |
| `action.seatGuests` | Seat guests | விருந்தினர்களை அமர்த்தவும் | needs native review |
| `action.markFree` | Mark free | காலியாக்கு | needs native review |
| `action.sendToKitchen` | Send to kitchen | சமையலறைக்கு அனுப்பு | needs native review |
| `action.served` | Served | பரிமாறப்பட்டது | needs native review |
| `action.serveAll` | Serve all | அனைத்தையும் பரிமாறு | needs native review |
| `action.collected` | Collected | பெறப்பட்டது | needs native review |
| `action.gotIt` | Got it | சரி | needs native review |
| `action.done` | Done | முடிந்தது | needs native review |
| `webOnly.notice` | Please use the web app | தயவுசெய்து வலை செயலியைப் பயன்படுத்தவும் | needs native review |
