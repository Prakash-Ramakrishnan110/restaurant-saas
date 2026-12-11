import React, { useState, useEffect, useMemo } from "react";
import {
  LayoutGrid,
  UtensilsCrossed,
  ClipboardList,
  Receipt,
  Clock,
  Search,
  Plus,
  Minus,
  Users,
  CheckCircle2,
  BellRing,
  Flame,
  QrCode,
  Banknote,
  CreditCard,
  Moon,
  Printer,
  Volume2,
  Coffee,
  ArrowLeft,
  Share2,
  Sparkles,
  Check,
  X,
  ChefHat,
  Timer,
} from "lucide-react";
import { apiClient, extractApiErrorMessage } from "../../api/client";
import { ordersApi, BillCalculation } from "../../api/orders";
import { useAuth } from "../../context/AuthContext";
import { formatRupees } from "../../utils/currency";
import { generateClientOrderId } from "../../utils/offlineQueue";
import { triggerLiveSync, useLiveSync } from "../../realtime/liveSync";

interface TableItem {
  id: string;
  label: string;
  area_name?: string;
  capacity?: number;
  status: string;
}

interface MenuItemData {
  id: string;
  name: string;
  description?: string;
  category_name?: string;
  base_price_paise: number;
  food_type?: string;
  is_active: boolean;
  prep_time_minutes?: number;
}

