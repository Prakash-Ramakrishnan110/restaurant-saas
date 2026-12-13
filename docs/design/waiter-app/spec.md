# Waiter App - Final Design Specification (Phone)

**Reference Design:** `servemyfood_waiter_pos_showcase_v2_1796989975386.jpg` (5-phone showcase: Tables, Order, KOTs, Bill & Settlement, Shift & Profile)  
**Target Viewport:** Phone (`<= 480px`, tested at `412x915`, `390x844`, `360x640`, `320x568`) for `WAITER` role in phone browser and Android app (`VITE_NATIVE=1`).

---

## 1. Design Tokens

### 1.1 Light & Dark Theme Surfaces
| Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F6F7FA` | `#071426` | App background |
| `--bg-card` | `#FFFFFF` | `#0B1F3B` | Cards, sheets, tiles |
| `--border-subtle` | `#E4E8EF` | `#1E3A5F` | Card & chip borders |
| `--brand-navy` | `#0B1F3B` | `#0B1F3B` | BrandBar, headers, primary dark text |
| `--brand-bar-gradient` | `linear-gradient(135deg, #0B1F3B 0%, #132D54 100%)` | `linear-gradient(135deg, #071426 0%, #0B1F3B 100%)` | Top BrandBar |
| `--text-primary` | `#0B1F3B` | `#F8FAFC` | Primary headings & body |
| `--text-secondary` | `#5A6B82` | `#94A3B8` | Subtitles, metadata, timestamps |

### 1.2 Brand & Action Accents (with D1 Accessibility Deviations)
| Token | Hex | Usage & Contrast |
| :--- | :--- | :--- |
| `--brand-orange` | `#FF6A00` | Primary CTAs, active filter chip ("All"), active More tile, active TabBar top bar. **Always uses `#0B1F3B` navy text (never white).** |
| `--brand-orange-text` | `#C2410C` | Orange text on white/light surfaces (~5.2:1 contrast). |
| `--brand-orange-graphic` | `#E85D04` | Icons & graphics (~3.5:1 contrast). |

### 1.3 Status Colours (Every status = Colour + Icon + Word)
| Status | Background Tint | Border | Text / Icon |
| :--- | :--- | :--- | :--- |
| **Available** | `#ECFDF5` | `#A7F3D0` | `#047857` (Green) |
| **Occupied** (D2: Rose everywhere) | `#FFF1F2` | `#FECDD3` | `#BE123C` (Rose) |
| **Reserved** | `#F5F3FF` | `#DDD6FE` | `#6D28D9` (Purple) |
| **Cleaning / Food Ready** | `#FFFBEB` | `#FDE68A` | `#B45309` (Amber) |
| **Blocked / Offline** | `#F1F5F9` | `#CBD5E1` | `#475569` (Grey) |

### 1.4 Order Status Pills
| Status | Background | Text |
| :--- | :--- | :--- |
| **New (PLACED)** | `#EFF6FF` | `#1D4ED8` (Blue) |
| **Preparing** | `#FFFBEB` | `#B45309` (Amber) |
| **Ready** | `#ECFDF5` | `#047857` (Green) |

### 1.5 Typography, Radii & Spacing
- **Font Family:** `Inter`, `Plus Jakarta Sans`, `Noto Sans Tamil` (for Tamil), `tabular-nums` on all prices (`₹`), quantities, timers, and KOT IDs.
- **Font Sizes & Weights:**
  - Greeting / Screen Title: `20px`–`22px` (`700` Bold)
  - Table Tile Label: `>= 22px` (`700` Bold)
  - StatCard Number: `24px`–`28px` (`700` Bold)
  - Body / Card Title: `16px` (`600` SemiBold)
  - Labels / Chips / Pills: `14px` (`500`–`600`)
  - Minimum text size: `12px` (no text under `12px`)
- **Radii:** Cards `16px`, Tiles `12px`–`16px`, FilterChips & StatusPills `9999px` (pill), Primary Buttons `12px`.
- **Spacing & Tap Targets (D4):**
  - Chips & secondary buttons: `>= 44px` height
  - Primary buttons & table tiles: `>= 56px` height
  - Minimum gap between neighbours: `>= 12px`

---

## 2. Screens & Components

