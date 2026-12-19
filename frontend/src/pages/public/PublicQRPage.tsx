import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  Search,
  UtensilsCrossed,
  ShoppingBag,
  Plus,
  Minus,
  X,
  WifiOff,
  AlertCircle,
  Lock,
  Sparkles,
  Trash2,
  Bell,
  History,
  RotateCcw,
  BadgePercent,
  ChevronDown,
  Sunrise,
  Sun,
  Coffee,
  Moon,
} from "lucide-react";
import { publicQrApi, PublicQRMenuResponse, PublicMenuItem, FoodType } from "../../api/publicQr";
import { ComboImageCollage } from "../../components/menu/ComboImageCollage";
import { formatRupees } from "../../utils/currency";
import { evaluateBrandColor } from "../../lib/colorUtils";
import {
  CustomerLang,
  getPublicQrCopy,
  pickLocalized,
  getCustomerInitialLang,
} from "./publicQrStrings";

function formatOfferDateRange(from?: string | null, until?: string | null): string {
  const fmt = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };
  if (from && until) return `${fmt(from)} – ${fmt(until)}`;
  if (until) return `Till ${fmt(until)}`;
  if (from) return `From ${fmt(from)}`;
  return "";
}

interface StoredCartItem {
  menu_item_id: string;
  variant_id: string | null;
  option_ids: string[];
  quantity: number;
  notes: string;
}

interface StoredCart {
  items: StoredCartItem[];
  notes: string;
}

function getCartStorageKey(token: string): string {
  return `smf_qr_cart_${token}`;
}

function readCartFromSession(token: string): StoredCart {
  try {
    const raw = sessionStorage.getItem(getCartStorageKey(token));
    if (!raw) return { items: [], notes: "" };
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) return { items: [], notes: "" };
    return {
      items: parsed.items.map((it: any) => ({
        menu_item_id: String(it.menu_item_id || ""),
        variant_id: it.variant_id ? String(it.variant_id) : null,
        option_ids: Array.isArray(it.option_ids) ? it.option_ids.map(String) : [],
        quantity: Math.max(1, Math.min(10, Number(it.quantity) || 1)),
        notes: typeof it.notes === "string" ? it.notes.slice(0, 200) : "",
      })),
      notes: typeof parsed.notes === "string" ? parsed.notes.slice(0, 300) : "",
    };
  } catch {
    return { items: [], notes: "" };
  }
}

function writeCartToSession(token: string, cart: StoredCart): void {
  try {
    sessionStorage.setItem(getCartStorageKey(token), JSON.stringify(cart));
  } catch {
    // Ignore storage quota errors
  }
}

interface StoredOrderHistoryEntry {
  order_number: string;
  tracking_token: string;
  created_at: string;
  items: Array<{ menu_item_id: string; variant_id: string | null; quantity: number; name: string }>;
}

const HISTORY_OPTIN_KEY = "smf_qr_history_optin";
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function readHistoryOptIn(): boolean {
  try {
    return localStorage.getItem(HISTORY_OPTIN_KEY) !== "false";
  } catch {
    return true;
  }
}

