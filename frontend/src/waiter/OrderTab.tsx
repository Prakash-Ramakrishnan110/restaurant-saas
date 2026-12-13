import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Search,
  Flame,
  X,
  Check,
  UtensilsCrossed,
  Trash2,
  Sparkles,
  Users,
} from "lucide-react";
import { apiClient, extractApiErrorMessage } from "../api/client";
import { ordersApi, OrderItemPayload } from "../api/orders";
import { formatRupees } from "../utils/currency";
import {
  enqueueOfflineOrder,
  generateClientOrderId,
} from "../utils/offlineQueue";
import { triggerLiveSync } from "../realtime/liveSync";
import { DishThumb, EmptyState, QtyStepper, Sheet, VegMark } from "./bits";
import type {
  CartEntry,
  Order,
  WaiterMenuItem,
  WaiterOption,
  WaiterOptionGroup,
  WaiterSession,
  WaiterTable,
} from "./types";
import { clockTime, orderAgeMinutes, orderStatusMeta, timeAgo } from "./utils";

const RECENT_KEY_PREFIX = "smf:waiter:recent:";

interface OrderTabProps {
  tables: WaiterTable[];
  sessions: WaiterSession[];
  menuItems: WaiterMenuItem[];
  availabilityMap: Record<string, boolean>;
  activeTableId: string | null;
  onSelectTable: (table: WaiterTable) => void;
  orderMode: "Dine-In" | "Parcel";
  onOrderModeChange: (mode: "Dine-In" | "Parcel") => void;
  ordersSubTab: "new" | "live" | "ready";
  onOrdersSubTabChange: (tab: "new" | "live" | "ready") => void;
  orders: Order[];
  activeBranchId?: string | null;
  tenantId?: string | null;
  onSubmitted: () => void;
  showToast: (msg: string) => void;
  onPushScreen?: (screen: Omit<import("./types").Screen, "id">) => void;
}

function dishName(item: { name: string; name_ta?: string }, isTa: boolean): string {
  if (isTa && item.name_ta) return item.name_ta;
  return item.name;
}