export const WaiterHandheldPOS: React.FC = () => {
  const { user, activeTenant, activeBranchId, activeRole } = useAuth();
  const isWaiter = activeRole === "WAITER";

  const [activeTab, setActiveTab] = useState("Tables");
  const [darkMode, setDarkMode] = useState(false);

  // Live API Data
  const [tables, setTables] = useState<TableItem[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemData[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [orders, setOrders] = useState<any[]>([]);
  const [activeTableId, setActiveTableId] = useState<string>("");
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [serverBill, setServerBill] = useState<BillCalculation | null>(null);
  const [upiQrUri, setUpiQrUri] = useState<string>("");
  const [orderMode, setOrderMode] = useState<"Dine-In" | "Parcel">("Dine-In");
  const [submitting, setSubmitting] = useState(false);

  // Tables Screen Filters & Modal
  const [tableSearch, setTableSearch] = useState("");
  const [selectedZone, setSelectedZone] = useState("All Zones");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [seatModalTable, setSeatModalTable] = useState<TableItem | null>(null);
  const [modalGuests, setModalGuests] = useState(2);
  const [modalOrderType, setModalOrderType] = useState("Dine-In");

  // Order Screen State
  const [menuSearch, setMenuSearch] = useState("");
  const [pureVegOnly, setPureVegOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [cart, setCart] = useState<Record<string, any>>({});
  const [customizingItem, setCustomizingItem] = useState<MenuItemData | null>(null);
  const [custSpice, setCustSpice] = useState("Medium");
  const [custSugar, setCustSugar] = useState("Regular");
  const [custNote, setCustNote] = useState("");

  // KOT Screen State
  const [kotZoneFilter, setKotZoneFilter] = useState("All Zones");

  // Bill Screen State
  const [splitMode, setSplitMode] = useState("Full Bill");
  const [splitGuests, setSplitGuests] = useState(2);
  const [loyaltyDiscount, setLoyaltyDiscount] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("UPI QR");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Shift Settings State
  const [teaFastMode, setTeaFastMode] = useState(false);
  const [soundAlerts, setSoundAlerts] = useState(true);
  const [autoPrintKot, setAutoPrintKot] = useState(true);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2600);
  };

  const fetchData = async () => {
    const branchParams = activeBranchId ? { branch_id: activeBranchId } : {};
    try {
      const [tblRes, sessRes, menuRes, availRes, ordRes] = await Promise.all([
        apiClient.get<any>("/venues/tables/", { params: branchParams }),
        apiClient.get<any>("/table-sessions/", { params: { ...branchParams, status: "OPEN" } }),
        apiClient.get<any>("/menu/items/", { params: branchParams }),
        apiClient.get<any>("/menu/availability/", { params: branchParams }),
        apiClient.get<any>("/orders/", { params: branchParams }),
      ]);
      const tblList: TableItem[] = Array.isArray(tblRes.data)
        ? tblRes.data
        : tblRes.data?.results || [];
      const sessList: any[] = Array.isArray(sessRes.data)
        ? sessRes.data
        : sessRes.data?.results || [];
      const mList: MenuItemData[] = Array.isArray(menuRes.data)
        ? menuRes.data
        : menuRes.data?.results || [];
      const aList: any[] = Array.isArray(availRes.data)
        ? availRes.data
        : availRes.data?.results || [];
      const oList: any[] = Array.isArray(ordRes.data)
        ? ordRes.data
        : ordRes.data?.results || [];

      setTables(tblList);
      setSessions(sessList);
      setMenuItems(mList);
      const aMap: Record<string, boolean> = {};
      aList.forEach((a: any) => {
        aMap[a.menu_item || a.id] = a.is_available !== false;
      });
      setAvailabilityMap(aMap);
      setOrders(oList);

      if (!activeTableId && tblList.length > 0) {
        setActiveTableId(tblList[0].id);
      }
    } catch {
      // Keep current cached state on network error
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchId]);

  useLiveSync(() => {
    fetchData();
  });

  useEffect(() => {
    const openSess = sessions.find((s: any) => {
      const tid = typeof s.table === "object" ? s.table?.id : s.table;
      return tid === activeTableId && s.status === "OPEN";
    });
    setActiveSessionId(openSess?.id || null);
    if (openSess?.id) {
      ordersApi
        .getSessionBill(openSess.id)
        .then((res) => setServerBill(res.data))
        .catch(() => setServerBill(null));
      apiClient
        .get<{ upi_uri?: string }>(`/table-sessions/${openSess.id}/upi-qr/`)
        .then((res) => setUpiQrUri(res.data?.upi_uri || ""))
        .catch(() => setUpiQrUri(""));
    } else {
      setServerBill(null);
      setUpiQrUri("");
    }
  }, [activeTableId, sessions]);

  const activeTable = useMemo(
    () => tables.find((t) => t.id === activeTableId) || tables[0],
    [tables, activeTableId]
  );

  const zones = useMemo(() => {
    const set = new Set<string>();
    tables.forEach((t) => {
      if (t.area_name) set.add(t.area_name);
    });
    return ["All Zones", ...Array.from(set)];
  }, [tables]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    menuItems.forEach((m) => {
      if (m.category_name) set.add(m.category_name);
    });
    return ["All", ...Array.from(set)];
  }, [menuItems]);

  const getTableUiStatus = (t: TableItem) => {
    const hasReady = orders.some(
      (o) =>
        o.status === "READY" &&
        (o.table_label === t.label || o.table_session === activeSessionId)
    );
    if (hasReady) return "Food Ready";
    if (t.status === "AVAILABLE") return "Available";
    if (t.status === "RESERVED") return "Bill Pending";
    return "Occupied";
  };

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const uiStatus = getTableUiStatus(t);
      const matchesZone = selectedZone === "All Zones" || t.area_name === selectedZone;
      const matchesStatus = selectedStatus === "All" || uiStatus === selectedStatus;
      const matchesSearch =
        !tableSearch.trim() ||
        t.label.toLowerCase().includes(tableSearch.toLowerCase()) ||
        (t.area_name || "").toLowerCase().includes(tableSearch.toLowerCase());
      return matchesZone && matchesStatus && matchesSearch;
    });
  }, [tables, selectedZone, selectedStatus, tableSearch, orders]);

  const statusCounts: Record<string, number> = useMemo(() => {
    return {
      All: tables.length,
      Available: tables.filter((t) => getTableUiStatus(t) === "Available").length,
      Occupied: tables.filter((t) => getTableUiStatus(t) === "Occupied").length,
      "Food Ready": tables.filter((t) => getTableUiStatus(t) === "Food Ready").length,
      "Bill Pending": tables.filter((t) => getTableUiStatus(t) === "Bill Pending").length,
    };
  }, [tables, orders]);

  const handleTableTap = async (table: TableItem) => {
    if (table.status === "AVAILABLE") {
      if (teaFastMode) {
        try {
          const res = await apiClient.post<any>("/table-sessions/open/", {
            table_id: table.id,
            guest_count: 1,
          });
          setActiveTableId(table.id);
          setActiveSessionId(res.data.id);
          setOrderMode("Dine-In");
          await fetchData();
          setActiveTab("Order");
        } catch (err) {
          showToast(extractApiErrorMessage(err, "Could not open table"));
        }
        return;
      }
      setSeatModalTable(table);
      setModalGuests(Math.min(2, table.capacity || 2));
      setModalOrderType("Dine-In");
    } else {
      setActiveTableId(table.id);
      setActiveTab("Order");
    }
  };

  const confirmSeatTable = async () => {
    if (!seatModalTable) return;
    try {
      const res = await apiClient.post<any>("/table-sessions/open/", {
        table_id: seatModalTable.id,
        guest_count: modalGuests,
      });
      setActiveTableId(seatModalTable.id);
      setActiveSessionId(res.data.id);
      setOrderMode(modalOrderType === "Parcel" ? "Parcel" : "Dine-In");
      setSeatModalTable(null);
      await fetchData();
      setActiveTab("Order");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Could not seat table"));
    }
  };

  const handleQuickTeaToken = () => {
    setOrderMode("Parcel");
    setActiveTab("Order");
    showToast("Switched to Quick Token / Parcel Mode");
  };

  const filteredMenu = useMemo(() => {
    return menuItems.filter((item) => {
      if (availabilityMap[item.id] === false || !item.is_active) return false;
      const matchesVeg = !pureVegOnly || item.food_type === "VEG";
      const matchesCat = selectedCategory === "All" || item.category_name === selectedCategory;
      const matchesQuery =
        !menuSearch.trim() ||
        item.name.toLowerCase().includes(menuSearch.toLowerCase()) ||
        (item.description || "").toLowerCase().includes(menuSearch.toLowerCase());
      return matchesVeg && matchesCat && matchesQuery;
    });
  }, [menuItems, availabilityMap, pureVegOnly, selectedCategory, menuSearch]);

  const addToCart = (item: MenuItemData) => {
    setCart((prev) => {
      const existing = prev[item.id];
      return {
        ...prev,
        [item.id]: existing
          ? { ...existing, qty: existing.qty + 1 }
          : { item, qty: 1, spice: "Medium", sugar: "Regular", note: "" },
      };
    });
  };

  const updateCartQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      const existing = prev[itemId];
      if (!existing) return prev;
      const nextQty = existing.qty + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: { ...existing, qty: nextQty } };
    });
  };

  const openCustomization = (item: MenuItemData) => {
    const existing = cart[item.id];
    setCustomizingItem(item);
    setCustSpice(existing?.spice || "Medium");
    setCustSugar(existing?.sugar || "Regular");
    setCustNote(existing?.note || "");
  };

  const saveCustomization = () => {
    if (!customizingItem) return;
    setCart((prev) => {
      const existing = prev[customizingItem.id];
      return {
        ...prev,
        [customizingItem.id]: {
          item: customizingItem,
          qty: existing ? existing.qty : 1,
          spice: custSpice,
          sugar: custSugar,
          note: custNote,
        },
      };
    });
    setCustomizingItem(null);
  };

  const cartSummary = useMemo(() => {
    const entries = Object.values(cart);
    const totalQty = entries.reduce((sum: number, e: any) => sum + e.qty, 0);
    const totalPaise = entries.reduce((sum: number, e: any) => sum + e.item.base_price_paise * e.qty, 0);
    const names = entries.map((e: any) => e.item.name).join(", ");
    return { entries, totalQty, totalPaise, names };
  }, [cart]);

  const handleFireKOT = async () => {
    if (cartSummary.totalQty === 0) return;
    setSubmitting(true);
    try {
      let sessId = activeSessionId;
      if (orderMode === "Dine-In" && !sessId && activeTable) {
        const sRes = await apiClient.post<any>("/table-sessions/open/", {
          table_id: activeTable.id,
          guest_count: modalGuests || 2,
        });
        sessId = sRes.data.id;
        setActiveSessionId(sessId);
      }
      const isCounter = orderMode === "Parcel";
      const resolvedBranchId = activeBranchId || activeTenant?.branch_ids?.[0];
      await ordersApi.createOrder({
        ...(resolvedBranchId ? { branch_id: resolvedBranchId } : {}),
        table_session_id: isCounter ? null : sessId,
        token_number: null,
        order_workflow: isCounter ? "COUNTER_TOKEN" : "TABLE_SERVICE",
        notes: isCounter ? "[PARCEL]" : "",
        idempotency_key: generateClientOrderId(),
        items: cartSummary.entries.map((e: any) => ({
          menu_item_id: e.item.id,
          quantity: e.qty,
          course: "MAIN",
          is_fired: true,
          notes: [e.spice, e.note].filter(Boolean).join(" • "),
        })),
      });
      setCart({});
      await fetchData();
      triggerLiveSync({ type: "order.created" });
      setActiveTab("KOTs");
      showToast("Fired KOT to Kitchen!");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to fire KOT"));
    } finally {
      setSubmitting(false);
    }
  };

  const advanceKotStatus = async (ord: any) => {
    try {
      if (ord.status === "READY") {
        await apiClient.post(`/orders/${ord.id}/serve/`);
        showToast("Confirmed Served!");
      } else {
        const nextStatus = ord.status === "PLACED" ? "PREPARING" : "READY";
        await apiClient.post(`/orders/${ord.id}/status/`, { status: nextStatus });
        showToast(`Order marked ${nextStatus}`);
      }
      await fetchData();
      triggerLiveSync({ type: "order.updated" });
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Could not update order"));
    }
  };

  const billItems = serverBill?.items || [];
  const subtotalPaise = serverBill?.subtotal_paise || 0;
  const taxPaise = serverBill?.tax_paise || 0;
  const discountPaise = loyaltyDiscount ? Math.round(subtotalPaise * 0.1) : 0;
  const grandTotalPaise = Math.max(0, (serverBill?.total_paise || 0) - discountPaise);
  const payableNowPaise =
    splitMode === "Equal Split"
      ? Math.ceil(grandTotalPaise / Math.max(1, splitGuests))
      : grandTotalPaise;

  const handleSettleTable = async () => {
    if (!activeSessionId || grandTotalPaise === 0) return;
    try {
      const pm =
        paymentMethod === "UPI QR" ? "UPI" : paymentMethod === "Card" ? "CARD" : "CASH";
      await ordersApi.settleBill(activeSessionId, {
        payment_method: pm,
        amount_tendered_paise: grandTotalPaise,
        discount_paise: discountPaise,
      });
      await fetchData();
      triggerLiveSync({ type: "order.settled" });
      showToast(`Settled ${formatRupees(grandTotalPaise)} • ${activeTable?.label || "Table"} Freed`);
      setActiveTab("Tables");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Settlement failed"));
    }
  };

  const bgCanvas = darkMode ? "bg-[#071426] text-slate-100" : "bg-[#F8FAFC] text-[#0B1F3B]";
  const cardSurface = darkMode
    ? "bg-[#0B1F3B] border-[#1E3A5F] text-slate-100"
    : "bg-white border-[#E2E8F0] text-[#0B1F3B]";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const pillInactive = darkMode
    ? "bg-[#0B1F3B] border-[#1E3A5F] text-slate-300 hover:border-[#FF6A00]"
    : "bg-white border-[#E2E8F0] text-slate-700 hover:border-[#FF6A00]";

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== "COMPLETED" && o.status !== "CANCELLED"),
    [orders]
  );
  const readyKotCount = useMemo(
    () => activeOrders.filter((o) => o.status === "READY").length,
    [activeOrders]
  );
  const servedCount = useMemo(
    () => orders.filter((o) => o.status === "SERVED" || o.status === "COMPLETED").length,
    [orders]
  );

  const staffName = user?.full_name || user?.email || "Staff";
  const staffInitials = staffName.slice(0, 2).toUpperCase();

  return (
    <div className={`min-h-screen w-full ${bgCanvas} flex flex-col justify-between relative select-none`}>
      {toastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-[#0B1F3B] text-white border border-[#FF6A00] px-4 py-2.5 rounded-full shadow-xl flex items-center gap-2 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 text-[#0F9D58]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* SCREEN 1: TABLES */}
      {activeTab === "Tables" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 pt-4 pb-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-extrabold tracking-tight">ServeMyFood</span>
                  <span className="w-2 h-2 rounded-full bg-[#FF6A00]" />
                </div>
                <div className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-0.5 rounded-full bg-[#1E3A5F]/70 text-[11px] text-slate-200">
                  <Users className="w-3 h-3 text-[#FF6A00]" />
                  <span>{staffName} • {activeRole || "WAITER"}</span>
                </div>
              </div>

              <button
                onClick={handleQuickTeaToken}
                className="bg-[#FF6A00] hover:bg-[#e55f00] text-white text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-md flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Tea / Parcel Token</span>
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Search table or zone..."
                className="w-full bg-[#071426] border border-[#1E3A5F] rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#FF6A00]"
              />
            </div>
          </header>

          <div className={`px-4 py-3 border-b ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} flex gap-2 overflow-x-auto no-scrollbar`}>
            {zones.map((zone) => (
              <button
                key={zone}
                onClick={() => setSelectedZone(zone)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border ${
                  selectedZone === zone ? "bg-[#FF6A00] border-[#FF6A00] text-white shadow-sm" : pillInactive
                }`}
              >
                {zone}
              </button>
            ))}
          </div>

          <div className="px-4 pt-3 pb-2 flex gap-2 overflow-x-auto no-scrollbar">
            {[
              { id: "All", dot: null },
              { id: "Available", dot: "bg-[#0F9D58]" },
              { id: "Occupied", dot: "bg-[#FF6A00]" },
              { id: "Food Ready", dot: "bg-amber-400" },
              { id: "Bill Pending", dot: "bg-rose-500" },
            ].map((st) => (
              <button
                key={st.id}
                onClick={() => setSelectedStatus(st.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap border flex items-center gap-1.5 ${
                  selectedStatus === st.id ? "bg-[#0B1F3B] border-[#FF6A00] text-white" : pillInactive
                }`}
              >
                {st.dot && <span className={`w-2 h-2 rounded-full ${st.dot}`} />}
                <span>{st.id} ({statusCounts[st.id]})</span>
              </button>
            ))}
          </div>

          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {filteredTables.map((table) => {
              const uiStatus = getTableUiStatus(table);
              const isOccupied = uiStatus === "Occupied";
              const isReady = uiStatus === "Food Ready";
              const isBillPending = uiStatus === "Bill Pending";

              let badgeClasses = "bg-[#0F9D58]/15 text-[#0F9D58] border-[#0F9D58]/40";
              if (isOccupied) badgeClasses = "bg-[#FF6A00]/15 text-[#FF6A00] border-[#FF6A00]/40";
              else if (isReady) badgeClasses = "bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-400";
              else if (isBillPending) badgeClasses = "bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-400/50";

              return (
                <button
                  key={table.id}
                  onClick={() => handleTableTap(table)}
                  className={`text-left rounded-2xl border p-3.5 hover:border-[#FF6A00] active:scale-[0.98] shadow-sm flex flex-col justify-between ${cardSurface} ${
                    activeTable?.id === table.id ? "ring-2 ring-[#FF6A00]/50" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-base font-extrabold tracking-tight tabular-nums">{table.label}</span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${badgeClasses}`}>
                        {uiStatus}
                      </span>
                    </div>
                    <div className={`mt-1.5 flex items-center justify-between text-[11px] ${subtleText}`}>
                      <span>{table.area_name || "Floor"}</span>
                      <span className="flex items-center gap-1 tabular-nums">
                        <Users className="w-3 h-3" />
                        {table.capacity || 4} seats
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SCREEN 2: ORDER */}
      {activeTab === "Order" && (
        <div className="flex-1 flex flex-col overflow-hidden pb-20">
          <header className="bg-[#0B1F3B] text-white px-4 py-3.5 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base">ServeMyFood</span>
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF6A00]" />
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#1E3A5F] text-[11px] font-semibold text-slate-200">
                {staffName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1E3A5F]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF6A00]" />
                <span className="text-sm font-bold">
                  {orderMode === "Dine-In" ? `Table ${activeTable?.label || ""}` : "Parcel / Token"}
                </span>
              </div>
              <button
                onClick={() => setOrderMode(orderMode === "Dine-In" ? "Parcel" : "Dine-In")}
                className="px-3 py-1 rounded-full bg-[#1E3A5F] hover:bg-[#FF6A00] text-xs font-semibold flex items-center gap-1.5"
              >
                <UtensilsCrossed className="w-3 h-3 text-[#FF6A00]" />
                <span>{orderMode}</span>
              </button>
            </div>
          </header>

          <div className="px-4 pt-3 pb-2 flex items-center gap-2.5 shrink-0">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Search dishes, drinks, tea..."
                className={`w-full border rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-[#FF6A00] ${cardSurface}`}
              />
            </div>
            <button
              onClick={() => setPureVegOnly(!pureVegOnly)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 shrink-0 ${cardSurface}`}
            >
              <span className="w-3.5 h-3.5 border-2 border-[#0F9D58] rounded-sm flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-[#0F9D58]" />
              </span>
              <span>Pure Veg</span>
              <span
                className={`w-8 h-4.5 rounded-full p-0.5 flex items-center ${
                  pureVegOnly ? "bg-[#0F9D58] justify-end" : "bg-slate-400 justify-start"
                }`}
              >
                <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
              </span>
            </button>
          </div>

          <div className={`px-4 py-2 border-b ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} flex gap-2 overflow-x-auto no-scrollbar shrink-0`}>
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                  selectedCategory === cat ? "bg-[#FF6A00] border-[#FF6A00] text-white shadow-sm" : pillInactive
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 pb-28 grid grid-cols-1 md:grid-cols-2 gap-3 content-start">
            {filteredMenu.map((item) => {
              const inCart = cart[item.id];
              const isVeg = item.food_type !== "NON_VEG";
              return (
                <div key={item.id} className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 shadow-sm ${cardSurface}`}>
                  <div onClick={() => openCustomization(item)} className="flex-1 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <span className={`w-4 h-4 border-2 rounded-sm flex items-center justify-center shrink-0 ${isVeg ? "border-[#0F9D58]" : "border-rose-600"}`}>
                        <span className={`w-2 h-2 rounded-full ${isVeg ? "bg-[#0F9D58]" : "bg-rose-600"}`} />
                      </span>
                      <h3 className="text-sm font-bold leading-snug">{item.name}</h3>
                    </div>
                    {item.description && <p className={`text-xs mt-1 line-clamp-1 ${subtleText}`}>{item.description}</p>}
                    <div className="mt-2 flex items-center gap-3 text-xs font-bold tabular-nums">
                      <span>{formatRupees(item.base_price_paise)}</span>
                      <span className={`flex items-center gap-1 font-medium ${subtleText}`}>
                        <Timer className="w-3 h-3" />
                        {item.prep_time_minutes || 10} min
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {inCart ? (
                      <div className="flex items-center rounded-xl overflow-hidden border border-[#FF6A00]">
                        <button onClick={() => updateCartQty(item.id, -1)} className="w-8 h-8 bg-[#FF6A00] text-white flex items-center justify-center">
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-xs font-extrabold tabular-nums">{inCart.qty}</span>
                        <button onClick={() => updateCartQty(item.id, 1)} className="w-8 h-8 bg-[#FF6A00] text-white flex items-center justify-center">
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => addToCart(item)}
                        className="px-4 py-2 rounded-xl border border-[#FF6A00] text-[#FF6A00] hover:bg-[#FF6A00] hover:text-white text-xs font-bold flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {cartSummary.totalQty > 0 && (
            <div className={`border-t px-4 py-3 flex items-center justify-between gap-3 ${darkMode ? "bg-[#0B1F3B] border-[#1E3A5F]" : "bg-white border-[#E2E8F0]"}`}>
              <div className="min-w-0">
                <div className="text-sm font-extrabold tabular-nums">
                  {cartSummary.totalQty} {cartSummary.totalQty === 1 ? "Item" : "Items"} • {formatRupees(cartSummary.totalPaise)}
                </div>
                <div className={`text-[11px] truncate ${subtleText}`}>{cartSummary.names}</div>
              </div>
              <button
                disabled={submitting}
                onClick={handleFireKOT}
                className="bg-[#FF6A00] hover:bg-[#e55f00] text-white text-xs font-extrabold px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 shrink-0"
              >
                <BellRing className="w-4 h-4" />
                <span>{submitting ? "Firing..." : "Fire KOT to Kitchen"}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* SCREEN 3: KOTS */}
      {activeTab === "KOTs" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 py-4 flex items-center justify-between">
            <div>
              <h1 className="text-lg font-extrabold tracking-tight">Live KOT Tracker</h1>
              <p className="text-xs text-slate-300 mt-0.5">{staffName} • {activeOrders.length} Active Tickets</p>
            </div>
            <button onClick={() => setActiveTab("Order")} className="px-3 py-1.5 rounded-xl bg-[#FF6A00] text-xs font-bold flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" />
              <span>New KOT</span>
            </button>
          </header>

          <div className="px-4 pt-3 pb-2 grid grid-cols-4 gap-2">
            {[
              { label: "Queued", count: activeOrders.filter((o) => o.status === "PLACED").length, pill: "bg-blue-500/15 text-blue-600 dark:text-blue-300" },
              { label: "Preparing", count: activeOrders.filter((o) => o.status === "PREPARING").length, pill: "bg-amber-500/20 text-amber-700 dark:text-amber-300" },
              { label: "Ready", count: readyKotCount, pill: "bg-[#0F9D58] text-white" },
              { label: "Served", count: servedCount, pill: darkMode ? "bg-[#1E3A5F] text-slate-200" : "bg-slate-200 text-slate-800" },
            ].map((stat) => (
              <div key={stat.label} className={`rounded-2xl border p-2.5 text-center ${cardSurface}`}>
                <div className={`text-[11px] font-semibold ${subtleText}`}>{stat.label}</div>
                <div className={`mt-1 inline-block px-3 py-0.5 rounded-full text-sm font-extrabold tabular-nums ${stat.pill}`}>
                  {stat.count}
                </div>
              </div>
            ))}
          </div>

          <div className={`px-4 py-2 border-b ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} flex gap-4 text-xs font-bold overflow-x-auto`}>
            {zones.map((z) => (
              <button
                key={z}
                onClick={() => setKotZoneFilter(z)}
                className={`pb-1.5 whitespace-nowrap border-b-2 ${
                  kotZoneFilter === z ? "border-[#FF6A00] text-[#FF6A00]" : `border-transparent ${subtleText}`
                }`}
              >
                {z}
              </button>
            ))}
          </div>

          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {activeOrders.map((ord) => {
              const isReady = ord.status === "READY";
              const isPreparing = ord.status === "PREPARING";
              return (
                <div key={ord.id} className={`rounded-2xl border p-4 shadow-sm flex flex-col justify-between ${cardSurface}`}>
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-base font-extrabold tracking-tight">
                          #{ord.order_number} • {ord.token_number ? `Token #${ord.token_number}` : ord.table_label || "Table"}
                        </div>
                        <div className={`text-xs mt-0.5 ${subtleText}`}>{ord.status}</div>
                      </div>
                    </div>
                    <div className={`my-3 border-t border-dashed ${darkMode ? "border-[#1E3A5F]" : "border-slate-200"}`} />
                    <ul className="space-y-2 text-sm">
                      {(ord.items || []).map((item: any, idx: number) => (
                        <li key={idx}>
                          <div className="font-semibold">• {item.quantity} × {item.item_name}</div>
                          {item.notes && (
                            <div className="mt-1 ml-3 inline-block px-2.5 py-0.5 rounded-md bg-amber-500/20 text-amber-800 dark:text-amber-200 text-xs font-semibold">
                              {item.notes}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    onClick={() => advanceKotStatus(ord)}
                    className={`mt-4 w-full py-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 ${
                      isReady
                        ? "bg-[#0F9D58] text-white shadow-md"
                        : isPreparing
                        ? "bg-[#FF6A00] text-white shadow-md"
                        : "bg-[#0B1F3B] text-white border border-[#1E3A5F]"
                    }`}
                  >
                    {isReady ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirm Served</span>
                      </>
                    ) : isPreparing ? (
                      <>
                        <ChefHat className="w-4 h-4" />
                        <span>Mark Ready</span>
                      </>
                    ) : (
                      <>
                        <Flame className="w-4 h-4 text-[#FF6A00]" />
                        <span>Start Preparing</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SCREEN 4: BILL */}
      {activeTab === "Bill" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button onClick={() => setActiveTab("Tables")} className="p-1.5 rounded-lg hover:bg-[#1E3A5F]">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-base font-extrabold leading-tight">Bill • {activeTable?.label || "Table"}</h1>
                <p className="text-[11px] text-slate-300">{orderMode}</p>
              </div>
            </div>
            <button onClick={() => showToast("Bill ready")} className="p-2 rounded-xl bg-[#1E3A5F] hover:bg-[#FF6A00]">
              <Share2 className="w-4 h-4" />
            </button>
          </header>

          <div className="px-4 pt-3">
            <div className={`p-1 rounded-xl border grid grid-cols-2 gap-1 ${cardSurface}`}>
              {["Full Bill", "Equal Split"].map((mode) => (
                <button
                  key={mode}
                  onClick={() => setSplitMode(mode)}
                  className={`py-2 rounded-lg text-xs font-bold ${
                    splitMode === mode ? "bg-[#FF6A00] text-white shadow-sm" : subtleText
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {splitMode === "Equal Split" && (
            <div className="px-4 pt-3">
              <div className={`rounded-2xl border p-3 flex items-center justify-between ${cardSurface}`}>
                <div>
                  <div className="text-xs font-bold">Split Equally Between Guests</div>
                  <div className="text-[11px] text-[#FF6A00] font-bold mt-0.5 tabular-nums">{formatRupees(payableNowPaise)} per person</div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setSplitGuests(Math.max(2, splitGuests - 1))} className="w-8 h-8 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Minus className="w-3.5 h-3.5" /></button>
                  <span className="w-6 text-center text-sm font-extrabold tabular-nums">{splitGuests}</span>
                  <button onClick={() => setSplitGuests(splitGuests + 1)} className="w-8 h-8 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            </div>
          )}

          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className={`rounded-2xl border p-4 shadow-sm ${cardSurface}`}>
              <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-300 dark:border-[#1E3A5F]">
                <span className="text-sm font-extrabold">Order Summary</span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#0B1F3B] text-white">ServeMyFood</span>
              </div>
              <div className="py-3 space-y-3">
                {billItems.length === 0 ? (
                  <p className={`text-xs text-center py-4 ${subtleText}`}>No active bill for this table yet.</p>
                ) : (
                  billItems.map((item: any, idx: number) => (
                    <div key={idx} className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold">
                        <span className="tabular-nums">{item.quantity}x</span> {item.item_name}
                      </div>
                      <div className="text-xs font-bold tabular-nums">{formatRupees(item.subtotal_paise || 0)}</div>
                    </div>
                  ))
                )}
              </div>
              <div className={`pt-3 border-t ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} space-y-2 text-xs`}>
                <div className={`flex justify-between ${subtleText} tabular-nums`}>
                  <span>Subtotal</span>
                  <span>{formatRupees(subtotalPaise)}</span>
                </div>
                <div className={`flex justify-between ${subtleText} tabular-nums`}>
                  <span>Tax (CGST + SGST)</span>
                  <span>{formatRupees(taxPaise)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <button onClick={() => setLoyaltyDiscount(!loyaltyDiscount)} className="flex items-center gap-1.5 font-semibold text-[#FF6A00] hover:underline">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Discount (10% Loyalty)</span>
                  </button>
                  <span className="font-bold text-[#0F9D58] tabular-nums">-{formatRupees(discountPaise)}</span>
                </div>
                <div className="pt-2.5 border-t border-dashed border-slate-300 dark:border-[#1E3A5F] flex items-center justify-between text-base font-extrabold tabular-nums">
                  <span>Grand Total</span>
                  <span>{formatRupees(grandTotalPaise)}</span>
                </div>
              </div>
            </div>

            <div className={`rounded-2xl border p-4 shadow-sm flex flex-col justify-between ${cardSurface}`}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold tabular-nums">Scan BharatUPI to Pay {formatRupees(payableNowPaise)}</span>
                <span className="px-2 py-0.5 rounded-md border border-[#E2E8F0] dark:border-[#1E3A5F] text-[10px] font-bold">BharatUPI</span>
              </div>
              <div className="my-4 flex flex-col items-center">
                <div className="p-3 bg-white rounded-2xl border-2 border-[#0B1F3B] shadow-inner relative">
                  <QrCode className="w-32 h-32 text-[#0B1F3B]" strokeWidth={1.75} />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="px-1.5 py-0.5 rounded bg-[#FF6A00] text-white text-[9px] font-extrabold shadow">ServeMyFood</div>
                  </div>
                </div>
                <p className={`text-[11px] mt-2 ${subtleText}`}>{upiQrUri ? "UPI Ready • Scan with any UPI app" : "Scan using BHIM, GPay, PhonePe, Paytm"}</p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: "UPI QR", icon: QrCode },
                  { id: "Cash", icon: Banknote },
                  { id: "Card", icon: CreditCard },
                ].map((pm) => {
                  const Icon = pm.icon;
                  return (
                    <button
                      key={pm.id}
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        paymentMethod === pm.id ? "border-[#FF6A00] bg-[#FF6A00]/10 text-[#FF6A00]" : pillInactive
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{pm.id}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {!isWaiter && billItems.length > 0 && (
            <div className="px-4 pb-4">
              <button onClick={handleSettleTable} className="w-full py-3.5 rounded-xl bg-[#0F9D58] text-white text-sm font-extrabold shadow-lg flex items-center justify-center gap-2">
                <CheckCircle2 className="w-5 h-5" />
                <span>Settle & Free Table</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* SCREEN 5: SHIFT */}
      {activeTab === "Shift" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 py-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-extrabold">
              <UtensilsCrossed className="w-4 h-4 text-[#FF6A00]" />
              <span>ServeMyFood • Waiter POS</span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#1E3A5F]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#FF6A00] flex items-center justify-center font-extrabold text-sm">{staffInitials}</div>
                <div>
                  <div className="text-sm font-extrabold">{staffName}</div>
                  <div className="text-[11px] text-slate-300">{activeRole || "WAITER"} • {activeTenant?.tenant_name || "ServeMyFood"}</div>
                </div>
              </div>
              <span className="text-xs font-semibold text-slate-300 tabular-nums">Active Shift</span>
            </div>
          </header>

          <div className="p-4">
            <div className="grid grid-cols-2 gap-3 mb-5">
              <div className={`rounded-2xl border p-3.5 ${cardSurface}`}>
                <div className={`text-xs font-semibold flex items-center gap-1.5 ${subtleText}`}><LayoutGrid className="w-3.5 h-3.5" /><span>Open Tables</span></div>
                <div className="text-2xl font-extrabold mt-1 tabular-nums">{tables.filter((t) => t.status !== "AVAILABLE").length}</div>
              </div>
              <div className={`rounded-2xl border p-3.5 ${cardSurface}`}>
                <div className={`text-xs font-semibold flex items-center gap-1.5 ${subtleText}`}><Banknote className="w-3.5 h-3.5" /><span>Orders Served</span></div>
                <div className="text-2xl font-extrabold text-[#0F9D58] mt-1 tabular-nums">{servedCount}</div>
              </div>
            </div>

            <h2 className="text-sm font-extrabold mb-3">Shift Settings & Preferences</h2>
            <div className={`rounded-2xl border divide-y ${darkMode ? "divide-[#1E3A5F]" : "divide-[#E2E8F0]"} ${cardSurface}`}>
              {[
                { icon: Coffee, title: "Tea Counter / Parcel Fast Mode", sub: "One-tap direct order without table allocation", value: teaFastMode, toggle: () => setTeaFastMode(!teaFastMode) },
                { icon: Volume2, title: "Food Ready Sound Alerts", sub: "Chime when kitchen marks order as ready", value: soundAlerts, toggle: () => setSoundAlerts(!soundAlerts) },
                { icon: Moon, title: "Dark Mode", sub: "Switch interface to deep navy (#071426) theme", value: darkMode, toggle: () => setDarkMode(!darkMode) },
                { icon: Printer, title: "Auto-Print KOT on Fire", sub: "Print to kitchen thermal printer automatically", value: autoPrintKot, toggle: () => setAutoPrintKot(!autoPrintKot) },
              ].map((setting) => {
                const Icon = setting.icon;
                return (
                  <div key={setting.title} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#FF6A00]/10 text-[#FF6A00] flex items-center justify-center shrink-0"><Icon className="w-4 h-4" /></div>
                      <div>
                        <div className="text-xs font-bold">{setting.title}</div>
                        <div className={`text-[11px] ${subtleText}`}>{setting.sub}</div>
                      </div>
                    </div>
                    <button onClick={setting.toggle} className={`w-11 h-6 rounded-full p-0.5 flex items-center shrink-0 ${setting.value ? "bg-[#FF6A00] justify-end" : "bg-slate-400 justify-start"}`}>
                      <span className="w-5 h-5 rounded-full bg-white shadow" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Persistent Bottom Navigation */}
      <nav className={`fixed bottom-0 inset-x-0 border-t px-2 py-2 grid grid-cols-5 gap-1 z-30 ${darkMode ? "bg-[#0B1F3B] border-[#1E3A5F]" : "bg-white border-[#E2E8F0]"}`}>
        {[
          { id: "Tables", label: "Tables", icon: LayoutGrid },
          { id: "Order", label: "Order", icon: UtensilsCrossed },
          { id: "KOTs", label: "KOTs", icon: ClipboardList, badge: readyKotCount },
          { id: "Bill", label: "Bill", icon: Receipt },
          { id: "Shift", label: "Shift", icon: Clock },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl ${active ? "text-[#FF6A00]" : subtleText}`}>
              <div className="relative">
                <Icon className="w-5 h-5" />
                {(tab.badge ?? 0) > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 px-1.5 py-0.2 rounded-full bg-[#FF6A00] text-white text-[9px] font-extrabold tabular-nums">{tab.badge}</span>
                )}
              </div>
              <span className="text-[11px] font-bold mt-1">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Seat Modal */}
      {seatModalTable && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl border p-5 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">Open {seatModalTable.label}</h3>
                <p className={`text-xs ${subtleText}`}>Select guest count & order mode</p>
              </div>
              <button onClick={() => setSeatModalTable(null)} className="p-1.5 rounded-full"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-2">Order Mode</label>
              <div className="grid grid-cols-2 gap-2">
                {["Dine-In", "Parcel"].map((mode) => (
                  <button key={mode} onClick={() => setModalOrderType(mode)} className={`py-2 px-2 rounded-xl border text-[11px] font-bold ${modalOrderType === mode ? "bg-[#FF6A00] border-[#FF6A00] text-white" : pillInactive}`}>
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-2">Number of Guests</label>
              <div className="flex items-center justify-between p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F]">
                <button onClick={() => setModalGuests(Math.max(1, modalGuests - 1))} className="w-9 h-9 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Minus className="w-4 h-4" /></button>
                <span className="text-lg font-extrabold tabular-nums">{modalGuests} Guests</span>
                <button onClick={() => setModalGuests(modalGuests + 1)} className="w-9 h-9 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Plus className="w-4 h-4" /></button>
              </div>
            </div>
            <button onClick={confirmSeatTable} className="mt-5 w-full py-3.5 rounded-xl bg-[#0F9D58] text-white text-xs font-extrabold shadow-lg">
              Start Order for {seatModalTable.label}
            </button>
          </div>
        </div>
      )}

      {/* Customization Modal */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl border p-5 shadow-2xl ${cardSurface}`}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-extrabold">{customizingItem.name}</h3>
                <p className={`text-xs ${subtleText}`}>Base Price: {formatRupees(customizingItem.base_price_paise)}</p>
              </div>
              <button onClick={() => setCustomizingItem(null)} className="p-1.5 rounded-full"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-2">Spice / Sugar Level</label>
              <div className="grid grid-cols-3 gap-2">
                {["Mild", "Medium", "Spicy"].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setCustSpice(lvl)}
                    className={`py-2 rounded-xl border text-xs font-bold ${custSpice === lvl ? "bg-[#FF6A00] border-[#FF6A00] text-white" : pillInactive}`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-1.5">Chef / Kitchen Note</label>
              <input type="text" value={custNote} onChange={(e) => setCustNote(e.target.value)} placeholder="e.g., Less spicy, extra chutney..." className={`w-full border rounded-xl px-3 py-2 text-xs ${cardSurface}`} />
            </div>
            <button onClick={saveCustomization} className="mt-5 w-full py-3 rounded-xl bg-[#FF6A00] text-white text-xs font-extrabold shadow-lg flex items-center justify-center gap-1.5">
              <Check className="w-4 h-4" />
              <span>Apply & Add to Order</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