function readOrderHistory(token: string): StoredOrderHistoryEntry[] {
  try {
    const raw = localStorage.getItem(`smf_qr_history_${token}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - THIRTY_DAYS_MS;
    return parsed
      .filter((e: any) => e && e.tracking_token && new Date(e.created_at).getTime() >= cutoff)
      .slice(0, 10);
  } catch {
    return [];
  }
}

function writeOrderHistory(token: string, entries: StoredOrderHistoryEntry[]): void {
  try {
    localStorage.setItem(`smf_qr_history_${token}`, JSON.stringify(entries.slice(0, 10)));
  } catch {
    // Ignore storage quota errors
  }
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `qr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SM";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function FoodTypeBadge({
  foodType,
  lang,
  showLabel = true,
}: {
  foodType: FoodType;
  lang: CustomerLang;
  showLabel?: boolean;
}) {
  const copy = getPublicQrCopy(lang);
  const isNonVeg = foodType === "NON_VEG";
  const isEgg = foodType === "EGG";
  const label = isNonVeg ? copy.nonVeg : isEgg ? copy.egg : copy.veg;
  const borderClass = isNonVeg
    ? "border-red-600 text-red-700 dark:text-red-400"
    : isEgg
      ? "border-amber-600 text-amber-800 dark:text-amber-300"
      : "border-emerald-700 text-emerald-800 dark:text-emerald-300";
  const dotClass = isNonVeg ? "bg-red-600" : isEgg ? "bg-amber-600" : "bg-emerald-700";

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold" title={label}>
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center w-4 h-4 rounded-sm border ${borderClass}`}
      >
        <span className={`w-2 h-2 rounded-full ${dotClass}`} />
      </span>
      {showLabel && <span className={borderClass.split(" ").slice(1).join(" ")}>{label}</span>}
    </span>
  );
}

export const PublicQRPage: React.FC = () => {
  const { token = "" } = useParams<{ token: string }>();
  const navigate = useNavigate();

  const [lang, setLang] = useState<CustomerLang>(() => getCustomerInitialLang());
  const [menu, setMenu] = useState<PublicQRMenuResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [invalidQR, setInvalidQR] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeCategoryId, setActiveCategoryId] = useState<string>("ALL");
  const [dietFilter, setDietFilter] = useState<"ALL" | "VEG" | "NON_VEG" | "EGG">("ALL");
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  // Cart persisted in sessionStorage (item ids & quantities only)
  const [cart, setCart] = useState<StoredCart>(() => readCartFromSession(token));
  // Signed table session token kept strictly in React memory (never localStorage/sessionStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  // Item customization bottom sheet
  const [sheetItem, setSheetItem] = useState<PublicMenuItem | null>(null);
  const [sheetVariantId, setSheetVariantId] = useState<string | null>(null);
  const [sheetOptionIds, setSheetOptionIds] = useState<string[]>([]);
  const [sheetQty, setSheetQty] = useState<number>(1);
  const [sheetNote, setSheetNote] = useState<string>("");
  const [sheetError, setSheetError] = useState<string | null>(null);

  // Cart sheet & submission state
  const [cartOpen, setCartOpen] = useState<boolean>(false);
  const [guestLabel, setGuestLabel] = useState<string>(() => {
    try {
      return localStorage.getItem("smf_qr_guest_name") || "";
    } catch {
      return "";
    }
  });
  const [guestPhone, setGuestPhone] = useState<string>(() => {
    try {
      return localStorage.getItem("smf_qr_guest_phone") || "";
    } catch {
      return "";
    }
  });
  const [diningPreference, setDiningPreference] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [staffRequiredBanner, setStaffRequiredBanner] = useState<boolean>(false);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());

  // Phone-only order history (opt-in, off by default) & service requests
  const [historyOptIn, setHistoryOptIn] = useState<boolean>(() => readHistoryOptIn());
  const [orderHistory, setOrderHistory] = useState<StoredOrderHistoryEntry[]>(() =>
    readOrderHistory(token)
  );
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [serviceExpanded, setServiceExpanded] = useState<boolean>(false);
  const [menuSheetOpen, setMenuSheetOpen] = useState<boolean>(false);
  const [scrollSpyCatId, setScrollSpyCatId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [reorderNotice, setReorderNotice] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  const [serviceBanner, setServiceBanner] = useState<string | null>(null);
  const [serviceBusy, setServiceBusy] = useState<boolean>(false);

  const copy = getPublicQrCopy(lang);

  // Offline listener
  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  // Load cart when token changes
  useEffect(() => {
    setCart(readCartFromSession(token));
  }, [token]);

  // Persist cart to sessionStorage
  useEffect(() => {
    if (token) {
      writeCartToSession(token, cart);
    }
  }, [token, cart]);

  const fetchMenu = useCallback(async () => {
    if (!token) {
      setInvalidQR(true);
      setLoading(false);
      return;
    }
    setLoading((prev) => (prev ? true : false));
    try {
      const res = await publicQrApi.getMenu(token, lang);
      setMenu(res.data);
      setInvalidQR(false);
      setLoadError(false);
    } catch (err: any) {
      if (err?.response?.status === 404) {
        setInvalidQR(true);
      } else {
        setLoadError(true);
      }
    } finally {
      setLoading(false);
    }
  }, [token, lang]);

  useEffect(() => {
    fetchMenu();
  }, [fetchMenu]);

  // Contrast-checked brand primary colors (never white on #FF6A00)
  const brandTheme = useMemo(() => {
    const raw = menu?.brand_primary_color || "#FF6A00";
    const check = evaluateBrandColor(raw);
    if (check.isValidHex && check.passesThreshold) {
      const bg = raw.startsWith("#") ? raw.toUpperCase() : `#${raw.toUpperCase()}`;
      return {
        bg,
        text: check.recommendedTextHex,
      };
    }
    return {
      bg: "#FF6A00",
      text: "#0B1F3B",
    };
  }, [menu?.brand_primary_color]);

  // Lookup map for computing estimate prices from live menu
  const itemLookup = useMemo(() => {
    const map = new Map<string, PublicMenuItem>();
    menu?.categories.forEach((cat) => {
      cat.items.forEach((it) => map.set(it.id, it));
    });
    return map;
  }, [menu]);

  const hasMixedFoodTypes = useMemo(() => {
    if (!menu) return false;
    const types = new Set<FoodType>();
    menu.categories.forEach((c) => c.items.forEach((it) => types.add(it.food_type)));
    return types.size > 1;
  }, [menu]);

  const previouslyOrderedIds = useMemo(() => {
    const ids = new Set<string>();
    orderHistory.forEach((entry) => {
      entry.items?.forEach((it) => {
        if (it.menu_item_id) ids.add(it.menu_item_id);
      });
    });
    return ids;
  }, [orderHistory]);

  const getSimpleLineIndex = useCallback(
    (itemId: string): number =>
      cart.items.findIndex(
        (it) =>
          it.menu_item_id === itemId &&
          it.variant_id === null &&
          it.option_ids.length === 0 &&
          !it.notes
      ),
    [cart.items]
  );

  const upsellItems = useMemo(() => {
    if (!menu || cart.items.length === 0) return [];
    const inCart = new Set(cart.items.map((c) => c.menu_item_id));
    const beverageKeywords =
      /\b(beverage|beverages|drink|drinks|juice|juices|lime|lemon|soda|mojito|shake|shakes|milkshake|lassi|buttermilk|coffee|tea|chai|falooda)\b/i;
    const dessertKeywords =
      /\b(ice\s*cream|icecream|kulfi|dessert|desserts|jamun|rasmalai|payasam|halwa|brownie|cake|pastry|pudding|sundae|scoop)\b/i;
    const sideKeywords =
      /\b(raita|papad|salad|starter|starters|fries|cutlet|samosa|soup|addon|add-on|side|sides)\b/i;
    const excludeMainKeywords =
      /\b(biryani|briyani|pulao|fried\s*rice|meals|thali|dosa|idli|pongal|uttapam|poori|parotta|paratha|chapati|roti|naan|kulcha|noodles|kothu|combo)\b/i;

    const cartHasBeverage = cart.items.some((c) => {
      const m = itemLookup.get(c.menu_item_id);
      return m ? beverageKeywords.test(m.name) : false;
    });
    const cartHasDessert = cart.items.some((c) => {
      const m = itemLookup.get(c.menu_item_id);
      return m ? dessertKeywords.test(m.name) : false;
    });

    const candidates: Array<{ item: PublicMenuItem; score: number }> = [];
    menu.categories.forEach((cat) => {
      const catIsExcluded = excludeMainKeywords.test(cat.name);
      const catIsBev = beverageKeywords.test(cat.name);
      const catIsDes = dessertKeywords.test(cat.name);
      const catIsSide = sideKeywords.test(cat.name);

      cat.items.forEach((it) => {
        if (!it.is_available || inCart.has(it.id)) return;
        const itemIsBev = beverageKeywords.test(it.name);
        const itemIsDes = dessertKeywords.test(it.name);
        const itemIsSide = sideKeywords.test(it.name);
        const isExplicitAddon = itemIsBev || itemIsDes || itemIsSide;

        // Skip heavy main/breakfast dishes unless the item itself is clearly a drink/dessert/side
        if (excludeMainKeywords.test(it.name) || (catIsExcluded && !isExplicitAddon)) {
          return;
        }

        let score = 0;
        if (catIsBev || itemIsBev) score += cartHasBeverage ? 2 : 5;
        if (catIsDes || itemIsDes) score += cartHasDessert ? 2 : 4;
        if (catIsSide || itemIsSide) score += 3;

        // Only include genuine drinks, desserts, or sides — never random mains
        if (score === 0) return;

        if (it.price_paise <= 15000) score += 1;
        if (it.image_thumb || it.image_card) score += 1;
        candidates.push({ item: it, score });
      });
    });

    candidates.sort((a, b) => b.score - a.score || a.item.price_paise - b.item.price_paise);
    return candidates.slice(0, 4).map((c) => c.item);
  }, [menu, cart.items, itemLookup]);

  const topRecommended = useMemo(() => {
    if (!menu) {
      return {
        slot: "DINNER" as "BREAKFAST" | "LUNCH" | "SNACKS" | "DINNER",
        icon: "MOON" as "SUNRISE" | "SUN" | "COFFEE" | "MOON" | "SPARKLES",
        title: "",
        titleTa: "",
        items: [] as PublicMenuItem[],
      };
    }

    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const mealOverride = (params?.get("meal") || "").toUpperCase();
    const d = new Date(nowTick);
    const mins = d.getHours() * 60 + d.getMinutes();

    let slot: "BREAKFAST" | "LUNCH" | "SNACKS" | "DINNER" = "DINNER";
    if (
      mealOverride === "BREAKFAST" ||
      mealOverride === "LUNCH" ||
      mealOverride === "SNACKS" ||
      mealOverride === "DINNER"
    ) {
      slot = mealOverride;
    } else if (mins >= 5 * 60 && mins < 11 * 60 + 30) {
      slot = "BREAKFAST";
    } else if (mins >= 11 * 60 + 30 && mins < 15 * 60 + 30) {
      slot = "LUNCH";
    } else if (mins >= 15 * 60 + 30 && mins < 18 * 60 + 30) {
      slot = "SNACKS";
    } else {
      slot = "DINNER";
    }

    const btype = (menu.business_type || "RESTAURANT").toUpperCase();
    let icon: "SUNRISE" | "SUN" | "COFFEE" | "MOON" | "SPARKLES" = "MOON";
    let title = "Top Dinner Picks";
    let titleTa = "இரவு சிறப்பு உணவுகள்";
    let slotKeywords =
      /\b(parotta|paratha|chapati|roti|naan|kulcha|dosa|fried\s*rice|noodles|kothu|biryani|briyani|dinner|tandoori|grill|gravy|curry)\b/i;

    if (btype.includes("TEA")) {
      slotKeywords = /\b(tea|chai|coffee|boost|horlicks|badam|samosa|bajji|vada|puff|biscuit|bun|cake|snack)\b/i;
      if (slot === "BREAKFAST") {
        icon = "SUNRISE";
        title = "Morning Chai & Snacks";
        titleTa = "காலை டீ & ஸ்நாக்ஸ்";
      } else if (slot === "LUNCH") {
        icon = "COFFEE";
        title = "Afternoon Drinks & Bites";
        titleTa = "மதிய பானங்கள் & ஸ்நாக்ஸ்";
      } else if (slot === "SNACKS") {
        icon = "COFFEE";
        title = "Evening Chai & Snacks";
        titleTa = "மாலை டீ & ஸ்நாக்ஸ்";
      } else {
        icon = "SPARKLES";
        title = "Popular Tea & Snacks";
        titleTa = "சிறப்பு டீ & ஸ்நாக்ஸ்";
      }
    } else if (btype.includes("CAFE")) {
      slotKeywords = /\b(coffee|espresso|latte|cappuccino|mocha|tea|sandwich|burger|pasta|fries|brownie|cake|shake|juice)\b/i;
      if (slot === "BREAKFAST") {
        icon = "SUNRISE";
        title = "Morning Coffee & Bites";
        titleTa = "காலை காபி & சிற்றுண்டி";
      } else if (slot === "LUNCH") {
        icon = "SUN";
        title = "Cafe Lunch & Drinks";
        titleTa = "மதிய உணவு & பானங்கள்";
      } else if (slot === "SNACKS") {
        icon = "COFFEE";
        title = "Evening Coffee & Snacks";
        titleTa = "மாலை காபி & ஸ்நாக்ஸ்";
      } else {
        icon = "SPARKLES";
        title = "Chef's Cafe Picks";
        titleTa = "சிறப்பு கஃபே உணவுகள்";
      }
    } else if (btype.includes("BAKERY") || btype.includes("SWEET")) {
      slotKeywords = /\b(cake|pastry|puff|bun|bread|cookie|biscuit|brownie|donut|sweet|ladoo|halwa|jamun|ice\s*cream)\b/i;
      if (slot === "BREAKFAST") {
        icon = "SUNRISE";
        title = "Morning Fresh Bakes";
        titleTa = "காலை பிரஷ் பேக்கரி";
      } else if (slot === "SNACKS") {
        icon = "COFFEE";
        title = "Evening Cakes & Snacks";
        titleTa = "மாலை கேக் & ஸ்நாக்ஸ்";
      } else {
        icon = "SPARKLES";
        title = "Fresh Bakery Picks";
        titleTa = "சிறப்பு பேக்கரி உணவுகள்";
      }
    } else {
      if (slot === "BREAKFAST") {
        icon = "SUNRISE";
        title = "Top Breakfast Picks";
        titleTa = "காலை சிறப்பு உணவுகள்";
        slotKeywords =
          /\b(idli|dosa|pongal|poori|vada|uttapam|upma|appam|idiappam|coffee|tea|chai|breakfast|tiffin)\b/i;
      } else if (slot === "LUNCH") {
        icon = "SUN";
        title = "Top Lunch Picks";
        titleTa = "மதிய சிறப்பு உணவுகள்";
        slotKeywords =
          /\b(biryani|briyani|meals|thali|fried\s*rice|pulao|parotta|lunch|combo|curry|sambar|rasam|curd\s*rice)\b/i;
      } else if (slot === "SNACKS") {
        icon = "COFFEE";
        title = "Evening Snacks & Tea";
        titleTa = "மாலை ஸ்நாக்ஸ் & டீ";
        slotKeywords =
          /\b(tea|chai|coffee|samosa|bajji|pakoda|vada|puff|sandwich|fries|juice|shake|milkshake|snack|snacks|biscuit|cake)\b/i;
      }
    }

    const scored: Array<{ item: PublicMenuItem; catId: string; score: number }> = [];
    const fallback: Array<{ item: PublicMenuItem; catId: string; score: number }> = [];
    menu.categories.forEach((cat) => {
      const catMatchesSlot =
        (!mealOverride && cat.is_featured_meal_time) ||
        String(cat.meal_time || "").toUpperCase() === slot ||
        slotKeywords.test(cat.name);

      cat.items.forEach((it) => {
        if (!it.is_available) return;

        let score = 0;
        if (catMatchesSlot) score += 10;
        if (slotKeywords.test(it.name)) score += 6;
        if (it.is_bestseller) score += 4;
        if (it.image_thumb || it.image_card) score += 1;

        if (score >= 4) {
          scored.push({ item: it, catId: cat.id, score });
        } else {
          fallback.push({ item: it, catId: cat.id, score });
        }
      });
    });

    const pool = scored.length >= 2 ? scored : [...scored, ...fallback];
    pool.sort(
      (a, b) =>
        b.score - a.score ||
        Number(Boolean(b.item.is_bestseller)) - Number(Boolean(a.item.is_bestseller))
    );

    // Pick with variety across categories (max 2 per category first, then fill up to 6)
    const picked: PublicMenuItem[] = [];
    const pickedIds = new Set<string>();
    const catCounts = new Map<string, number>();

    for (const entry of pool) {
      if (picked.length >= 6) break;
      const count = catCounts.get(entry.catId) || 0;
      if (count < 2) {
        picked.push(entry.item);
        pickedIds.add(entry.item.id);
        catCounts.set(entry.catId, count + 1);
      }
    }
    if (picked.length < 6) {
      for (const entry of pool) {
        if (picked.length >= 6) break;
        if (!pickedIds.has(entry.item.id)) {
          picked.push(entry.item);
          pickedIds.add(entry.item.id);
        }
      }
    }

    return {
      slot,
      icon,
      title,
      titleTa,
      items: picked,
    };
  }, [menu, nowTick]);

  const computeCartLinePaise = useCallback(
    (line: StoredCartItem): number => {
      const item = itemLookup.get(line.menu_item_id);
      if (!item) return 0;
      let unitPaise = item.price_paise;
      if (line.variant_id && item.variants.length > 0) {
        const variant = item.variants.find((v) => v.id === line.variant_id);
        if (variant) unitPaise = variant.price_paise;
      }
      if (line.option_ids.length > 0 && item.option_groups.length > 0) {
        const optSet = new Set(line.option_ids);
        item.option_groups.forEach((grp) => {
          grp.options.forEach((opt) => {
            if (optSet.has(opt.id)) {
              unitPaise += opt.price_delta_paise;
            }
          });
        });
      }
      return unitPaise * line.quantity;
    },
    [itemLookup]
  );

  const cartEstimatePaise = useMemo(
    () => cart.items.reduce((sum, it) => sum + computeCartLinePaise(it), 0),
    [cart.items, computeCartLinePaise]
  );

  const totalCartCount = useMemo(
    () => cart.items.reduce((sum, it) => sum + it.quantity, 0),
    [cart.items]
  );

  const visibleCategories = useMemo(() => {
    if (!menu) return [];
    const q = searchQuery.trim().toLowerCase();
    return menu.categories
      .map((cat) => {
        const items = cat.items.filter((it) => {
          if (!it.is_available) return false;
          if (dietFilter !== "ALL" && it.food_type !== dietFilter) return false;
          if (!q) return true;
          return (
            it.name.toLowerCase().includes(q) ||
            (it.name_ta && it.name_ta.toLowerCase().includes(q)) ||
            (it.description && it.description.toLowerCase().includes(q)) ||
            (it.description_ta && it.description_ta.toLowerCase().includes(q))
          );
        });
        return { ...cat, items };
      })
      .filter((cat) => cat.items.length > 0);
  }, [menu, searchQuery, dietFilter]);

  const displayedCategories = useMemo(() => {
    if (activeCategoryId === "ALL") return visibleCategories;
    return visibleCategories.filter((c) => c.id === activeCategoryId);
  }, [visibleCategories, activeCategoryId]);

  // #9b: Auto-highlight category chip as customer scrolls down the full menu
  useEffect(() => {
    if (activeCategoryId !== "ALL" || visibleCategories.length === 0) {
      setScrollSpyCatId(null);
      return;
    }
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const id = visible[0].target.getAttribute("data-cat-id");
          if (id) setScrollSpyCatId(id);
        }
      },
      { rootMargin: "-140px 0px -60% 0px", threshold: 0.05 }
    );
    visibleCategories.forEach((cat) => {
      const el = document.getElementById(`cat-section-${cat.id}`);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [activeCategoryId, visibleCategories]);

  const resetIdempotencyKey = () => {
    idempotencyKeyRef.current = generateIdempotencyKey();
  };

  const openItemSheet = (item: PublicMenuItem) => {
    if (!item.is_available || menu?.ordering_mode === "BROWSE_ONLY") return;
    const defaultVariant = item.variants.find((v) => v.is_default) || item.variants[0] || null;
    const defaultOptionIds: string[] = [];
    item.option_groups.forEach((grp) => {
      grp.options.forEach((opt) => {
        if (opt.is_default) defaultOptionIds.push(opt.id);
      });
    });
    setSheetItem(item);
    setSheetVariantId(defaultVariant ? defaultVariant.id : null);
    setSheetOptionIds(defaultOptionIds);
    setSheetQty(1);
    setSheetNote("");
    setSheetError(null);
  };

  const handleQuickAdd = (item: PublicMenuItem) => {
    if (!item.is_available || menu?.ordering_mode === "BROWSE_ONLY") return;
    if (item.variants.length > 0 || item.option_groups.length > 0) {
      openItemSheet(item);
      return;
    }
    resetIdempotencyKey();
    setCart((prev) => {
      const idx = prev.items.findIndex(
        (it) =>
          it.menu_item_id === item.id &&
          it.variant_id === null &&
          it.option_ids.length === 0 &&
          !it.notes
      );
      if (idx >= 0) {
        const next = [...prev.items];
        next[idx] = { ...next[idx], quantity: Math.min(10, next[idx].quantity + 1) };
        return { ...prev, items: next };
      }
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            menu_item_id: item.id,
            variant_id: null,
            option_ids: [],
            quantity: 1,
            notes: "",
          },
        ],
      };
    });
  };

  const handleToggleOption = (groupId: string, optionId: string, maxSelect: number) => {
    if (!sheetItem) return;
    const group = sheetItem.option_groups.find((g) => g.id === groupId);
    if (!group) return;
    const groupOptionIds = new Set(group.options.map((o) => o.id));

    setSheetOptionIds((prev) => {
      const others = prev.filter((id) => !groupOptionIds.has(id));
      const inGroup = prev.filter((id) => groupOptionIds.has(id));
      if (inGroup.includes(optionId)) {
        return [...others, ...inGroup.filter((id) => id !== optionId)];
      }
      if (maxSelect === 1) {
        return [...others, optionId];
      }
      if (inGroup.length >= maxSelect) {
        return [...others, ...inGroup.slice(1), optionId];
      }
      return [...others, ...inGroup, optionId];
    });
    setSheetError(null);
  };

  const sheetEstimatePaise = useMemo(() => {
    if (!sheetItem) return 0;
    return computeCartLinePaise({
      menu_item_id: sheetItem.id,
      variant_id: sheetVariantId,
      option_ids: sheetOptionIds,
      quantity: sheetQty,
      notes: sheetNote,
    });
  }, [sheetItem, sheetVariantId, sheetOptionIds, sheetQty, sheetNote, computeCartLinePaise]);

  const handleConfirmSheet = () => {
    if (!sheetItem) return;
    for (const grp of sheetItem.option_groups) {
      const groupOptSet = new Set(grp.options.map((o) => o.id));
      const count = sheetOptionIds.filter((id) => groupOptSet.has(id)).length;
      if (count < grp.min_select) {
        setSheetError(
          copy.minSelectionError(pickLocalized(grp.name, grp.name_ta, lang), grp.min_select)
        );
        return;
      }
    }

    const sortedOpts = [...sheetOptionIds].sort();
    resetIdempotencyKey();
    setCart((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          menu_item_id: sheetItem.id,
          variant_id: sheetVariantId,
          option_ids: sortedOpts,
          quantity: sheetQty,
          notes: sheetNote.trim().slice(0, 200),
        },
      ],
    }));
    setSheetItem(null);
  };

  const updateCartItemQty = (index: number, delta: number) => {
    resetIdempotencyKey();
    setCart((prev) => {
      const next = [...prev.items];
      const item = next[index];
      if (!item) return prev;
      const newQty = item.quantity + delta;
      if (newQty <= 0) {
        next.splice(index, 1);
      } else {
        next[index] = { ...item, quantity: Math.min(10, newQty) };
      }
      return { ...prev, items: next };
    });
  };

  const handlePlaceOrder = async () => {
    if (!menu || cart.items.length === 0 || submitting) return;
    const cleanName = guestLabel.trim();
    const cleanPhoneDigits = guestPhone.replace(/\D+/g, "");
    if (!cleanName || cleanPhoneDigits.length < 10) {
      setOrderError(
        lang === "ta"
          ? "தயவுசெய்து உங்கள் பெயர் மற்றும் 10 இலக்க மொபைல் எண்ணை உள்ளிடவும்."
          : "Please enter your name and 10-digit mobile number for your bill & order updates."
      );
      return;
    }
    try {
      localStorage.setItem("smf_qr_guest_name", cleanName);
      localStorage.setItem("smf_qr_guest_phone", guestPhone.trim());
    } catch {
      // ignore storage errors
    }
    setSubmitting(true);
    setOrderError(null);
    setStaffRequiredBanner(false);

    try {
      let activeToken = sessionToken;
      if (menu.target_type === "TABLE" && !activeToken) {
        if (menu.session_policy === "STAFF_ONLY" && !menu.active_session_open) {
          setStaffRequiredBanner(true);
          setSubmitting(false);
          return;
        }
        if (menu.session_policy === "CUSTOMER_CAN_OPEN") {
          const sessRes = await publicQrApi.openSession(token, 1);
          activeToken = sessRes.data.session_token;
          setSessionToken(activeToken);
        }
      }

      const res = await publicQrApi.createOrder(
        token,
        {
          items: cart.items,
          notes: cart.notes.trim().slice(0, 300),
          ...(guestLabel.trim() ? { guest_label: guestLabel.trim().slice(0, 20) } : {}),
          ...(guestPhone.trim() ? { guest_phone: guestPhone.trim().slice(0, 20) } : {}),
          ...(activeToken ? { session_token: activeToken } : {}),
          ...(menu.allows_takeaway && menu.target_type !== "ROOM"
            ? { dining_preference: diningPreference }
            : {}),
        },
        idempotencyKeyRef.current
      );

      if (historyOptIn) {
        const entry: StoredOrderHistoryEntry = {
          order_number: res.data.order_number,
          tracking_token: res.data.tracking_token,
          created_at: new Date().toISOString(),
          items: cart.items.map((ci) => ({
            menu_item_id: ci.menu_item_id,
            variant_id: ci.variant_id,
            quantity: ci.quantity,
            name: itemLookup.get(ci.menu_item_id)?.name || ci.menu_item_id,
          })),
        };
        const updated = [entry, ...orderHistory].slice(0, 10);
        setOrderHistory(updated);
        writeOrderHistory(token, updated);
      }

      // Clear cart from sessionStorage and save active order link for quick return to bill
      setCart({ items: [], notes: "" });
      try {
        sessionStorage.removeItem(getCartStorageKey(token));
        sessionStorage.setItem(
          `smf_active_order_${token}`,
          JSON.stringify({
            tracking_token: res.data.tracking_token,
            order_number: res.data.order_number,
          })
        );
        if (historyOptIn) {
          localStorage.setItem(
            `smf_active_order_${token}`,
            JSON.stringify({
              tracking_token: res.data.tracking_token,
              order_number: res.data.order_number,
            })
          );
        }
      } catch {
        // Ignore
      }
      setCartOpen(false);
      navigate(`/q/${encodeURIComponent(token)}/o/${encodeURIComponent(res.data.tracking_token)}`);
    } catch (err: any) {
      const code = err?.response?.data?.error?.code || err?.response?.data?.code;
      const msg = err?.response?.data?.error?.message || err?.response?.data?.detail;
      if (code === "STAFF_ACTION_REQUIRED") {
        setStaffRequiredBanner(true);
        setOrderError(copy.staffRequiredBody);
      } else if (code === "ITEM_UNAVAILABLE") {
        setOrderError(copy.soldOutError);
        fetchMenu();
      } else if (code === "TOO_MANY_OPEN_ORDERS" || err?.response?.status === 429) {
        setOrderError(copy.tooManyBody);
      } else {
        setOrderError(msg || copy.genericOrderError);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const formatTargetBadge = (data: PublicQRMenuResponse) => {
    const raw = (data.target_label || "").trim();
    if (data.target_type === "ROOM") {
      const cleaned = raw.replace(/^room\s*(?:no\.?|number|#|:)?\s*/i, "").trim();
      return copy.roomLabel(cleaned || raw);
    }
    if (data.target_type === "COUNTER") {
      const cleaned = raw.replace(/^counter\s*(?:no\.?|number|#|:)?\s*/i, "").trim();
      return copy.counterLabel(cleaned || raw);
    }
    const cleaned = raw.replace(/^table\s*(?:no\.?|number|#|:)?\s*/i, "").trim();
    return copy.tableLabel(cleaned || raw);
  };

  const formatGroupRule = (minSelect: number, maxSelect: number) => {
    if (minSelect > 0 && minSelect === maxSelect) return copy.chooseExactly(minSelect);
    if (minSelect > 0 && maxSelect > minSelect) return copy.chooseBetween(minSelect, maxSelect);
    if (minSelect === 0 && maxSelect > 0) return copy.chooseUpTo(maxSelect);
    return copy.optional;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-8 h-8 border-2 border-[#FF6A00] border-t-transparent rounded-full animate-spin motion-reduce:animate-none" />
        </main>
      </div>
    );
  }

  if (invalidQR) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        <main className="flex-1 max-w-md w-full mx-auto px-4 py-12 flex flex-col items-center justify-center text-center space-y-4">
          <AlertCircle className="h-12 w-12 text-muted-foreground" />
          <h1 className="text-xl font-extrabold">{copy.invalidTitle}</h1>
          <p className="text-sm text-muted-foreground">{copy.invalidBody}</p>
          <button
            type="button"
            onClick={() => setLang((p) => (p === "en" ? "ta" : "en"))}
            className="min-h-[56px] px-6 rounded-xl border border-border bg-card font-bold text-sm"
          >
            {copy.langToggleLabel}
          </button>
        </main>
        <footer className="py-4 text-center text-xs text-muted-foreground border-t border-border">
          {copy.poweredBy}
        </footer>
      </div>
    );
  }

  if (loadError || !menu) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        <main className="flex-1 max-w-md w-full mx-auto px-4 py-12 flex flex-col items-center justify-center text-center space-y-4">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <h1 className="text-xl font-extrabold">{copy.invalidTitle}</h1>
          <button
            type="button"
            onClick={fetchMenu}
            className="min-h-[56px] px-6 rounded-xl font-bold text-base"
            style={{ backgroundColor: brandTheme.bg, color: brandTheme.text }}
          >
            {copy.retry}
          </button>
        </main>
        <footer className="py-4 text-center text-xs text-muted-foreground border-t border-border">
          {copy.poweredBy}
        </footer>
      </div>
    );
  }

  if (menu.ordering_mode === "DISABLED") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        <header
          className="bg-[#0B1F3B] text-white flex items-center justify-between"
          style={{
            paddingTop: "max(0.75rem, env(safe-area-inset-top))",
            paddingBottom: "0.75rem",
            paddingLeft: "max(1rem, env(safe-area-inset-left))",
            paddingRight: "max(1rem, env(safe-area-inset-right))",
          }}
        >
          <span className="font-bold text-base truncate min-w-0 pr-2">{menu.display_name}</span>
          <button
            type="button"
            onClick={() => setLang((p) => (p === "en" ? "ta" : "en"))}
            className="min-h-[56px] sm:min-h-[44px] px-4 rounded-lg bg-white/15 text-white text-xs font-bold"
          >
            {copy.langToggleLabel}
          </button>
        </header>
        <main className="flex-1 max-w-md w-full mx-auto px-4 py-12 flex flex-col items-center justify-center text-center space-y-4">
          <Lock className="h-12 w-12 text-muted-foreground" />
          <h1 className="text-xl font-extrabold">{copy.disabledTitle}</h1>
          <p className="text-sm text-muted-foreground">{copy.disabledBody}</p>
        </main>
        <footer className="py-4 text-center text-xs text-muted-foreground border-t border-border">
          {copy.poweredBy}
        </footer>
      </div>
    );
  }

  const isBrowseOnly = menu.ordering_mode === "BROWSE_ONLY";
  const isStaffBlocked =
    menu.target_type === "TABLE" &&
    menu.session_policy === "STAFF_ONLY" &&
    !menu.active_session_open;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col pb-28">
      {/* Restaurant Header */}
      <header
        className="bg-[#0B1F3B] text-white shadow-sm"
        style={{
          paddingTop: "max(0.875rem, env(safe-area-inset-top))",
          paddingBottom: "0.875rem",
          paddingLeft: "max(1rem, env(safe-area-inset-left))",
          paddingRight: "max(1rem, env(safe-area-inset-right))",
        }}
      >
        <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {menu.logo_url ? (
              <div className="h-11 min-w-[44px] max-w-[112px] rounded-xl bg-white px-1.5 py-1 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                <img
                  src={menu.logo_url}
                  alt={menu.display_name}
                  className="max-h-full max-w-full w-auto h-auto object-contain"
                />
              </div>
            ) : (
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center font-extrabold text-sm shrink-0"
                style={{ backgroundColor: brandTheme.bg, color: brandTheme.text }}
              >
                {getInitials(menu.display_name)}
              </div>
            )}
            <div className="min-w-0 flex-1 overflow-hidden">
              <h1 className="font-extrabold text-base leading-tight truncate">
                {menu.display_name}
              </h1>
              <div className="flex flex-wrap items-center gap-1.5 mt-1 min-w-0">
                <span
                  data-testid="qr-target-badge"
                  className="inline-block max-w-full truncate px-2 py-0.5 rounded text-xs font-bold"
                  style={{ backgroundColor: brandTheme.bg, color: brandTheme.text }}
                >
                  {formatTargetBadge(menu)}
                </span>
                {menu.branch_name && (
                  <span className="text-xs text-white/80 truncate">{menu.branch_name}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center rounded-lg bg-white/15 p-0.5 border border-white/20 shrink-0">
            <button
              type="button"
              onClick={() => setLang("en")}
              className={`min-h-[34px] px-2.5 rounded-md text-xs font-bold transition-colors ${
                lang === "en" ? "bg-white text-[#0B1F3B] shadow-xs" : "text-white/90 hover:text-white"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang("ta")}
              className={`min-h-[34px] px-2.5 rounded-md text-xs font-bold transition-colors ${
                lang === "ta" ? "bg-white text-[#0B1F3B] shadow-xs" : "text-white/90 hover:text-white"
              }`}
            >
              தமிழ்
            </button>
          </div>
        </div>
      </header>

      {/* Banners */}
      <div className="max-w-lg w-full mx-auto px-4 pt-3 space-y-2">
        {isOffline && (
          <div
            role="status"
            className="rounded-xl border border-amber-400 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-2"
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>{copy.offlineBanner}</span>
          </div>
        )}

        {menu.qr_ordering_paused && (
          <div
            role="status"
            data-testid="qr-ordering-paused-banner"
            className="rounded-xl border border-amber-400 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-3 text-sm font-semibold text-amber-950 dark:text-amber-100 text-center space-y-1"
          >
            <div>
              {lang === "ta"
                ? "QR ஆர்டர் தற்காலிகமாக நிறுத்தப்பட்டுள்ளது. மெனுவை பார்க்கலாம் — ஆர்டர் செய்ய எங்கள் பணியாளரை அழைக்கவும்."
                : "QR ordering is currently paused. You can browse the menu — please ask our staff to place your order."}
            </div>
          </div>
        )}

        {isBrowseOnly && !menu.qr_ordering_paused && (
          <div
            role="status"
            className="rounded-xl border border-border bg-muted/60 px-3.5 py-3 text-sm font-semibold text-foreground text-center"
          >
            {copy.browseOnlyNotice}
          </div>
        )}

        {(isStaffBlocked || staffRequiredBanner) && !isBrowseOnly && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-3 text-xs space-y-1"
          >
            <div className="font-bold text-foreground">{copy.staffRequiredTitle}</div>
            <div className="text-muted-foreground">{copy.staffRequiredBody}</div>
          </div>
        )}

        {/* Quick Return to Active Order & Bill */}
        {(() => {
          let activeOrder: { tracking_token: string; order_number: string } | null = null;
          try {
            const raw = sessionStorage.getItem(`smf_active_order_${token}`);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed?.tracking_token) activeOrder = parsed;
            }
          } catch {
            // ignore
          }
          if (!activeOrder) {
            try {
              const rawLocal = localStorage.getItem(`smf_active_order_${token}`);
              if (rawLocal) {
                const parsed = JSON.parse(rawLocal);
                if (parsed?.tracking_token) activeOrder = parsed;
              }
            } catch {
              // ignore
            }
          }
          if (!activeOrder && orderHistory.length > 0) {
            activeOrder = {
              tracking_token: orderHistory[0].tracking_token,
              order_number: orderHistory[0].order_number,
            };
          }
          if (!activeOrder) return null;
          return (
            <div className="rounded-xl border border-[#FF6A00]/35 bg-[#FFF7EF] dark:bg-card px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground truncate">
                  {lang === "ta"
                    ? `உங்கள் ஆர்டர் #${activeOrder.order_number}`
                    : `Your Order #${activeOrder.order_number}`}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {lang === "ta"
                    ? "ஆர்டர் நிலை & பில்லை இங்கே பார்க்கலாம்"
                    : "Track live status & view your bill anytime"}
                </p>
              </div>
              <Link
                to={`/q/${encodeURIComponent(token)}/o/${encodeURIComponent(activeOrder.tracking_token)}`}
                className="shrink-0 rounded-lg bg-[#FF6A00] hover:bg-[#E55E00] text-[#0B1F3B] text-xs font-bold px-3 py-2 transition"
              >
                {lang === "ta" ? "ஆர்டர் / பில்" : "View Order & Bill"}
              </Link>
            </div>
          );
        })()}

        {/* Quick Service Requests (collapsed by default to keep menu front and center) */}
        {!menu.qr_ordering_paused && menu.allows_service_requests !== false && (
          <div className="rounded-xl border border-border bg-card px-3 py-2 space-y-2">
            <button
              type="button"
              onClick={() => setServiceExpanded((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-xs font-bold text-foreground min-h-[32px]"
            >
              <span className="flex items-center gap-1.5">
                <Bell className="h-3.5 w-3.5 text-[#FF6A00]" />
                <span>
                  {lang === "ta"
                    ? "பணியாளரை அழை / தண்ணீர் / பில்"
                    : "Need anything? Call waiter · Water · Bill"}
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 text-muted-foreground transition-transform ${
                  serviceExpanded ? "rotate-180" : ""
                }`}
              />
            </button>
            {serviceExpanded && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {(
                [
                  ["CALL_WAITER", lang === "ta" ? "பணியாளரை அழை" : "Call waiter"],
                  ["WATER", lang === "ta" ? "தண்ணீர்" : "Water"],
                  ["BILL", lang === "ta" ? "பில்" : "Request bill"],
                  ["CUTLERY", lang === "ta" ? "கரண்டி / முட்கரண்டி" : "Cutlery"],
                ] as const
              ).map(([reqType, label]) => (
                <button
                  key={reqType}
                  type="button"
                  disabled={serviceBusy || isOffline}
                  onClick={async () => {
                    setServiceBusy(true);
                    setServiceBanner(null);
                    try {
                      if (
                        menu.target_type === "TABLE" &&
                        !menu.active_session_open &&
                        !sessionToken &&
                        menu.session_policy === "CUSTOMER_CAN_OPEN"
                      ) {
                        const sessRes = await publicQrApi.openSession(token, 1);
                        setSessionToken(sessRes.data.session_token);
                      }
                      await publicQrApi.submitServiceRequest(token, reqType);
                      setServiceBanner(
                        lang === "ta"
                          ? `கோரிக்கை அனுப்பப்பட்டது: ${label}`
                          : `Request sent: ${label}`
                      );
                    } catch (err: any) {
                      const errMsg = err?.response?.data?.error?.message;
                      setServiceBanner(
                        err?.response?.status === 429
                          ? lang === "ta"
                            ? "சிறிது நேரம் கழித்து முயற்சிக்கவும்."
                            : "Please wait a few minutes before sending another request."
                          : errMsg ||
                              (lang === "ta"
                                ? "கோரிக்கை அனுப்ப முடியவில்லை."
                                : "Could not send request right now.")
                      );
                    } finally {
                      setServiceBusy(false);
                    }
                  }}
                  className="min-h-[44px] px-2.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
                >
                  {label}
                </button>
              ))}
              </div>
            )}
            {serviceBanner && (
              <div
                role="status"
                className="text-xs font-semibold text-[#0B1F3B] dark:text-amber-300"
              >
                {serviceBanner}
              </div>
            )}
          </div>
        )}

        {/* Phone-only Order History opt-in (My Orders list moved to bottom bar) */}
        {!historyOptIn && (
          <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {lang === "ta"
                ? "இந்த தொலைபேசியில் என் ஆர்டர்களை நினைவில் வைக்கவும்"
                : "Remember my orders on this phone (saved on this device only)"}
            </span>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem(HISTORY_OPTIN_KEY, "true");
                } catch {
                  // Ignore
                }
                setHistoryOptIn(true);
              }}
              className="min-h-[40px] px-3 rounded-lg bg-[#FF6A00] text-[#0B1F3B] text-xs font-bold shrink-0"
            >
              {lang === "ta" ? "நினைவில் வை" : "Enable"}
            </button>
          </div>
        )}
      </div>

      {/* Sticky Search & Category Tabs */}
      <div className="sticky top-0 z-20 bg-background/95 backdrop-blur border-b border-border mt-2">
        <div className="max-w-lg mx-auto px-4 py-2.5 space-y-2.5">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              id="guest-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={copy.searchPlaceholder}
              aria-label={copy.searchPlaceholder}
              className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-input bg-card text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {(
              [
                ["ALL", lang === "ta" ? "அனைத்தும்" : "All Diets"],
                ["VEG", copy.veg],
                ["NON_VEG", copy.nonVeg],
                ["EGG", copy.egg],
              ] as const
            ).map(([val, label]) => {
              const selected = dietFilter === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDietFilter(val)}
                  className={[
                    "min-h-[44px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap border",
                    selected
                      ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                      : "bg-card text-foreground/80 border-border hover:text-foreground",
                    selected ? "dark:bg-[#FF6A00] dark:text-[#0B1F3B] dark:border-[#FF6A00]" : "",
                  ].join(" ")}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {menu.happy_hour?.active && menu.happy_hour.discount_percent > 0 && (
            <div className="rounded-xl border border-[#FF6A00]/40 bg-[#FF6A00]/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-extrabold text-[#0B1F3B] dark:text-foreground">
                {menu.happy_hour.label || "Happy Hour Offer"}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#FF6A00] text-[#0B1F3B] font-black">
                {menu.happy_hour.discount_percent}% OFF
              </span>
            </div>
          )}

          {visibleCategories.length > 0 && (
            <div className="relative">
              <div className="flex items-center gap-2 overflow-x-auto pb-1 pr-6 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setActiveCategoryId("ALL")}
                  className={`h-9 px-4 rounded-full text-xs font-bold whitespace-nowrap border ${
                    activeCategoryId === "ALL"
                      ? "border-transparent shadow-sm"
                      : "bg-card text-foreground/80 border-border hover:text-foreground"
                  }`}
                  style={
                    activeCategoryId === "ALL"
                      ? { backgroundColor: brandTheme.bg, color: brandTheme.text }
                      : undefined
                  }
                >
                  {copy.allCategories}
                </button>
                {visibleCategories.map((cat) => {
                  const selected =
                    activeCategoryId === cat.id ||
                    (activeCategoryId === "ALL" && scrollSpyCatId === cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategoryId(cat.id)}
                      className={`h-9 px-4 rounded-full text-xs font-bold whitespace-nowrap border ${
                        selected
                          ? "border-transparent shadow-sm"
                          : "bg-card text-foreground/80 border-border hover:text-foreground"
                      }`}
                      style={
                        selected
                          ? { backgroundColor: brandTheme.bg, color: brandTheme.text }
                          : undefined
                      }
                    >
                      {pickLocalized(cat.name, cat.name_ta, lang)}
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-background to-transparent"
              />
            </div>
          )}
        </div>
      </div>

      {/* Menu Sections */}
      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-4 space-y-6">
        {!searchQuery.trim() &&
          activeCategoryId === "ALL" &&
          dietFilter === "ALL" &&
          topRecommended.items.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-foreground flex items-center gap-1.5">
                  {topRecommended.icon === "SUNRISE" ? (
                    <Sunrise className="h-4 w-4 text-[#FF6A00]" />
                  ) : topRecommended.icon === "SUN" ? (
                    <Sun className="h-4 w-4 text-[#FF6A00]" />
                  ) : topRecommended.icon === "COFFEE" ? (
                    <Coffee className="h-4 w-4 text-[#FF6A00]" />
                  ) : topRecommended.icon === "SPARKLES" ? (
                    <Sparkles className="h-4 w-4 text-[#FF6A00]" />
                  ) : (
                    <Moon className="h-4 w-4 text-[#FF6A00]" />
                  )}
                  <span>{lang === "ta" ? topRecommended.titleTa : topRecommended.title}</span>
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 text-[10px] font-extrabold uppercase tracking-wide">
                  Now Serving
                </span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {topRecommended.items.map((item) => {
                  const thumb = item.image_thumb || item.image_card;
                  const lineIdx = getSimpleLineIndex(item.id);
                  const qtyInCart = lineIdx >= 0 ? cart.items[lineIdx]?.quantity || 0 : 0;
                  return (
                    <div
                      key={item.id}
                      onClick={() => openItemSheet(item)}
                      className="shrink-0 w-40 rounded-xl border border-border bg-card overflow-hidden shadow-sm flex flex-col cursor-pointer hover:border-[#FF6A00]/50 transition-colors"
                    >
                      {thumb ? (
                        <div className="relative h-20 w-full bg-muted">
                          <img
                            src={thumb}
                            alt={pickLocalized(item.name, item.name_ta, lang)}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                          {item.is_bestseller && (
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-extrabold uppercase">
                              Top
                            </span>
                          )}
                        </div>
                      ) : null}
                      <div className="p-2 flex-1 flex flex-col justify-between gap-1.5">
                        <div className="text-xs font-bold text-foreground line-clamp-1">
                          {pickLocalized(item.name, item.name_ta, lang)}
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-extrabold text-[#FF6A00]">
                            {formatRupees(item.price_paise)}
                          </span>
                          {menu?.ordering_mode !== "BROWSE_ONLY" &&
                            (qtyInCart > 0 ? (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center rounded-lg bg-[#0B1F3B] text-white text-xs font-bold min-h-[34px]"
                              >
                                <button
                                  type="button"
                                  aria-label="Decrease quantity"
                                  onClick={() => updateCartItemQty(lineIdx, -1)}
                                  className="px-2 py-1 hover:opacity-80"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="px-1 text-[11px]">{qtyInCart}</span>
                                <button
                                  type="button"
                                  aria-label="Increase quantity"
                                  onClick={() => updateCartItemQty(lineIdx, 1)}
                                  className="px-2 py-1 hover:opacity-80"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleQuickAdd(item);
                                }}
                                className="min-h-[34px] px-3 rounded-lg bg-[#0B1F3B] text-white text-[11px] font-bold hover:opacity-90 transition-opacity"
                              >
                                + {lang === "ta" ? "சேர்" : "Add"}
                              </button>
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

        {displayedCategories.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            {searchQuery.trim() ? copy.noResults : copy.emptyMenu}
          </div>
        ) : (
          displayedCategories.map((cat) => (
            <section
              key={cat.id}
              id={`cat-section-${cat.id}`}
              data-cat-id={cat.id}
              className="space-y-3 scroll-mt-36"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                  <span>{pickLocalized(cat.name, cat.name_ta, lang)}</span>
                  {cat.is_featured_meal_time && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 text-[10px] font-extrabold uppercase tracking-wide">
                      Now Serving
                    </span>
                  )}
                </h2>
                {cat.offer_active && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 text-[11px] font-extrabold">
                    <BadgePercent className="h-3.5 w-3.5" />
                    <span>{cat.offer_label || `${cat.offer_discount_percent}% OFF`}</span>
                    {(cat.offer_valid_from || cat.offer_valid_until) && (
                      <span className="font-semibold opacity-85">
                        · {formatOfferDateRange(cat.offer_valid_from, cat.offer_valid_until)}
                      </span>
                    )}
                  </span>
                )}
              </div>
              <div className="space-y-3">
                {cat.items.map((item) => {
                  const title = pickLocalized(item.name, item.name_ta, lang);
                  const desc = pickLocalized(item.description, item.description_ta, lang);
                  const imgUrl = item.image_thumb || item.image_card;
                  const canOrder = item.is_available && !isBrowseOnly && !isStaffBlocked;

                  return (
                    <article
                      key={item.id}
                      onClick={() => canOrder && openItemSheet(item)}
                      className={`rounded-2xl border border-border bg-card p-3.5 flex items-center justify-between gap-3.5 shadow-sm hover:border-[#FF6A00]/40 ${
                        !item.is_available ? "opacity-60 grayscale" : "cursor-pointer"
                      }`}
                    >
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <FoodTypeBadge
                            foodType={item.food_type}
                            lang={lang}
                            showLabel={hasMixedFoodTypes}
                          />
                          {previouslyOrderedIds.has(item.id) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 text-[11px] font-bold">
                              {lang === "ta" ? "முன்பு ஆர்டர் செய்தது" : "Ordered before"}
                            </span>
                          )}
                          {item.is_combo && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FF6A00]/15 text-[#FF6A00] text-xs font-extrabold">
                              COMBO
                            </span>
                          )}
                          {item.is_combo &&
                            ((item.combo_valid_days && item.combo_valid_days.length > 0) ||
                              item.combo_valid_until) && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[11px] font-bold">
                                {item.combo_valid_days && item.combo_valid_days.length > 0
                                  ? item.combo_valid_days.length === 2 &&
                                    item.combo_valid_days.includes("SAT") &&
                                    item.combo_valid_days.includes("SUN")
                                    ? "Weekend Special"
                                    : item.combo_valid_days.join(", ")
                                  : `Valid till ${item.combo_valid_until}`}
                              </span>
                            )}
                          {item.is_festival_offer && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 text-xs font-extrabold">
                              <BadgePercent className="h-3 w-3" />
                              {item.festival_offer_label || "Offer"}
                              {(item.festival_offer_discount_percent || 0) > 0
                                ? ` · ${item.festival_offer_discount_percent}% OFF`
                                : ""}
                            </span>
                          )}
                          {item.is_festival_offer &&
                            !cat.offer_active &&
                            (item.festival_offer_valid_from || item.festival_offer_valid_until) && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 text-[11px] font-bold">
                                {formatOfferDateRange(
                                  item.festival_offer_valid_from,
                                  item.festival_offer_valid_until
                                )}
                              </span>
                            )}
                          {item.is_bestseller && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 text-xs font-bold">
                              <Sparkles className="h-3 w-3" />
                              {copy.bestseller}
                            </span>
                          )}
                        </div>
                        <h3 className="font-bold text-[15px] text-foreground leading-snug">
                          {title}
                        </h3>
                        {desc && (
                          <p className="text-[13px] text-foreground/70 line-clamp-2 leading-snug">
                            {desc}
                          </p>
                        )}
                        <div className="pt-1 flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-sm text-foreground">
                            {formatRupees(item.price_paise)}
                          </span>
                          {item.is_festival_offer &&
                            (item.festival_original_price_paise || 0) > item.price_paise && (
                              <>
                                <span className="text-xs text-muted-foreground line-through">
                                  {formatRupees(item.festival_original_price_paise || 0)}
                                </span>
                                <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                  Save{" "}
                                  {formatRupees(
                                    (item.festival_original_price_paise || 0) - item.price_paise
                                  )}
                                </span>
                              </>
                            )}
                          {item.is_combo &&
                            (item.combo_compare_price_paise || 0) > item.price_paise && (
                              <>
                                <span className="text-xs text-muted-foreground line-through">
                                  {formatRupees(item.combo_compare_price_paise || 0)}
                                </span>
                                <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                  Save{" "}
                                  {formatRupees(
                                    (item.combo_compare_price_paise || 0) - item.price_paise
                                  )}
                                </span>
                              </>
                            )}
                        </div>
                      </div>

                      <div className="flex flex-col items-center justify-center shrink-0 w-[92px]">
                        {item.is_combo ? (
                          <div className="w-[92px] h-[84px] rounded-xl overflow-hidden bg-muted border border-border/50">
                            <ComboImageCollage
                              customImage={imgUrl}
                              comboItems={item.combo_items || []}
                              alt={title}
                            />
                          </div>
                        ) : (
                          imgUrl && (
                            <img
                              src={imgUrl}
                              alt={title}
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                              className="w-[92px] h-[84px] rounded-xl object-cover bg-muted border border-border/50"
                            />
                          )
                        )}
                        {!item.is_available ? (
                          <span
                            className={`px-2.5 py-1.5 rounded-lg bg-muted text-muted-foreground text-xs font-bold whitespace-nowrap ${
                              imgUrl || item.is_combo
                                ? "-mt-3 relative z-10 border border-border shadow-xs"
                                : ""
                            }`}
                          >
                            {copy.soldOut}
                          </span>
                        ) : !isBrowseOnly && !isStaffBlocked ? (
                          (() => {
                            const lineIdx = getSimpleLineIndex(item.id);
                            const qtyInCart =
                              lineIdx >= 0 ? cart.items[lineIdx]?.quantity || 0 : 0;
                            if (qtyInCart > 0) {
                              return (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className={`min-h-[40px] min-w-[88px] px-1 rounded-lg font-bold text-xs shadow-sm flex items-center justify-between whitespace-nowrap ${
                                    imgUrl || item.is_combo
                                      ? "-mt-3.5 relative z-10 ring-2 ring-card"
                                      : ""
                                  }`}
                                  style={{
                                    backgroundColor: brandTheme.bg,
                                    color: brandTheme.text,
                                  }}
                                >
                                  <button
                                    type="button"
                                    aria-label="Decrease quantity"
                                    onClick={() => updateCartItemQty(lineIdx, -1)}
                                    className="p-2 hover:opacity-80 active:scale-95"
                                  >
                                    <Minus className="h-3.5 w-3.5 stroke-[2.5]" />
                                  </button>
                                  <span className="text-xs font-extrabold px-1">
                                    {qtyInCart}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Increase quantity"
                                    onClick={() => updateCartItemQty(lineIdx, 1)}
                                    className="p-2 hover:opacity-80 active:scale-95"
                                  >
                                    <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                                  </button>
                                </div>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleQuickAdd(item);
                                }}
                                className={`min-h-[40px] min-w-[80px] px-3 rounded-lg font-bold text-xs shadow-sm flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition-transform ${
                                  imgUrl || item.is_combo
                                    ? "-mt-3.5 relative z-10 ring-2 ring-card"
                                    : ""
                                }`}
                                style={{
                                  backgroundColor: brandTheme.bg,
                                  color: brandTheme.text,
                                }}
                              >
                                <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                                <span>{copy.add}</span>
                              </button>
                            );
                          })()
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>

      <footer className="py-4 pb-24 text-center text-xs text-muted-foreground border-t border-border">
        {copy.poweredBy}
      </footer>

      {/* Guest Bottom Navigation */}
      <nav
        aria-label="Guest navigation"
        className="fixed bottom-0 inset-x-0 z-30 bg-background/95 backdrop-blur border-t border-border"
      >
        <div className="max-w-lg mx-auto grid grid-flow-col auto-cols-fr">
          <button
            type="button"
            onClick={() => setMenuSheetOpen(true)}
            className="min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-xs font-semibold text-foreground"
          >
            <UtensilsCrossed className="h-5 w-5" />
            <span>{copy.navMenu}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: "smooth" });
              document.getElementById("guest-search-input")?.focus();
            }}
            className="min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-xs font-semibold text-foreground"
          >
            <Search className="h-5 w-5" />
            <span>{copy.navSearch}</span>
          </button>
          {historyOptIn && (
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="min-h-[56px] relative flex flex-col items-center justify-center gap-0.5 text-xs font-semibold text-foreground"
            >
              <History className="h-5 w-5" />
              <span>{lang === "ta" ? "ஆர்டர்கள்" : "Orders"}</span>
              {orderHistory.length > 0 && (
                <span className="absolute top-1.5 left-1/2 ml-2 min-w-[18px] h-[18px] px-1 rounded-full bg-muted text-foreground text-[10px] font-bold flex items-center justify-center border border-border">
                  {orderHistory.length}
                </span>
              )}
            </button>
          )}
          {!isBrowseOnly && totalCartCount === 0 && (
            <button
              type="button"
              onClick={() => {
                setOrderError(null);
                setCartOpen(true);
              }}
              className="min-h-[56px] relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-foreground"
            >
              <ShoppingBag className="h-5 w-5" />
              <span>{copy.navCart}</span>
            </button>
          )}
        </div>
      </nav>

      {/* My Orders Bottom Sheet */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end justify-center"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-card rounded-t-3xl p-5 space-y-3 shadow-2xl max-h-[75vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-foreground flex items-center gap-2">
                <History className="h-4 w-4 text-[#FF6A00]" />
                <span>
                  {lang === "ta" ? "என் ஆர்டர்கள்" : "My orders"} ({orderHistory.length})
                </span>
              </h3>
              <div className="flex items-center gap-2">
                {orderHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.removeItem(`smf_qr_history_${token}`);
                        localStorage.removeItem(`smf_active_order_${token}`);
                      } catch {
                        // Ignore
                      }
                      setOrderHistory([]);
                      setHistoryOpen(false);
                    }}
                    className="text-xs font-semibold text-destructive hover:underline px-2 py-1"
                  >
                    {lang === "ta" ? "அழி" : "Clear"}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close my orders"
                  onClick={() => setHistoryOpen(false)}
                  className="p-2 rounded-full hover:bg-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {orderHistory.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">
                {lang === "ta" ? "முந்தைய ஆர்டர்கள் இல்லை." : "No recent orders on this phone yet."}
              </p>
            ) : (
              <div className="space-y-2.5">
                {orderHistory.map((h) => (
                  <div
                    key={h.tracking_token}
                    className="flex items-center justify-between gap-2 text-xs p-2.5 rounded-xl border border-border bg-muted/20"
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">{h.order_number}</div>
                      <div className="text-muted-foreground truncate">
                        {h.items.map((i) => `${i.quantity}x ${i.name}`).join(", ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Link
                        to={`/q/${encodeURIComponent(token)}/o/${encodeURIComponent(h.tracking_token)}`}
                        onClick={() => setHistoryOpen(false)}
                        className="min-h-[36px] px-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-bold flex items-center"
                      >
                        {lang === "ta" ? "பார்" : "View"}
                      </Link>
                      <button
                        type="button"
                        onClick={async () => {
                          setReorderNotice(null);
                          try {
                            const res = await publicQrApi.reorderPreview(token, h.items);
                            const previewItems = res.data?.items || [];
                            const availableItems = previewItems.filter((it) => it.is_available);
                            const unavailableItems = previewItems.filter((it) => !it.is_available);
                            if (availableItems.length > 0) {
                              resetIdempotencyKey();
                              setCart((prev) => ({
                                ...prev,
                                items: [
                                  ...prev.items,
                                  ...availableItems.map((av) => ({
                                    menu_item_id: av.menu_item_id,
                                    variant_id: av.variant_id || null,
                                    option_ids: av.option_ids || [],
                                    quantity: av.quantity,
                                    notes: "",
                                  })),
                                ],
                              }));
                              setHistoryOpen(false);
                              setCartOpen(true);
                            }
                            if (unavailableItems.length > 0) {
                              setReorderNotice(
                                lang === "ta"
                                  ? "சில உணவுகள் இப்போது கிடைக்கவில்லை."
                                  : `${unavailableItems.length} item(s) currently unavailable.`
                              );
                            } else if (availableItems.some((av) => av.price_changed)) {
                              setReorderNotice(
                                lang === "ta"
                                  ? "சில விலைகளில் மாற்றம் உள்ளது."
                                  : "Updated prices applied."
                              );
                            }
                          } catch {
                            setReorderNotice(
                              lang === "ta"
                                ? "மீண்டும் ஆர்டர் செய்ய முடியவில்லை."
                                : "Could not check reorder items."
                            );
                          }
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-[#FF6A00] text-[#0B1F3B] font-bold flex items-center gap-1 shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{lang === "ta" ? "மீண்டும் ஆர்டர்" : "Reorder"}</span>
                      </button>
                    </div>
                  </div>
                ))}
                {reorderNotice && (
                  <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    {reorderNotice}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Category Jump Sheet */}
      {menuSheetOpen && visibleCategories.length > 0 && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end justify-center"
          onClick={() => setMenuSheetOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-card rounded-t-3xl p-5 space-y-3 shadow-2xl max-h-[70vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-foreground">
                {lang === "ta" ? "மெனு பிரிவுகள்" : "Jump to Category"}
              </h3>
              <button
                type="button"
                aria-label="Close category menu"
                onClick={() => setMenuSheetOpen(false)}
                className="p-2 rounded-full hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="divide-y divide-border">
              <button
                type="button"
                onClick={() => {
                  setActiveCategoryId("ALL");
                  setMenuSheetOpen(false);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="w-full py-3 flex items-center justify-between text-sm font-bold text-foreground hover:text-[#FF6A00]"
              >
                <span>{copy.allCategories}</span>
                <span className="text-xs text-muted-foreground">
                  {visibleCategories.reduce((sum, c) => sum + c.items.length, 0)}
                </span>
              </button>
              {visibleCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setActiveCategoryId("ALL");
                    setMenuSheetOpen(false);
                    setTimeout(() => {
                      document
                        .getElementById(`cat-section-${cat.id}`)
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 50);
                  }}
                  className="w-full py-3 flex items-center justify-between text-sm font-bold text-foreground hover:text-[#FF6A00]"
                >
                  <span>{pickLocalized(cat.name, cat.name_ta, lang)}</span>
                  <span className="text-xs text-muted-foreground">{cat.items.length}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Sticky Cart Bar */}
      {!isBrowseOnly && totalCartCount > 0 && (
        <div className="fixed bottom-14 inset-x-0 z-30 p-3 bg-background/95 backdrop-blur border-t border-border">
          <div className="max-w-lg mx-auto">
            <button
              type="button"
              onClick={() => {
                setOrderError(null);
                setCartOpen(true);
              }}
              className="w-full min-h-[56px] px-4 rounded-2xl shadow-lg flex items-center justify-between font-bold text-base"
              style={{ backgroundColor: brandTheme.bg, color: brandTheme.text }}
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5" />
                <span>{copy.itemsInCart(totalCartCount)}</span>
              </span>
              <span>
                {formatRupees(cartEstimatePaise)} • {copy.viewCart}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Item Customization Bottom Sheet */}
      {sheetItem && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={pickLocalized(sheetItem.name, sheetItem.name_ta, lang)}
        >
          <div className="w-full max-w-lg bg-card text-foreground rounded-t-3xl max-h-[90vh] flex flex-col shadow-2xl">
            <div className="p-4 border-b border-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <FoodTypeBadge foodType={sheetItem.food_type} lang={lang} />
                <h2 className="font-extrabold text-lg truncate mt-1">
                  {pickLocalized(sheetItem.name, sheetItem.name_ta, lang)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSheetItem(null)}
                aria-label={copy.close}
                className="min-w-[56px] min-h-[56px] flex items-center justify-center rounded-full hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Ingredients & Allergen Note (Restaurant-entered with mandatory disclaimer) */}
              {(sheetItem.ingredients_note || sheetItem.allergen_note) && (
                <div className="p-3 rounded-xl border border-amber-300 bg-amber-50/60 dark:bg-amber-950/30 dark:border-amber-800 space-y-1 text-xs">
                  {sheetItem.ingredients_note && (
                    <div>
                      <span className="font-bold">Ingredients: </span>
                      <span>{sheetItem.ingredients_note}</span>
                    </div>
                  )}
                  {sheetItem.allergen_note && (
                    <div>
                      <span className="font-bold">Allergens: </span>
                      <span>{sheetItem.allergen_note}</span>
                    </div>
                  )}
                  <p className="text-xs text-amber-900 dark:text-amber-200 font-semibold pt-1">
                    Information entered by the restaurant. Please confirm allergies with our staff.
                  </p>
                </div>
              )}

              {/* Variants */}
              {sheetItem.variants.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">{copy.sizeOrPortion}</span>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {copy.required}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {sheetItem.variants.map((v) => {
                      const selected = sheetVariantId === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setSheetVariantId(v.id)}
                          className={`w-full min-h-[56px] px-4 rounded-xl border flex items-center justify-between text-sm font-semibold ${
                            selected
                              ? "border-[#FF6A00] bg-orange-50/60 dark:bg-orange-950/30"
                              : "border-border bg-background"
                          }`}
                        >
                          <span>{pickLocalized(v.name, v.name_ta, lang)}</span>
                          <span>{formatRupees(v.price_paise)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Option Groups */}
              {sheetItem.option_groups.map((grp) => (
                <div key={grp.id} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">
                      {pickLocalized(grp.name, grp.name_ta, lang)}
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {grp.min_select > 0 ? `${copy.required} • ` : ""}
                      {formatGroupRule(grp.min_select, grp.max_select)}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {grp.options.map((opt) => {
                      const selected = sheetOptionIds.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleToggleOption(grp.id, opt.id, grp.max_select)}
                          className={`w-full min-h-[56px] px-4 rounded-xl border flex items-center justify-between text-sm font-semibold ${
                            selected
                              ? "border-[#FF6A00] bg-orange-50/60 dark:bg-orange-950/30"
                              : "border-border bg-background"
                          }`}
                        >
                          <span>{pickLocalized(opt.name, opt.name_ta, lang)}</span>
                          <span>
                            {opt.price_delta_paise > 0
                              ? `+${formatRupees(opt.price_delta_paise)}`
                              : "+₹0"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Line Note */}
              <div className="space-y-1.5">
                <label className="block text-sm font-bold" htmlFor="sheet-note">
                  {copy.specialNote}
                </label>
                <input
                  id="sheet-note"
                  type="text"
                  maxLength={200}
                  value={sheetNote}
                  onChange={(e) => setSheetNote(e.target.value)}
                  placeholder={copy.notePlaceholder}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-input bg-background text-sm"
                />
              </div>

              {sheetError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold"
                >
                  {sheetError}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-border flex items-center gap-3">
              <div className="flex items-center border border-border rounded-xl overflow-hidden">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setSheetQty((q) => Math.max(1, q - 1))}
                  className="min-w-[56px] min-h-[56px] flex items-center justify-center hover:bg-muted"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-8 text-center font-extrabold text-base">{sheetQty}</span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setSheetQty((q) => Math.min(10, q + 1))}
                  className="min-w-[56px] min-h-[56px] flex items-center justify-center hover:bg-muted"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleConfirmSheet}
                className="flex-1 min-h-[56px] px-4 rounded-xl font-bold text-base flex items-center justify-center"
                style={{ backgroundColor: brandTheme.bg, color: brandTheme.text }}
              >
                {copy.addToCart} • {formatRupees(sheetEstimatePaise)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cart Sheet */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={copy.yourOrder}
        >
          <div className="w-full max-w-lg bg-card text-foreground rounded-t-3xl max-h-[90vh] flex flex-col shadow-2xl">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <h2 className="font-extrabold text-lg">{copy.yourOrder}</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    resetIdempotencyKey();
                    setCart({ items: [], notes: "" });
                    setCartOpen(false);
                  }}
                  className="min-h-[56px] px-3 text-xs font-semibold text-muted-foreground hover:text-destructive flex items-center gap-1"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>{copy.clearCart}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  aria-label={copy.close}
                  className="min-w-[56px] min-h-[56px] flex items-center justify-center rounded-full hover:bg-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {cart.items.map((line, idx) => {
                const item = itemLookup.get(line.menu_item_id);
                const variant =
                  line.variant_id && item
                    ? item.variants.find((v) => v.id === line.variant_id)
                    : null;
                const optNames: string[] = [];
                if (item && line.option_ids.length > 0) {
                  const set = new Set(line.option_ids);
                  item.option_groups.forEach((g) =>
                    g.options.forEach((o) => {
                      if (set.has(o.id)) optNames.push(pickLocalized(o.name, o.name_ta, lang));
                    })
                  );
                }

                return (
                  <div
                    key={`${line.menu_item_id}-${idx}`}
                    className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm truncate">
                        {item ? pickLocalized(item.name, item.name_ta, lang) : line.menu_item_id}
                        {variant ? ` (${pickLocalized(variant.name, variant.name_ta, lang)})` : ""}
                      </div>
                      {optNames.length > 0 && (
                        <div className="text-xs text-muted-foreground">{optNames.join(", ")}</div>
                      )}
                      {line.notes && (
                        <div className="text-xs text-muted-foreground italic">"{line.notes}"</div>
                      )}
                      <div className="text-xs font-bold mt-1">
                        {formatRupees(computeCartLinePaise(line))}
                      </div>
                    </div>

                    <div className="flex items-center border border-border rounded-xl overflow-hidden shrink-0">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => updateCartItemQty(idx, -1)}
                        className="min-w-[48px] min-h-[48px] flex items-center justify-center hover:bg-muted"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-7 text-center font-bold text-sm">{line.quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => updateCartItemQty(idx, 1)}
                        className="min-w-[48px] min-h-[48px] flex items-center justify-center hover:bg-muted"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="space-y-1.5">
                  <label className="block text-sm font-bold" htmlFor="guest-label">
                    {lang === "ta" ? "உங்கள் பெயர் *" : "Your Name *"}
                  </label>
                  <input
                    id="guest-label"
                    type="text"
                    required
                    maxLength={20}
                    value={guestLabel}
                    onChange={(e) => {
                      resetIdempotencyKey();
                      setGuestLabel(e.target.value);
                    }}
                    placeholder={lang === "ta" ? "உ.ம். அருண்" : "e.g. Arun"}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-input bg-background text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-bold" htmlFor="guest-phone">
                    {lang === "ta" ? "WhatsApp / மொபைல் *" : "WhatsApp Mobile *"}
                  </label>
                  <input
                    id="guest-phone"
                    type="tel"
                    required
                    maxLength={15}
                    value={guestPhone}
                    onChange={(e) => {
                      resetIdempotencyKey();
                      setGuestPhone(e.target.value);
                    }}
                    placeholder={lang === "ta" ? "10 இலக்க எண்" : "10-digit mobile"}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-input bg-background text-sm"
                  />
                </div>
              </div>

              {menu.allows_takeaway && menu.target_type !== "ROOM" && (
                <div className="space-y-1.5 pt-2">
                  <span className="block text-sm font-bold">{copy.diningPreferenceLabel}</span>
                  <div
                    className="grid grid-cols-2 gap-2"
                    role="radiogroup"
                    aria-label={copy.diningPreferenceLabel}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={diningPreference === "DINE_IN"}
                      onClick={() => {
                        resetIdempotencyKey();
                        setDiningPreference("DINE_IN");
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        diningPreference === "DINE_IN"
                          ? "border-[#FF6A00] bg-orange-50 text-[#C2410C] dark:bg-orange-950/30 dark:text-[#FF6A00]"
                          : "border-border bg-background text-foreground hover:bg-muted/50"
                      }`}
                    >
                      {copy.eatHere}
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={diningPreference === "TAKEAWAY"}
                      onClick={() => {
                        resetIdempotencyKey();
                        setDiningPreference("TAKEAWAY");
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        diningPreference === "TAKEAWAY"
                          ? "border-[#FF6A00] bg-orange-50 text-[#C2410C] dark:bg-orange-950/30 dark:text-[#FF6A00]"
                          : "border-border bg-background text-foreground hover:bg-muted/50"
                      }`}
                    >
                      {copy.parcel}
                    </button>
                  </div>
                </div>
              )}

              {upsellItems.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                    {lang === "ta" ? "உணவுடன் சேர்த்து ஆர்டர் செய்யுங்கள்" : "Complete your meal"}
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {upsellItems.map((u) => {
                      const thumb = u.image_thumb || u.image_card;
                      return (
                        <div
                          key={u.id}
                          className="shrink-0 w-56 rounded-xl border border-border bg-muted/30 p-2 flex items-center gap-2.5"
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={u.name}
                              loading="lazy"
                              className="w-11 h-11 rounded-lg object-cover shrink-0 bg-muted"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-lg bg-orange-500/10 text-[#FF6A00] flex items-center justify-center text-xs font-extrabold shrink-0">
                              {u.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-foreground line-clamp-1">
                              {u.name}
                            </div>
                            <div className="text-xs font-extrabold text-[#FF6A00] mt-0.5">
                              {formatRupees(u.price_paise)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleQuickAdd(u)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0B1F3B] text-white text-[11px] font-bold shrink-0 hover:opacity-90 transition-opacity"
                          >
                            + {lang === "ta" ? "சேர்" : "Add"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5 pt-2">
                <label className="block text-sm font-bold" htmlFor="order-note">
                  {copy.orderNote}
                </label>
                <textarea
                  id="order-note"
                  rows={2}
                  maxLength={300}
                  value={cart.notes}
                  onChange={(e) => {
                    resetIdempotencyKey();
                    setCart((prev) => ({ ...prev, notes: e.target.value }));
                  }}
                  placeholder={copy.orderNotePlaceholder}
                  className="w-full p-3 rounded-xl border border-input bg-background text-sm"
                />
              </div>

              {orderError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold"
                >
                  {orderError}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-border space-y-3">
              <div className="flex items-center justify-between text-base font-extrabold">
                <span>{copy.totalLabel}</span>
                <span>{formatRupees(cartEstimatePaise)}</span>
              </div>
              <button
                type="button"
                disabled={submitting || cart.items.length === 0 || isOffline}
                onClick={handlePlaceOrder}
                className="w-full min-h-[56px] rounded-2xl font-bold text-base disabled:opacity-50"
                style={{ backgroundColor: brandTheme.bg, color: brandTheme.text }}
              >
                {submitting ? copy.placingOrder : copy.placeOrder}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