function loadRecentIds(tenantId?: string | null): string[] {
  if (!tenantId || typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(`${RECENT_KEY_PREFIX}${tenantId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function pushRecentId(tenantId: string | null | undefined, itemId: string): void {
  if (!tenantId || typeof localStorage === "undefined") return;
  try {
    const list = [itemId, ...loadRecentIds(tenantId).filter((id) => id !== itemId)].slice(0, 10);
    localStorage.setItem(`${RECENT_KEY_PREFIX}${tenantId}`, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export const OrderTab: React.FC<OrderTabProps> = ({
  tables,
  sessions,
  menuItems,
  availabilityMap,
  activeTableId,
  onSelectTable,
  orderMode,
  onOrderModeChange,
  ordersSubTab,
  onOrdersSubTabChange,
  orders,
  activeBranchId,
  tenantId,
  onSubmitted,
  showToast,
  onPushScreen: _onPushScreen,
}) => {
  const { t, i18n } = useTranslation();
  const isTa = i18n.language?.startsWith("ta");

  const [menuSearch, setMenuSearch] = useState("");
  const [pureVegOnly, setPureVegOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [recentTick, setRecentTick] = useState(0);
  const [cart, setCart] = useState<Record<string, CartEntry>>({});
  const [customizing, setCustomizing] = useState<WaiterMenuItem | null>(null);
  const [custSeat, setCustSeat] = useState(1);
  const [custVariantId, setCustVariantId] = useState<string | null>(null);
  const [custOptionIds, setCustOptionIds] = useState<Set<string>>(new Set());
  const [custSpice, setCustSpice] = useState("Medium");
  const [custNote, setCustNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [liveFilter, setLiveFilter] = useState("ALL");
  const [cartOpen, setCartOpen] = useState(false);

  const activeTable = useMemo(
    () => tables.find((tb) => tb.id === activeTableId) || null,
    [tables, activeTableId]
  );

  const activeSession = useMemo(() => {
    if (!activeTableId) return null;
    return (
      sessions.find((s) => {
        const tid = typeof s.table === "object" ? s.table?.id : s.table;
        return tid === activeTableId && s.status === "OPEN";
      }) || null
    );
  }, [sessions, activeTableId]);

  const guestCount = useMemo(() => {
    const raw =
      activeSession?.guest_count ?? activeTable?.guest_count ?? activeTable?.capacity ?? 2;
    return Math.min(4, Math.max(1, Number(raw) || 2));
  }, [activeSession, activeTable]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    menuItems.forEach((m) => {
      if (m.category_name && m.is_active) set.add(m.category_name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [menuItems]);

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (!item.is_active || availabilityMap[item.id] === false || item.is_available === false)
        return false;
      if (pureVegOnly && String(item.food_type).toUpperCase() === "NON_VEG") return false;
      if (selectedCategory !== "ALL" && item.category_name !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.name_ta || "").includes(menuSearch.trim()) ||
        (item.description || "").toLowerCase().includes(q)
      );
    });
  }, [menuItems, availabilityMap, pureVegOnly, selectedCategory, menuSearch]);

  const recentItems = useMemo(() => {
    void recentTick;
    const ids = loadRecentIds(tenantId);
    const byId = new Map(menuItems.map((m) => [m.id, m]));
    return ids
      .map((id) => byId.get(id))
      .filter((m): m is WaiterMenuItem => Boolean(m) && m!.is_active);
  }, [menuItems, tenantId, recentTick]);

  const cartEntries = useMemo(() => Object.values(cart), [cart]);
  const cartSummary = useMemo(() => {
    const totalQty = cartEntries.reduce((s, e) => s + e.qty, 0);
    const totalPaise = cartEntries.reduce((s, e) => s + e.unitPricePaise * e.qty, 0);
    const perGuest = new Map<number, number>();
    cartEntries.forEach((e) => perGuest.set(e.seat, (perGuest.get(e.seat) || 0) + e.qty));
    return { totalQty, totalPaise, perGuest };
  }, [cartEntries]);

  const activeOrders = useMemo(
    () => orders.filter((o) => !["COMPLETED", "CANCELLED", "BILLED"].includes(o.status)),
    [orders]
  );
  const readyOrders = useMemo(() => activeOrders.filter((o) => o.status === "READY"), [activeOrders]);

  const openCustomize = (item: WaiterMenuItem, seat: number = custSeat) => {
    setCustomizing(item);
    setCustSeat(seat);
    const variants = item.variants || [];
    const def = variants.find((v) => v.is_default) || variants[0];
    setCustVariantId(def?.id || null);
    const pre = cart[`${seat}:${item.id}`];
    setCustOptionIds(new Set(pre?.options.map((o) => o.id) || []));
    setCustSpice(pre?.spice || "Medium");
    setCustNote(pre?.note || "");
  };

  const computeUnitPrice = (
    item: WaiterMenuItem,
    variantId: string | null,
    optionIds: Set<string>
  ): number => {
    const variant = (item.variants || []).find((v) => v.id === variantId) || null;
    let price = variant ? variant.price_paise : item.base_price_paise;
    (item.option_groups || []).forEach((g: WaiterOptionGroup) => {
      (g.options || []).forEach((o: WaiterOption) => {
        if (optionIds.has(o.id)) price += o.price_delta_paise || 0;
      });
    });
    return price;
  };

  const applyCustomize = () => {
    if (!customizing) return;
    const item = customizing;
    const variant = (item.variants || []).find((v) => v.id === custVariantId) || null;
    const options: WaiterOption[] = [];
    (item.option_groups || []).forEach((g) => {
      (g.options || []).forEach((o) => {
        if (custOptionIds.has(o.id)) options.push(o);
      });
    });
    const key = `${custSeat}:${item.id}`;
    const unitPricePaise = computeUnitPrice(item, custVariantId, custOptionIds);
    setCart((prev) => {
      const existing = prev[key];
      return {
        ...prev,
        [key]: {
          key,
          item,
          seat: custSeat,
          qty: existing?.qty || 1,
          variant,
          options,
          note: custNote.trim(),
          spice: custSpice,
          unitPricePaise,
        },
      };
    });
    pushRecentId(tenantId, item.id);
    setRecentTick((n) => n + 1);
    setCustomizing(null);
  };

  const quickAdd = (item: WaiterMenuItem) => {
    const key = `${custSeat}:${item.id}`;
    setCart((prev) => {
      const existing = prev[key];
      if (existing) {
        return { ...prev, [key]: { ...existing, qty: existing.qty + 1 } };
      }
      return {
        ...prev,
        [key]: {
          key,
          item,
          seat: custSeat,
          qty: 1,
          variant: (item.variants || []).find((v) => v.is_default) || null,
          options: [],
          note: "",
          spice: "Medium",
          unitPricePaise: computeUnitPrice(
            item,
            (item.variants || []).find((v) => v.is_default)?.id || null,
            new Set()
          ),
        },
      };
    });
    pushRecentId(tenantId, item.id);
    setRecentTick((n) => n + 1);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) => {
      const e = prev[key];
      if (!e) return prev;
      const qty = e.qty + delta;
      if (qty <= 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: { ...e, qty } };
    });
  };

  const removeCartEntry = (key: string) => {
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleServe = async (orderId: string) => {
    try {
      await apiClient.post(`/orders/${orderId}/serve/`);
      onSubmitted();
      showToast(t("waiter.ready.served"));
    } catch (err) {
      showToast(extractApiErrorMessage(err, t("waiter.common.error")));
    }
  };

  const handleFireOrder = async () => {
    if (cartSummary.totalQty === 0 || submitting) return;
    const isCounter = orderMode === "Parcel";
    if (!isCounter && !activeSession && !activeTable) {
      showToast(t("waiter.order.selectTable"));
      return;
    }
    setSubmitting(true);
    const clientOrderId = generateClientOrderId();
    const resolvedBranchId = activeBranchId || undefined;
    const itemsPayload: OrderItemPayload[] = cartEntries.map((e) => ({
      menu_item_id: e.item.id,
      quantity: e.qty,
      course: "MAIN",
      seat_number: isCounter ? null : e.seat,
      variant_id: e.variant?.id || null,
      option_ids: e.options.map((o) => o.id),
      is_fired: true,
      notes: [e.spice, e.note].filter(Boolean).join(" • ").slice(0, 100),
    }));
    const payload = {
      ...(resolvedBranchId ? { branch_id: resolvedBranchId } : {}),
      table_session_id: isCounter ? null : activeSession?.id || null,
      token_number: null,
      order_workflow: (isCounter ? "COUNTER_TOKEN" : "TABLE_SERVICE") as
        | "COUNTER_TOKEN"
        | "TABLE_SERVICE",
      notes: isCounter ? "[PARCEL]" : "",
      idempotency_key: clientOrderId,
      items: itemsPayload,
    };

    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    if (offline) {
      enqueueOfflineOrder({
        client_order_id: clientOrderId,
        tenant_id: tenantId || "default",
        branch_id: resolvedBranchId,
        table_label: isCounter ? "Parcel" : activeTable?.label,
        payload,
      });
      setCart({});
      setSubmitting(false);
      onSubmitted();
      showToast(t("waiter.order.offlineQueued"));
      return;
    }

    try {
      let sessId = activeSession?.id || null;
      if (!isCounter && !sessId && activeTable) {
        const sRes = await apiClient.post<{ id: string }>("/table-sessions/open/", {
          table_id: activeTable.id,
          guest_count: guestCount,
        });
        sessId = sRes.data.id;
        payload.table_session_id = sessId;
      }
      await ordersApi.createOrder(payload);
      setCart({});
      setCartOpen(false);
      onSubmitted();
      triggerLiveSync({ type: "order.created" });
      onOrdersSubTabChange("live");
      showToast(t("waiter.order.orderSent"));
    } catch (err) {
      showToast(extractApiErrorMessage(err, t("waiter.order.failedSubmit")));
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------- Sub-tab: NEW ORDER ---------- */
  const renderNewOrder = () => (
    <div className="space-y-3 p-4 pb-40">
      {/* Compact table context header */}
      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
            {orderMode === "Parcel" ? t("waiter.order.parcel") : t("waiter.order.tableLabel")}
          </div>
          <div className="truncate text-sm font-extrabold text-slate-900">
            {orderMode === "Parcel"
              ? t("waiter.order.parcel")
              : activeTable
                ? `${activeTable.label}${activeSession?.session_code ? ` · ${activeSession.session_code}` : ""}`
                : t("waiter.order.selectTable")}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {orderMode === "Dine-In" && activeTable && (
            <button
              type="button"
              onClick={() => {
                const others = tables.filter((tb) => tb.id !== activeTable.id);
                if (others[0]) onSelectTable(others[0]);
              }}
              className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-600"
            >
              {t("waiter.tables.all")}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOrderModeChange(orderMode === "Dine-In" ? "Parcel" : "Dine-In")}
            className="rounded-lg bg-orange-500 px-3 py-1.5 text-[11px] font-extrabold text-white"
          >
            {orderMode === "Dine-In" ? t("waiter.order.parcel") : t("waiter.order.dineIn")}
          </button>
        </div>
      </div>

      {/* Guest tabs (seat numbers) */}
      {orderMode === "Dine-In" && guestCount > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
          {Array.from({ length: guestCount }, (_, i) => i + 1).map((seat) => {
            const count = cartSummary.perGuest.get(seat) || 0;
            return (
              <button
                key={seat}
                type="button"
                onClick={() => setCustSeat(seat)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-extrabold transition ${
                  custSeat === seat
                    ? "border-[#0B1F3A] bg-[#0B1F3A] text-white"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                {t("waiter.order.customer")} {seat}
                {count > 0 && (
                  <span
                    className={`rounded-full px-1.5 text-[10px] ${
                      custSeat === seat ? "bg-orange-400 text-[#0B1F3A]" : "bg-orange-100 text-orange-700"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Search + veg filter */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={menuSearch}
            onChange={(e) => setMenuSearch(e.target.value)}
            placeholder={t("waiter.order.searchDishes")}
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 shadow-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
          />
        </div>
        <button
          type="button"
          onClick={() => setPureVegOnly((v) => !v)}
          className={`shrink-0 rounded-xl border px-3 text-xs font-extrabold transition ${
            pureVegOnly
              ? "border-emerald-500 bg-emerald-50 text-emerald-700"
              : "border-slate-200 bg-white text-slate-500"
          }`}
        >
          {t("waiter.order.pureVeg")}
        </button>
      </div>

      {/* Category chips */}
      {categories.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
          {["ALL", ...categories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                selectedCategory === cat
                  ? "border-orange-500 bg-orange-500 text-white"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Recent dishes */}
      {recentItems.length > 0 && !menuSearch && selectedCategory === "ALL" && (
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-orange-500" />
            {t("waiter.order.recent")}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {recentItems.slice(0, 8).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => quickAdd(item)}
                className="flex shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 text-xs font-bold text-slate-700 shadow-sm"
              >
                <DishThumb src={item.image_thumb || item.image_card} name={item.name} className="h-7 w-7 rounded-full" />
                <span className="max-w-[90px] truncate">{dishName(item, !!isTa)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Menu cards */}
      {filteredMenu.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed className="h-8 w-8" />}
          title={t("waiter.order.noItems")}
        />
      ) : (
        <div className="space-y-2">
          {filteredMenu.map((item) => {
            const key = `${custSeat}:${item.id}`;
            const inCart = cart[key];
            const variants = item.variants || [];
            const defaultVariant = variants.find((v) => v.is_default) || variants[0];
            const hasOptions = (item.option_groups || []).some(
              (g) => g.is_active !== false && (g.options || []).some((o) => o.is_active !== false)
            );
            return (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"
              >
                <DishThumb
                  src={item.image_thumb || item.image_card}
                  name={item.name}
                  className="h-14 w-14"
                />
                <button
                  type="button"
                  onClick={() => openCustomize(item, custSeat)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <VegMark foodType={item.food_type} />
                    <span className="truncate text-sm font-extrabold text-slate-900">
                      {dishName(item, !!isTa)}
                    </span>
                    {item.is_combo && (
                      <span className="rounded bg-violet-100 px-1.5 py-px text-[9px] font-extrabold uppercase text-violet-700">
                        {t("waiter.order.comboBadge")}
                      </span>
                    )}
                    {item.is_bestseller && (
                      <span className="rounded bg-orange-100 px-1.5 py-px text-[9px] font-extrabold uppercase text-orange-700">
                        ★
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] font-bold text-slate-500">
                    <span className="tabular-nums">
                      {formatRupees(defaultVariant ? defaultVariant.price_paise : item.base_price_paise)}
                    </span>
                    {variants.length > 1 && (
                      <span className="rounded bg-slate-100 px-1.5 py-px text-[10px] text-slate-500">
                        {variants.length} {t("waiter.order.variants").toLowerCase()}
                      </span>
                    )}
                    {hasOptions && (
                      <span className="rounded bg-slate-100 px-1.5 py-px text-[10px] text-slate-500">
                        + {t("waiter.order.addOns")}
                      </span>
                    )}
                  </div>
                </button>
                {inCart ? (
                  <QtyStepper
                    qty={inCart.qty}
                    onDecrement={() => updateCartQty(key, -1)}
                    onIncrement={() => updateCartQty(key, 1)}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => (variants.length > 1 || hasOptions ? openCustomize(item, custSeat) : quickAdd(item))}
                    className="shrink-0 rounded-xl border border-orange-500 bg-orange-50 px-3.5 py-2 text-xs font-extrabold text-orange-600 transition active:bg-orange-100"
                  >
                    + {t("waiter.order.add")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Cart / order summary sheet trigger */}
      {cartSummary.totalQty > 0 && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="fixed inset-x-3 bottom-[76px] z-30 flex items-center justify-between rounded-2xl border border-slate-200 bg-[#0B1F3A] px-4 py-3 text-white shadow-2xl transition active:scale-[0.99]"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <div className="text-left">
            <div className="text-sm font-extrabold">
              {cartSummary.totalQty} {t("waiter.order.items")} · {formatRupees(cartSummary.totalPaise)}
            </div>
            <div className="text-[10px] font-semibold text-slate-300">
              {t("waiter.order.orderSummary")}
              {orderMode === "Dine-In" && activeTable ? ` · ${activeTable.label}` : ""}
            </div>
          </div>
          <span className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-extrabold">
            {t("waiter.order.submitOrder")}
          </span>
        </button>
      )}

      {/* Order summary sheet */}
      <Sheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={t("waiter.order.orderSummary")}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">
            <span>
              {orderMode === "Parcel"
                ? t("waiter.order.parcel")
                : `${t("waiter.order.tableLabel")}: ${activeTable?.label || "—"}`}
            </span>
            <button
              type="button"
              onClick={() => setCart({})}
              className="flex items-center gap-1 text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t("waiter.order.clearCart")}
            </button>
          </div>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {cartEntries.map((e) => (
              <div key={e.key} className="flex items-center gap-3 rounded-xl border border-slate-200 p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <VegMark foodType={e.item.food_type} />
                    <span className="truncate text-sm font-bold text-slate-900">
                      {dishName(e.item, !!isTa)}
                    </span>
                    {orderMode === "Dine-In" && guestCount > 1 && (
                      <span className="rounded bg-slate-100 px-1.5 py-px text-[9px] font-extrabold text-slate-500">
                        {t("waiter.order.customer")} {e.seat}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-400">
                    {[e.variant?.name, ...e.options.map((o) => o.name), e.note]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <QtyStepper
                  small
                  qty={e.qty}
                  onDecrement={() => updateCartQty(e.key, -1)}
                  onIncrement={() => updateCartQty(e.key, 1)}
                />
                <span className="w-16 text-right text-xs font-extrabold tabular-nums text-slate-800">
                  {formatRupees(e.unitPricePaise * e.qty)}
                </span>
                <button
                  type="button"
                  onClick={() => removeCartEntry(e.key)}
                  className="rounded-lg p-1 text-slate-300 hover:text-rose-500"
                  aria-label="Remove item"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 pt-3">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {t("waiter.order.subtotal")}
              </div>
              <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                {formatRupees(cartSummary.totalPaise)}
              </div>
            </div>
            <button
              type="button"
              disabled={submitting || cartSummary.totalQty === 0}
              onClick={handleFireOrder}
              className="flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-sm font-extrabold text-white shadow-lg transition active:bg-orange-600 disabled:opacity-60"
            >
              <Flame className="h-4 w-4" />
              {submitting ? t("waiter.order.sending") : t("waiter.order.submitOrder")}
            </button>
          </div>
        </div>
      </Sheet>

      {/* Customize sheet */}
      <Sheet
        open={!!customizing}
        onClose={() => setCustomizing(null)}
        title={customizing ? dishName(customizing, !!isTa) : ""}
      >
        {customizing && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <DishThumb
                src={customizing.image_thumb || customizing.image_card}
                name={customizing.name}
                className="h-16 w-16"
              />
              <div>
                <div className="flex items-center gap-2">
                  <VegMark foodType={customizing.food_type} size="md" />
                  <span className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {formatRupees(computeUnitPrice(customizing, custVariantId, custOptionIds))}
                  </span>
                </div>
                {customizing.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                    {isTa && customizing.description_ta ? customizing.description_ta : customizing.description}
                  </p>
                )}
                {orderMode === "Dine-In" && guestCount > 1 && (
                  <div className="mt-2 flex gap-1">
                    {Array.from({ length: guestCount }, (_, i) => i + 1).map((seat) => (
                      <button
                        key={seat}
                        type="button"
                        onClick={() => setCustSeat(seat)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                          custSeat === seat
                            ? "bg-[#0B1F3A] text-white"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {t("waiter.order.customer")} {seat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Variants */}
            {(customizing.variants || []).length > 0 && (
              <div>
                <div className="mb-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-400">
                  {t("waiter.order.variants")}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(customizing.variants || []).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setCustVariantId(v.id)}
                      className={`rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                        custVariantId === v.id
                          ? "border-orange-500 bg-orange-50 text-orange-700"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      <div>{isTa && v.name_ta ? v.name_ta : v.name}</div>
                      <div className="mt-0.5 tabular-nums text-[11px] font-extrabold">
                        {formatRupees(v.price_paise)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Option groups */}
            {(customizing.option_groups || []).map((g) => {
              const activeOpts = (g.options || []).filter((o) => o.is_active !== false);
              if (activeOpts.length === 0 || g.is_active === false) return null;
              const selectedCount = activeOpts.filter((o) => custOptionIds.has(o.id)).length;
              const atMax = g.max_select > 0 && selectedCount >= g.max_select;
              return (
                <div key={g.id}>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-400">
                      {isTa && g.name_ta ? g.name_ta : g.name}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400">
                      {g.min_select > 0 ? `min ${g.min_select}` : ""}
                      {g.max_select > 0 ? ` · max ${g.max_select}` : ""}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {activeOpts.map((o) => {
                      const checked = custOptionIds.has(o.id);
                      const disabled = !checked && atMax;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            setCustOptionIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(o.id)) next.delete(o.id);
                              else next.add(o.id);
                              return next;
                            })
                          }
                          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                            checked
                              ? "border-orange-500 bg-orange-50 text-orange-700"
                              : "border-slate-200 bg-white text-slate-600"
                          } ${disabled ? "opacity-40" : ""}`}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded border ${
                                checked ? "border-orange-500 bg-orange-500 text-white" : "border-slate-300"
                              }`}
                            >
                              {checked && <Check className="h-3 w-3" />}
                            </span>
                            {isTa && o.name_ta ? o.name_ta : o.name}
                          </span>
                          {o.price_delta_paise > 0 && (
                            <span className="tabular-nums text-[11px] font-extrabold">
                              +{formatRupees(o.price_delta_paise)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Spice */}
            <div>
              <div className="mb-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-400">
                {t("waiter.order.spiceLevel")}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {["Mild", "Medium", "Spicy"].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setCustSpice(lvl)}
                    className={`rounded-xl border py-2.5 text-xs font-extrabold transition ${
                      custSpice === lvl
                        ? "border-[#0B1F3A] bg-[#0B1F3A] text-white"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {t(`waiter.order.${lvl.toLowerCase()}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Note */}
            <input
              type="text"
              value={custNote}
              onChange={(e) => setCustNote(e.target.value)}
              placeholder={t("waiter.order.chefNote")}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-orange-400"
            />

            <button
              type="button"
              onClick={applyCustomize}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-500 py-3.5 text-sm font-extrabold text-white transition active:bg-orange-600"
            >
              <Check className="h-4 w-4" />
              {t("waiter.order.add")} · {formatRupees(computeUnitPrice(customizing, custVariantId, custOptionIds))}
            </button>
          </div>
        )}
      </Sheet>
    </div>
  );

  /* ---------- Sub-tab: LIVE ORDERS ---------- */
  const renderLiveOrders = () => {
    const filters = ["ALL", "NEW", "PREPARING", "READY", "SERVED"] as const;
    const normalized = (s: string) => (s === "PLACED" ? "NEW" : s);
    const list = activeOrders.filter(
      (o) => liveFilter === "ALL" || normalized(o.status) === liveFilter
    );
    return (
      <div className="space-y-3 p-4 pb-24">
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
          {filters.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setLiveFilter(f)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                liveFilter === f
                  ? "border-[#0B1F3A] bg-[#0B1F3A] text-white"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              {f === "ALL"
                ? t("waiter.live.all")
                : t(`waiter.live.${f.toLowerCase()}`, { defaultValue: f })}
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <EmptyState title={t("waiter.live.empty")} />
        ) : (
          list.map((o) => {
            const meta = orderStatusMeta(o.status);
            const age = orderAgeMinutes(o);
            return (
              <div key={o.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="min-w-0">
                    <span className="text-sm font-extrabold text-slate-900">
                      #{o.order_number || "—"}
                    </span>
                    <span className="ml-2 text-[11px] font-semibold text-slate-500">
                      {o.token_number
                        ? `Token #${o.token_number}`
                        : o.table_label || t("waiter.common.table")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-slate-400">{timeAgo(o.placed_at || o.created_at)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${meta.cls}`}>
                      {meta.label}
                    </span>
                  </div>
                </div>
                <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                  {(o.items || []).slice(0, 6).map((it, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span className="truncate">
                        {it.quantity}× {it.item_name}
                        {it.seat_number ? ` · ${t("waiter.order.customer")} ${it.seat_number}` : ""}
                      </span>
                    </li>
                  ))}
                  {(o.items || []).length > 6 && (
                    <li className="text-[10px] text-slate-400">
                      +{(o.items || []).length - 6} {t("waiter.order.items")}
                    </li>
                  )}
                </ul>
                {o.status === "READY" && (
                  <button
                    type="button"
                    onClick={() => handleServe(o.id)}
                    className="mt-2.5 w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white"
                  >
                    {t("waiter.ready.markServed")}
                  </button>
                )}
                {age >= 15 && o.status !== "READY" && (
                  <div className="mt-1.5 text-[10px] font-bold text-rose-500">
                    {age} {t("waiter.common.minutes")} {t("waiter.live.title").toLowerCase()}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    );
  };

  /* ---------- Sub-tab: READY TO SERVE ---------- */
  const renderReady = () => (
    <div className="space-y-3 p-4 pb-24">
      {readyOrders.length === 0 ? (
        <EmptyState
          icon={<Check className="h-10 w-10 text-emerald-500" />}
          title={t("waiter.ready.emptyTitle")}
          description={t("waiter.ready.emptyDesc")}
        />
      ) : (
        readyOrders.map((o) => {
          const meta = orderStatusMeta(o.status);
          return (
            <div
              key={o.id}
              className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-base font-extrabold text-slate-900">
                    {o.token_number
                      ? `Token #${o.token_number}`
                      : o.table_label || t("waiter.common.table")}
                  </span>
                  <span className="ml-2 text-xs font-semibold text-slate-500">
                    #{o.order_number || "—"}
                  </span>
                </div>
                <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-extrabold uppercase text-white">
                  {meta.label}
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-semibold text-slate-400">
                {t("waiter.ready.readyAt")}: {clockTime(o.ready_at || o.placed_at || o.created_at)} ·{" "}
                {timeAgo(o.ready_at || o.placed_at || o.created_at)} {t("waiter.common.minutes")}
              </div>
              <ul className="mt-2 space-y-1 text-sm font-semibold text-slate-800">
                {(o.items || []).map((it, i) => (
                  <li key={i} className="flex items-baseline gap-2">
                    <span className="font-extrabold text-orange-600">{it.quantity}×</span>
                    <span className="truncate">{it.item_name}</span>
                    {it.seat_number ? (
                      <span className="text-[10px] font-bold text-slate-400">
                        {t("waiter.order.customer")} {it.seat_number}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => handleServe(o.id)}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-extrabold text-white transition active:bg-emerald-700"
              >
                <Check className="h-4 w-4" />
                {t("waiter.ready.markServed")}
              </button>
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Sub navigation */}
      <div className="sticky top-0 z-20 grid grid-cols-3 gap-1 border-b border-slate-200 bg-[#F5F7FA]/95 px-4 py-2 backdrop-blur">
        {(["new", "live", "ready"] as const).map((sub) => {
          const count =
            sub === "live" ? activeOrders.length : sub === "ready" ? readyOrders.length : 0;
          const labels: Record<string, string> = {
            new: t("waiter.order.dineIn"),
            live: `${t("waiter.live.title")} (${count})`,
            ready: `${t("waiter.ready.title")} (${readyOrders.length})`,
          };
          return (
            <button
              key={sub}
              type="button"
              onClick={() => onOrdersSubTabChange(sub)}
              className={`rounded-xl py-2 text-xs font-extrabold transition ${
                ordersSubTab === sub
                  ? "bg-[#0B1F3A] text-white shadow"
                  : "bg-white text-slate-500 border border-slate-200"
              }`}
            >
              {sub === "new" ? t("waiter.home.newOrder") : labels[sub]}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto">
        {ordersSubTab === "new" && renderNewOrder()}
        {ordersSubTab === "live" && renderLiveOrders()}
        {ordersSubTab === "ready" && renderReady()}
      </div>
    </div>
  );
};