### 2.1 Persistent Shell
- **BrandBar:** Navy gradient (`#0B1F3B`), orange hat tile (`#FF6A00` with navy icon), app name (`ServeMyFood`), branch name, green `Live` pill, speaker button (sound on/off state).
- **TabBar (4 tabs):** Orange top-bar (`#FF6A00`) on active tab with navy label; badges for Ready/Pending counts.
  - Restaurant/Hotel: `Tables` (or `Orders` for counter venues), `Ready to Serve`, `Requests`, `More` (All Options).

### 2.2 Screen 1: Dashboard & Tables
- **Dashboard:** Plain-text greeting (`Hello, <FirstName>` + device-locale date), 6 tappable `StatCard`s (Total tables, Available, Occupied, Active orders, Ready to serve, Pending requests — or counter-venue equivalents: Counter orders, Tokens waiting, Ready for pickup), 6 `QuickAction` tiles (Open tables, New order, Live orders, Ready to serve, Guest requests, Menu).
- **Tables View:** Search input, FilterChips (`All`, `Available`, `Occupied`, `Reserved` with server counts), 3-column grid of `TableTile`s (icon + label `>= 22px` + status word + Food Ready badge when an order is `READY`).

### 2.3 Screen 2: Order Taking
- **ScreenHeader:** Back arrow, table/token context, search icon.
- **Controls:** Dish search, `Pure Veg` toggle, horizontal category pills, menu item cards with FSSAI veg/non-veg/egg mark + word, price, `+ Add` / `− qty +` stepper, sticky bottom cart bar (`Fire KOT to Kitchen`).

### 2.4 Screen 3: Live KOTs
- **FilterChips:** `All`, `New`, `Preparing`, `Ready` with server counts.
- **OrderCards:** Table/token label (large), KOT/order number, item count, waiting time + `Late` tag (amber >= 3m, red >= 6m), `StatusPill`, chef notes, `Confirm Served` / `Mark Ready` action.

### 2.5 Screen 4: Bill & Settlement
- **Order Summary & Payment:** Itemized list, server-computed totals (no tax rate/name/line per Rule 2), `BharatUPI QR` card, `Settle & Free Table` CTA.

### 2.6 Screen 5: All Options (More)
- **Profile & Preferences:** Staff profile, Sound On/Off, Language (`English` / `தமிழ்`), Dark/Light toggle, Keep screen on, Test sound & voice, `FLOOR SERVICE` links, About/version, Sign out (red outline + confirm sheet). Active page tile highlighted with `#FF6A00` fill and `#0B1F3B` navy text.

---

## 3. Icon List (Lucide)
`LayoutGrid`, `UtensilsCrossed`, `ClipboardList`, `Bell`, `MoreHorizontal`, `Volume2`, `VolumeX`, `Search`, `ArrowLeft`, `Plus`, `Minus`, `Users`, `Clock`, `CheckCircle2`, `AlertCircle`, `RefreshCw`, `Moon`, `Sun`, `Globe`, `LogOut`, `ChefHat`, `Wifi`, `WifiOff`.

---

## 4. Required Deviations (D1–D8)
- **D1 (Orange Contrast):** Brand orange fills (`#FF6A00`) use `#0B1F3B` navy text, never white. Orange text on white uses `#C2410C` (~5.2:1); icons/graphics use `#E85D04` (~3.5:1). Orange is never a status colour.
- **D2 (One Occupied Colour):** Use rose (`#BE123C` / `#FFF1F2` / `#FECDD3`) for Occupied everywhere (dashboard card, grid tile, filter chip). Every status is always colour + icon + word.
- **D3 (Green Serve Button):** Ensure `>= 4.5:1` contrast (use `#047857` / `#0F9D58` with `#FFFFFF` or `#0B1F3B` verified by contrast test).
- **D4 (Tap Targets):** Chips/secondary buttons `>= 44px` height; primary buttons/table tiles `>= 56px` height; `>= 12px` gap; no text `< 12px` (labels `14px`, body `16px`).
- **D5 (No Emoji):** Plain text greeting `Hello, <FirstName>` + device-locale date.
- **D6 (Live Orders & Ready Cards):** Always show large table/token label, order number, item count, waiting time with `Late` tag (amber >= 3m, red >= 6m), and `StatusPill`.
- **D7 (Venue-Aware Labels):** Counter venues show `Counter orders` and `Tokens` (no `table` word in EN or TA; first tab becomes `Orders`). Hotels show `Rooms` where rooms exist.
- **D8 (Server Numbers Only):** Dashboard counts come from `GET /api/v1/waiter/summary/?branch=`; filter chip counts come from the server; client never sums lists.
