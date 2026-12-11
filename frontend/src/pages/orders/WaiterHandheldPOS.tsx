import React, { useEffect, useMemo, useState } from "react";
import {
  LayoutGrid,
  UtensilsCrossed,
  Flame,
  ReceiptIndianRupee,
  UserCheck,
  Search,
  Plus,
  Minus,
  Bell,
  CheckCircle2,
  Users,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  ChevronRight,
  SlidersHorizontal,
  X,
  Send,
  Coffee,
  Award,
  Volume2,
  Zap,
} from "lucide-react";
import { apiClient, extractApiErrorMessage } from "../../api/client";
import { ordersApi, BillCalculation } from "../../api/orders";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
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
  category_name?: string;
  base_price_paise: number;
  food_type?: string;
  is_active: boolean;
  prep_time_minutes?: number;
}

interface CartItem {
  uid: string;
  menu_item_id: string;
  name: string;
  unit_price_paise: number;
  quantity: number;
  spice: string;
  notes: string;
}

export const WaiterHandheldPOS: React.FC = () => {
  const { user, activeTenant, activeBranchId, activeRole } = useAuth();
  const { theme, setTheme } = useTheme();
  const darkMode = theme === "dark";
  const toggleTheme = () => setTheme(darkMode ? "light" : "dark");
  const isWaiter = activeRole === "WAITER";

  const [activeTab, setActiveTab] = useState<"tables" | "menu" | "kot" | "billing" | "shift">("tables");
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [toast, setToast] = useState<{ message: string; type: "success" | "info" | "warning" } | null>(
    null
  );

  // Live API Data
  const [tables, setTables] = useState<TableItem[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemData[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [orders, setOrders] = useState<any[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string>("");
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [serverBill, setServerBill] = useState<BillCalculation | null>(null);

  // Filters & Modals
  const [zoneFilter, setZoneFilter] = useState<string>("All Zones");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [tableSearch, setTableSearch] = useState<string>("");
  const [seatingModalTable, setSeatingModalTable] = useState<TableItem | null>(null);
  const [seatingGuests, setSeatingGuests] = useState<number>(2);
  const [orderMode, setOrderMode] = useState<"Dine-In" | "Parcel" | "Token">("Dine-In");

  // Menu & Cart
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [vegOnly, setVegOnly] = useState<boolean>(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartDrawerOpen, setCartDrawerOpen] = useState<boolean>(false);
  const [customizingItem, setCustomizingItem] = useState<MenuItemData | null>(null);
  const [customConfig, setCustomConfig] = useState({ spice: "Medium", notes: "", qty: 1 });
  const [submitting, setSubmitting] = useState<boolean>(false);

  // KOT & Billing
  const [kotFilter, setKotFilter] = useState<string>("all");
  const [applyDiscount] = useState<boolean>(false);
  const [splitMode, setSplitMode] = useState<"none" | "equal" | "item">("none");
  const [splitWays] = useState<number>(2);
  const [paymentMethod] = useState<"upi" | "cash" | "card">("upi");
  const [qrModalOpen, setQrModalOpen] = useState<boolean>(false);
  const [upiQrUri, setUpiQrUri] = useState<string>("");
  const [paymentSuccessModal, setPaymentSuccessModal] = useState<{
    tableName: string;
    amountPaise: number;
    method: string;
  } | null>(null);

  // Preferences
  const [fastTeaMode, setFastTeaMode] = useState<boolean>(false);
  const [soundAlerts, setSoundAlerts] = useState<boolean>(true);

  const showToast = (message: string, type: "success" | "info" | "warning" = "success") => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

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

      if (!selectedTableId && tblList.length > 0) {
        setSelectedTableId(tblList[0].id);
      }
      setIsOnline(true);
    } catch {
      setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchId]);

  useLiveSync(() => {
    fetchData();
  });

  // Sync active session & bill when table changes
  useEffect(() => {
    const openSess = sessions.find((s: any) => {
      const tid = typeof s.table === "object" ? s.table?.id : s.table;
      return tid === selectedTableId && s.status === "OPEN";
    });
    setSelectedSessionId(openSess?.id || null);
    if (openSess?.id) {
      ordersApi
        .getSessionBill(openSess.id)
        .then((res) => setServerBill(res.data))
        .catch(() => setServerBill(null));
    } else {
      setServerBill(null);
    }
  }, [selectedTableId, sessions]);

  const currentTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) || tables[0],
    [tables, selectedTableId]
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

  const readyKotsCount = useMemo(
    () => orders.filter((o) => o.status === "READY").length,
    [orders]
  );

  const activeTablesCount = useMemo(
    () => tables.filter((t) => t.status !== "AVAILABLE").length,
    [tables]
  );

  const handleSelectTable = async (table: TableItem, target: "menu" | "billing" = "menu") => {
    if (table.status === "AVAILABLE" && target === "menu") {
      if (fastTeaMode) {
        try {
          const res = await apiClient.post<any>("/table-sessions/open/", {
            table_id: table.id,
            guest_count: 1,
          });
          setSelectedTableId(table.id);
          setSelectedSessionId(res.data.id);
          setOrderMode("Token");
          await fetchData();
          setActiveTab("menu");
          showToast(`Fast Token opened on ${table.label}`, "info");
        } catch (err) {
          showToast(extractApiErrorMessage(err, "Could not open table"), "warning");
        }
        return;
      }
      setSeatingModalTable(table);
      setSeatingGuests(Math.min(2, table.capacity || 2));
      return;
    }
    setSelectedTableId(table.id);
    setActiveTab(target);
  };

  const confirmSeatingTable = async () => {
    if (!seatingModalTable) return;
    try {
      const res = await apiClient.post<any>("/table-sessions/open/", {
        table_id: seatingModalTable.id,
        guest_count: seatingGuests,
      });
      setSelectedTableId(seatingModalTable.id);
      setSelectedSessionId(res.data.id);
      showToast(`${seatingModalTable.label} (${orderMode}) opened`, "info");
      setSeatingModalTable(null);
      await fetchData();
      setActiveTab("menu");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Could not open table"), "warning");
    }
  };

  const quickAddToCart = (item: MenuItemData) => {
    setCart((prev) => {
      const idx = prev.findIndex(
        (c) => c.menu_item_id === item.id && c.spice === "Medium" && !c.notes
      );
      if (idx > -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          uid: `${item.id}-${Date.now()}`,
          menu_item_id: item.id,
          name: item.name,
          unit_price_paise: item.base_price_paise,
          quantity: 1,
          spice: "Medium",
          notes: "",
        },
      ];
    });
    showToast(`Added ${item.name} to pending KOT`, "success");
  };

  const confirmCustomItem = () => {
    if (!customizingItem) return;
    const noteStr = [customConfig.spice, customConfig.notes.trim()].filter(Boolean).join(" • ");
    setCart((prev) => [
      ...prev,
      {
        uid: `${customizingItem.id}-${Date.now()}`,
        menu_item_id: customizingItem.id,
        name: customizingItem.name,
        unit_price_paise: customizingItem.base_price_paise,
        quantity: customConfig.qty,
        spice: customConfig.spice,
        notes: noteStr,
      },
    ]);
    showToast(`Added ${customizingItem.name}`, "success");
    setCustomizingItem(null);
  };

  const updateCartQty = (uid: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.uid === uid ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  };

  const fireKOT = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    try {
      let sessId = selectedSessionId;
      if (orderMode === "Dine-In" && !sessId && currentTable) {
        const sRes = await apiClient.post<any>("/table-sessions/open/", {
          table_id: currentTable.id,
          guest_count: seatingGuests || 2,
        });
        sessId = sRes.data.id;
        setSelectedSessionId(sessId);
      }
      const isCounter = orderMode !== "Dine-In";
      const resolvedBranchId = activeBranchId || activeTenant?.branch_ids?.[0];
      await ordersApi.createOrder({
        ...(resolvedBranchId ? { branch_id: resolvedBranchId } : {}),
        table_session_id: isCounter ? null : sessId,
        token_number: null,
        order_workflow: isCounter ? "COUNTER_TOKEN" : "TABLE_SERVICE",
        notes: orderMode === "Parcel" ? "[PARCEL]" : "",
        idempotency_key: generateClientOrderId(),
        items: cart.map((c) => ({
          menu_item_id: c.menu_item_id,
          quantity: c.quantity,
          course: "MAIN",
          is_fired: true,
          notes: c.notes,
        })),
      });
      setCart([]);
      setCartDrawerOpen(false);
      await fetchData();
      triggerLiveSync({ type: "order.created" });
      showToast(`KOT fired to Kitchen!`, "success");
      setActiveTab("kot");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to fire KOT"), "warning");
    } finally {
      setSubmitting(false);
    }
  };

  const markOrderServed = async (orderId: string) => {
    try {
      await apiClient.post(`/orders/${orderId}/serve/`);
      await fetchData();
      triggerLiveSync({ type: "order.updated" });
      showToast("Marked Served to Table!", "success");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Could not mark served"), "warning");
    }
  };

  const handleOpenUpiQr = async () => {
    if (!selectedSessionId) return;
    try {
      const res = await apiClient.get<{ upi_uri?: string }>(
        `/table-sessions/${selectedSessionId}/upi-qr/`
      );
      setUpiQrUri(res.data.upi_uri || "");
      setQrModalOpen(true);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "UPI QR not configured"), "warning");
    }
  };

  const handleSettleAndFreeTable = async () => {
    if (!selectedSessionId || !serverBill) return;
    try {
      const totalPaise = serverBill.total_paise || 0;
      await ordersApi.settleBill(selectedSessionId, {
        payment_method: paymentMethod.toUpperCase() as "CASH" | "UPI" | "CARD",
        amount_tendered_paise: totalPaise,
        discount_paise: applyDiscount ? Math.round((serverBill.subtotal_paise || 0) * 0.1) : 0,
      });
      setQrModalOpen(false);
      setPaymentSuccessModal({
        tableName: currentTable?.label || "Table",
        amountPaise: totalPaise,
        method: paymentMethod.toUpperCase(),
      });
      await fetchData();
      triggerLiveSync({ type: "order.settled" });
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Settlement failed"), "warning");
    }
  };

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const matchZone = zoneFilter === "All Zones" || t.area_name === zoneFilter;
      const matchStatus =
        statusFilter === "all" || t.status.toUpperCase() === statusFilter.toUpperCase();
      const matchSearch =
        t.label.toLowerCase().includes(tableSearch.toLowerCase()) ||
        (t.area_name || "").toLowerCase().includes(tableSearch.toLowerCase());
      return matchZone && matchStatus && matchSearch;
    });
  }, [tables, zoneFilter, statusFilter, tableSearch]);

  const filteredMenu = useMemo(() => {
    return menuItems.filter((item) => {
      if (availabilityMap[item.id] === false || !item.is_active) return false;
      const matchCat = selectedCategory === "All" || item.category_name === selectedCategory;
      const matchVeg = !vegOnly || item.food_type === "VEG";
      const matchSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.category_name || "").toLowerCase().includes(searchQuery.toLowerCase());
      return matchCat && matchVeg && matchSearch;
    });
  }, [menuItems, availabilityMap, selectedCategory, vegOnly, searchQuery]);

  const filteredKots = useMemo(() => {
    const active = orders.filter((o) => o.status !== "COMPLETED" && o.status !== "CANCELLED");
    if (kotFilter === "all") return active;
    return active.filter((o) => o.status === kotFilter.toUpperCase());
  }, [orders, kotFilter]);

  const cartTotalCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  const cartTotalPaise = cart.reduce((sum, i) => sum + i.unit_price_paise * i.quantity, 0);
  const grandTotalPaise = serverBill?.total_paise || 0;
  const splitAmountPaise =
    splitMode === "equal" ? Math.ceil(grandTotalPaise / Math.max(2, splitWays)) : grandTotalPaise;

  const getTableStatusStyle = (status: string) => {
    const s = status.toUpperCase();
    if (s === "AVAILABLE") {
      return {
        label: "Available",
        badge: "bg-[#0F9D58]/15 text-[#0F9D58] border-[#0F9D58]/40",
        cardBorder: darkMode
          ? "border-[#1E3A5F] hover:border-[#0F9D58]"
          : "border-[#E2E8F0] hover:border-[#0F9D58]",
        dot: "bg-[#0F9D58]",
      };
    }
    if (s === "OCCUPIED") {
      return {
        label: "Occupied",
        badge: "bg-[#FF6A00]/15 text-[#FF6A00] border-[#FF6A00]/40",
        cardBorder: "border-[#FF6A00]/60",
        dot: "bg-[#FF6A00]",
      };
    }
    return {
      label: s.replace("_", " "),
      badge: "bg-amber-500/20 text-amber-400 border-amber-500/50",
      cardBorder: "border-amber-500",
      dot: "bg-amber-500",
    };
  };

  const appSurfaceClass = darkMode
    ? "bg-[#071426] text-slate-100"
    : "bg-[#F8FAFC] text-[#0B1F3B]";

  const cardSurfaceClass = darkMode
    ? "bg-[#0B1F3B] border-[#1E3A5F] text-slate-100"
    : "bg-[#FFFFFF] border-[#E2E8F0] text-[#0B1F3B] shadow-xs";

  return (
    <div className={`min-h-screen w-full flex flex-col ${appSurfaceClass} select-none tabular-nums`}>
      {/* Top Status Bar */}
      <div className="px-4 py-1.5 flex items-center justify-between text-[11px] font-semibold bg-[#071426] text-slate-300 border-b border-[#1E3A5F] shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-extrabold text-[#FF6A00]">ServeMyFood</span>
          <span>•</span>
          <span className="truncate">{user?.full_name || user?.email || "Staff"}</span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold ${
              isOnline ? "bg-[#0F9D58]/20 text-[#0F9D58]" : "bg-[#FF6A00]/20 text-[#FF6A00]"
            }`}
          >
            {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            <span>{isOnline ? "LIVE SYNC" : "OFFLINE"}</span>
          </span>
          <button
            onClick={toggleTheme}
            className="p-1 rounded-lg bg-[#0B1F3B] border border-[#1E3A5F] text-[#FF6A00]"
            aria-label="Toggle Theme"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Primary App Header (#0B1F3B) */}
      <header className="px-4 py-2.5 flex items-center justify-between bg-[#0B1F3B] text-white border-b border-[#1E3A5F] shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab("tables")}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#071426] border border-[#1E3A5F] hover:border-[#FF6A00] text-left"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-sm text-white">
                  {orderMode === "Dine-In" ? currentTable?.label || "Select Table" : orderMode}
                </span>
                {currentTable && (
                  <span className={`w-2 h-2 rounded-full ${getTableStatusStyle(currentTable.status).dot}`} />
                )}
              </div>
              <div className="text-[10px] text-slate-300">
                {orderMode} • Open: {activeTablesCount}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#FF6A00]" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {readyKotsCount > 0 && (
            <button
              onClick={() => setActiveTab("kot")}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500 text-[#0B1F3B] text-xs font-extrabold animate-pulse"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{readyKotsCount} Ready</span>
            </button>
          )}
          <button
            onClick={() => setActiveTab("billing")}
            className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-[#0F9D58] text-white"
          >
            {formatRupees(grandTotalPaise)}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-3.5 pb-24">
        {/* SCREEN 1: TABLES */}
        {activeTab === "tables" && (
          <div className="space-y-3.5">
            <div className="flex items-center gap-2">
              <div className={`flex-1 flex items-center gap-2 px-3 py-2.5 rounded-xl border ${cardSurfaceClass}`}>
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Search table or zone..."
                  className="w-full bg-transparent text-xs font-semibold outline-none"
                />
              </div>
              <button
                onClick={() => {
                  setOrderMode("Parcel");
                  setActiveTab("menu");
                }}
                className="px-3.5 py-2.5 rounded-xl bg-[#FF6A00] text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <Coffee className="w-4 h-4" />
                <span>+ Token / Parcel</span>
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[
                { key: "all", label: "All", count: tables.length, color: darkMode ? "text-white" : "text-[#0B1F3B]" },
                {
                  key: "AVAILABLE",
                  label: "Available",
                  count: tables.filter((t) => t.status === "AVAILABLE").length,
                  color: "text-[#0F9D58]",
                },
                {
                  key: "OCCUPIED",
                  label: "Occupied",
                  count: tables.filter((t) => t.status === "OCCUPIED").length,
                  color: "text-[#FF6A00]",
                },
                {
                  key: "FOOD_READY",
                  label: "Food Ready",
                  count: orders.filter((o) => o.status === "READY").length,
                  color: "text-amber-500",
                },
                {
                  key: "BILL_REQUESTED",
                  label: "Bill Pending",
                  count: tables.filter((t) => t.status === "BILL_REQUESTED").length,
                  color: "text-rose-500",
                },
              ].map((stat) => (
                <button
                  key={stat.key}
                  onClick={() => setStatusFilter(stat.key)}
                  className={`p-2 rounded-xl border text-center ${
                    statusFilter === stat.key ? "border-[#FF6A00] bg-[#FF6A00]/15" : cardSurfaceClass
                  }`}
                >
                  <div className={`text-sm sm:text-base font-black ${stat.color}`}>{stat.count}</div>
                  <div className="text-[10px] font-bold text-slate-400 truncate">{stat.label}</div>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {zones.map((zone) => (
                <button
                  key={zone}
                  onClick={() => setZoneFilter(zone)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap ${
                    zoneFilter === zone ? "bg-[#FF6A00] text-white" : cardSurfaceClass
                  }`}
                >
                  {zone}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredTables.map((table) => {
                const st = getTableStatusStyle(table.status);
                const isSelected = table.id === selectedTableId;
                return (
                  <div
                    key={table.id}
                    onClick={() => handleSelectTable(table, "menu")}
                    className={`p-3.5 rounded-2xl border-2 cursor-pointer flex flex-col justify-between min-h-[128px] ${
                      st.cardBorder
                    } ${isSelected ? "ring-2 ring-[#FF6A00]" : ""} ${cardSurfaceClass}`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div>
                        <span className="font-black text-sm block">{table.label}</span>
                        <span className="text-[10px] text-slate-400">{table.area_name || "Floor"}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${st.badge}`}>
                        {st.label}
                      </span>
                    </div>
                    <div className="my-2 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1 font-bold">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        <span>{table.capacity || 4} seats</span>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-[#1E3A5F]/40 flex items-center justify-between">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectTable(table, "billing");
                        }}
                        className="px-2 py-1 rounded-lg bg-[#0F9D58]/15 text-[#0F9D58] text-[10px] font-extrabold"
                      >
                        Bill
                      </button>
                      <span className="px-2 py-1 rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] text-[10px] font-extrabold">
                        + Order
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SCREEN 2: MENU & ORDER */}
        {activeTab === "menu" && (
          <div className="space-y-3">
            <div className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${cardSurfaceClass}`}>
              <div className="flex items-center gap-1.5">
                {(["Dine-In", "Token", "Parcel"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setOrderMode(m)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                      orderMode === m ? "bg-[#FF6A00] text-white" : "text-slate-400"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setActiveTab("billing")}
                className="text-xs font-extrabold text-[#0F9D58]"
              >
                Bill: {formatRupees(grandTotalPaise)} →
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className={`flex-1 flex items-center gap-2 px-3 py-2.5 rounded-xl border ${cardSurfaceClass}`}>
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search dish..."
                  className="w-full bg-transparent text-xs font-semibold outline-none"
                />
              </div>
              <button
                onClick={() => setVegOnly(!vegOnly)}
                className={`px-3 py-2.5 rounded-xl border text-xs font-extrabold ${
                  vegOnly ? "bg-[#0F9D58] border-[#0F9D58] text-white" : cardSurfaceClass
                }`}
              >
                Pure Veg
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap ${
                    selectedCategory === cat ? "bg-[#FF6A00] text-white" : cardSurfaceClass
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredMenu.map((item) => {
                const inCartQty = cart
                  .filter((c) => c.menu_item_id === item.id)
                  .reduce((s, c) => s + c.quantity, 0);
                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${cardSurfaceClass}`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span
                          className={`w-3.5 h-3.5 rounded-xs border flex items-center justify-center shrink-0 ${
                            item.food_type === "NON_VEG" ? "border-rose-500" : "border-[#0F9D58]"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              item.food_type === "NON_VEG" ? "bg-rose-500" : "bg-[#0F9D58]"
                            }`}
                          />
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {item.prep_time_minutes || 10}m
                        </span>
                      </div>
                      <h4 className="font-extrabold text-xs sm:text-sm truncate">{item.name}</h4>
                      <div className="flex items-center gap-2.5 mt-1">
                        <span className="font-black text-sm text-[#FF6A00]">
                          {formatRupees(item.base_price_paise)}
                        </span>
                        <button
                          onClick={() => {
                            setCustomizingItem(item);
                            setCustomConfig({ spice: "Medium", notes: "", qty: 1 });
                          }}
                          className="text-[11px] font-bold underline flex items-center gap-0.5 text-slate-400"
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>Customize</span>
                        </button>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {inCartQty > 0 ? (
                        <div className="flex items-center gap-1.5 bg-[#FF6A00] text-white rounded-xl p-1">
                          <button
                            onClick={() => {
                              const last = [...cart].reverse().find((c) => c.menu_item_id === item.id);
                              if (last) updateCartQty(last.uid, -1);
                            }}
                            className="w-7 h-7 rounded-lg bg-black/20 flex items-center justify-center"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-black text-xs w-5 text-center">{inCartQty}</span>
                          <button
                            onClick={() => quickAddToCart(item)}
                            className="w-7 h-7 rounded-lg bg-black/20 flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => quickAddToCart(item)}
                          className="px-3.5 py-2.5 rounded-xl bg-[#FF6A00] text-white font-extrabold text-xs flex items-center gap-1"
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

            {cartTotalCount > 0 && (
              <div className="fixed bottom-16 left-1/2 -translate-x-1/2 w-[92%] max-w-[400px] z-30">
                <button
                  onClick={() => setCartDrawerOpen(true)}
                  className="w-full p-3.5 rounded-2xl bg-[#FF6A00] text-white shadow-xl flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="px-2.5 py-1 rounded-lg bg-[#0B1F3B] font-black text-xs">
                      {cartTotalCount} NEW
                    </span>
                    <div className="text-left">
                      <div className="font-black text-xs">{formatRupees(cartTotalPaise)} Pending</div>
                      <div className="text-[10px] text-orange-100">Tap to review & fire KOT</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 font-extrabold text-xs">
                    <span>Fire KOT</span>
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </button>
              </div>
            )}
          </div>
        )}

        {/* SCREEN 3: LIVE KOTS */}
        {activeTab === "kot" && (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: "PLACED", label: "Queued", color: "text-slate-400" },
                { id: "PREPARING", label: "Preparing", color: "text-[#FF6A00]" },
                { id: "READY", label: "Ready", color: "text-amber-500" },
                { id: "SERVED", label: "Served", color: "text-[#0F9D58]" },
              ].map((s) => (
                <button
                  key={s.id}
                  onClick={() => setKotFilter(kotFilter === s.id ? "all" : s.id)}
                  className={`p-2.5 rounded-xl border text-center ${
                    kotFilter === s.id ? "border-[#FF6A00] bg-[#FF6A00]/15" : cardSurfaceClass
                  }`}
                >
                  <div className={`text-base font-black ${s.color}`}>
                    {orders.filter((o) => o.status === s.id).length}
                  </div>
                  <div className="text-[10px] font-bold text-slate-400">{s.label}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredKots.map((ord) => (
                <div key={ord.id} className={`p-3.5 rounded-2xl border-2 ${cardSurfaceClass}`}>
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#1E3A5F]/40">
                    <div>
                      <span className="font-black text-sm">
                        {ord.token_number ? `Token #${ord.token_number}` : ord.table_label || "Table"}
                      </span>
                      <span className="text-[11px] font-extrabold text-[#FF6A00] ml-2">
                        #{ord.order_number}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-[#FF6A00]/15 text-[#FF6A00]">
                      {ord.status}
                    </span>
                  </div>
                  <ul className="space-y-1 mb-3 text-xs">
                    {(ord.items || []).map((it: any, idx: number) => (
                      <li key={idx} className="font-bold">
                        <span className="text-[#FF6A00] mr-1.5">{it.quantity}×</span>
                        {it.item_name}
                      </li>
                    ))}
                  </ul>
                  {ord.status === "READY" && (
                    <button
                      onClick={() => markOrderServed(ord.id)}
                      className="w-full py-2.5 rounded-xl bg-[#0F9D58] text-white font-extrabold text-xs flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Mark Served</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SCREEN 4: BILLING */}
        {activeTab === "billing" && (
          <div className="space-y-4">
            <div className={`p-4 rounded-2xl border space-y-3 ${cardSurfaceClass}`}>
              <div className="flex items-center justify-between">
                <h3 className="font-black text-base">{currentTable?.label || "Table"} Folio</h3>
                <button
                  onClick={() => setActiveTab("menu")}
                  className="px-2.5 py-1.5 rounded-xl bg-[#FF6A00]/15 text-[#FF6A00] font-extrabold text-xs"
                >
                  + Add Items
                </button>
              </div>

              {!serverBill || (serverBill.items || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No active bill for this table yet.
                </p>
              ) : (
                <>
                  <div className="space-y-2 max-h-[220px] overflow-y-auto">
                    {(serverBill.items || []).map((it: any, i: number) => (
                      <div key={i} className="flex justify-between text-xs font-bold">
                        <span>
                          {it.quantity}× {it.item_name}
                        </span>
                        <span>{formatRupees(it.subtotal_paise || 0)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-[#1E3A5F]/40 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-400">
                      <span>Tax (CGST + SGST)</span>
                      <span>{formatRupees(serverBill.tax_paise || 0)}</span>
                    </div>
                    <div className="flex justify-between text-base font-black">
                      <span>Grand Total</span>
                      <span className="text-[#FF6A00]">{formatRupees(grandTotalPaise)}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-2">
                    {(["none", "equal"] as const).map((mode) => (
                      <button
                        key={mode}
                        onClick={() => setSplitMode(mode)}
                        className={`py-2 rounded-xl text-xs font-extrabold border ${
                          splitMode === mode ? "bg-[#FF6A00] text-white border-[#FF6A00]" : cardSurfaceClass
                        }`}
                      >
                        {mode === "none" ? "Full Bill" : "Equal Split"}
                      </button>
                    ))}
                    <button
                      onClick={handleOpenUpiQr}
                      className="py-2 rounded-xl text-xs font-extrabold bg-[#0B1F3B] text-white border border-[#1E3A5F]"
                    >
                      UPI QR
                    </button>
                  </div>

                  {!isWaiter && (
                    <button
                      onClick={handleSettleAndFreeTable}
                      className="w-full py-3.5 rounded-2xl bg-[#0F9D58] text-white font-extrabold text-xs flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Settle & Free Table ({formatRupees(grandTotalPaise)})</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* SCREEN 5: SHIFT & SETTINGS */}
        {activeTab === "shift" && (
          <div className="space-y-4">
            <div className={`p-4 rounded-2xl border flex items-center justify-between ${cardSurfaceClass}`}>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#FF6A00] text-white font-black text-base flex items-center justify-center">
                  {(user?.full_name || "ST").slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <h3 className="font-black text-sm">{user?.full_name || "Staff Member"}</h3>
                  <p className="text-xs text-slate-400">{activeRole || "WAITER"}</p>
                </div>
              </div>
              <Award className="w-6 h-6 text-[#FF6A00]" />
            </div>

            <div className={`p-4 rounded-2xl border space-y-3 ${cardSurfaceClass}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#FF6A00]" />
                  <span className="font-extrabold text-xs">Tea Counter / Parcel Fast Mode</span>
                </div>
                <button
                  onClick={() => setFastTeaMode(!fastTeaMode)}
                  className={`w-11 h-6 rounded-full p-0.5 ${fastTeaMode ? "bg-[#0F9D58]" : "bg-slate-600"}`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      fastTeaMode ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-[#FF6A00]" />
                  <span className="font-extrabold text-xs">Food Ready Sound Alerts</span>
                </div>
                <button
                  onClick={() => setSoundAlerts(!soundAlerts)}
                  className={`w-11 h-6 rounded-full p-0.5 ${soundAlerts ? "bg-[#0F9D58]" : "bg-slate-600"}`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      soundAlerts ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => showToast("Priority Buzzer sent to Kitchen!", "warning")}
                className={`p-3.5 rounded-2xl border text-left ${cardSurfaceClass} hover:border-[#FF6A00]`}
              >
                <Flame className="w-5 h-5 text-[#FF6A00] mb-1.5" />
                <div className="font-extrabold text-xs">Expedite Kitchen</div>
                <div className="text-[10px] text-slate-400">Ping pass for {currentTable?.label || "Table"}</div>
              </button>
              <button
                onClick={() => showToast(`Manager paged to ${currentTable?.label || "Floor"}`, "info")}
                className={`p-3.5 rounded-2xl border text-left ${cardSurfaceClass} hover:border-[#0F9D58]`}
              >
                <Bell className="w-5 h-5 text-[#0F9D58] mb-1.5" />
                <div className="font-extrabold text-xs">Call Floor Manager</div>
                <div className="text-[10px] text-slate-400">Discount / void approval</div>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Thumb Navigation */}
      <nav className="fixed bottom-0 inset-x-0 px-2 py-2 bg-[#0B1F3B] border-t border-[#1E3A5F] flex items-center justify-around z-20">
        {[
          { id: "tables", label: "Tables", icon: LayoutGrid },
          { id: "menu", label: "Order", icon: UtensilsCrossed, badge: cartTotalCount || null },
          { id: "kot", label: "KOTs", icon: Flame, badge: readyKotsCount || null, alert: readyKotsCount > 0 },
          { id: "billing", label: "Bill", icon: ReceiptIndianRupee },
          { id: "shift", label: "Shift", icon: UserCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`relative flex flex-col items-center px-3 py-1 rounded-xl ${
                active ? "text-[#FF6A00]" : "text-slate-300"
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {tab.badge !== null && (
                  <span
                    className={`absolute -top-1.5 -right-2.5 px-1.5 min-w-[16px] h-4 rounded-full text-[9px] font-black flex items-center justify-center ${
                      tab.alert ? "bg-amber-500 text-[#0B1F3B]" : "bg-[#FF6A00] text-white"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-extrabold mt-0.5">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Seating Modal */}
      {seatingModalTable && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-3">
          <div className={`w-full max-w-sm rounded-3xl border p-4 space-y-4 ${cardSurfaceClass}`}>
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-extrabold uppercase text-[#0F9D58]">Open Table</span>
                <h3 className="font-black text-base">{seatingModalTable.label}</h3>
              </div>
              <button onClick={() => setSeatingModalTable(null)} className="p-1.5 rounded-xl bg-[#071426] text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(["Dine-In", "Parcel", "Token"] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setOrderMode(mode)}
                  className={`py-2 px-1.5 rounded-xl text-[11px] font-extrabold border ${
                    orderMode === mode ? "bg-[#FF6A00] text-white border-[#FF6A00]" : cardSurfaceClass
                  }`}
                >
                  {mode === "Token" ? "Tea Token" : mode}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#071426] text-white">
              <button onClick={() => setSeatingGuests((g) => Math.max(1, g - 1))} className="w-9 h-9 rounded-xl bg-[#0B1F3B] flex items-center justify-center">
                <Minus className="w-4 h-4" />
              </button>
              <span className="font-black text-lg">{seatingGuests} Guests</span>
              <button onClick={() => setSeatingGuests((g) => g + 1)} className="w-9 h-9 rounded-xl bg-[#FF6A00] flex items-center justify-center">
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <button onClick={confirmSeatingTable} className="w-full py-3.5 rounded-xl bg-[#0F9D58] text-white font-extrabold text-xs">
              Seat Guests & Open Menu →
            </button>
          </div>
        </div>
      )}

      {/* Customize Modal */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-3">
          <div className={`w-full max-w-md rounded-3xl border p-4 space-y-4 ${cardSurfaceClass}`}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-black text-base">{customizingItem.name}</h3>
                <p className="text-xs text-slate-400">{formatRupees(customizingItem.base_price_paise)}</p>
              </div>
              <button onClick={() => setCustomizingItem(null)} className="p-1.5 rounded-xl bg-[#071426] text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {["Mild", "Medium", "Spicy"].map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setCustomConfig((p) => ({ ...p, spice: lvl }))}
                  className={`py-2 rounded-xl text-xs font-extrabold border ${
                    customConfig.spice === lvl ? "bg-[#FF6A00] text-white border-[#FF6A00]" : cardSurfaceClass
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={customConfig.notes}
              onChange={(e) => setCustomConfig((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Chef instructions..."
              className="w-full px-3 py-2.5 rounded-xl border bg-transparent text-xs outline-none"
            />
            <button onClick={confirmCustomItem} className="w-full py-3 rounded-xl bg-[#FF6A00] text-white font-extrabold text-xs">
              Add to KOT Cart
            </button>
          </div>
        </div>
      )}

      {/* Slide-Up Cart Drawer */}
      {cartDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end">
          <div className={`w-full rounded-t-3xl border-t p-4 max-h-[80%] flex flex-col ${cardSurfaceClass}`}>
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#1E3A5F]/40">
              <h3 className="font-black text-base">Order Cart</h3>
              <button onClick={() => setCartDrawerOpen(false)} className="p-2 rounded-xl bg-[#071426] text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {cart.map((c) => (
                <div key={c.uid} className="p-3 rounded-2xl border border-[#1E3A5F]/40 flex items-center justify-between">
                  <div>
                    <div className="font-extrabold text-xs">{c.name}</div>
                    <div className="font-black text-xs text-[#FF6A00]">
                      {formatRupees(c.unit_price_paise * c.quantity)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => updateCartQty(c.uid, -1)} className="w-7 h-7 rounded-lg bg-[#0B1F3B] text-white flex items-center justify-center">
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-black text-xs">{c.quantity}</span>
                    <button onClick={() => updateCartQty(c.uid, 1)} className="w-7 h-7 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              disabled={submitting || cart.length === 0}
              onClick={fireKOT}
              className="mt-3 w-full py-3.5 rounded-2xl bg-[#FF6A00] text-white font-extrabold text-xs flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? "Firing..." : "Fire KOT to Kitchen"}</span>
            </button>
          </div>
        </div>
      )}

      {/* UPI QR Modal */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className={`w-full max-w-xs rounded-3xl border p-5 text-center space-y-4 ${cardSurfaceClass}`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase text-[#FF6A00]">ServeMyFood UPI</span>
              <button onClick={() => setQrModalOpen(false)} className="p-1.5 rounded-xl bg-[#071426] text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-2xl font-black text-[#0F9D58]">{formatRupees(splitAmountPaise)}</div>
            <p className="text-[11px] text-slate-400 break-all">{upiQrUri || "UPI Ready"}</p>
          </div>
        </div>
      )}

      {/* Payment Settled Modal */}
      {paymentSuccessModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl border p-6 text-center space-y-4 ${cardSurfaceClass}`}>
            <CheckCircle2 className="w-12 h-12 text-[#0F9D58] mx-auto" />
            <h3 className="font-black text-lg">Payment Settled!</h3>
            <p className="text-xs text-slate-400">
              {formatRupees(paymentSuccessModal.amountPaise)} via {paymentSuccessModal.method}
            </p>
            <button
              onClick={() => {
                setPaymentSuccessModal(null);
                setActiveTab("tables");
              }}
              className="w-full py-3 rounded-xl bg-[#0F9D58] text-white font-extrabold text-xs"
            >
              Back to Floor Map
            </button>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-[340px] pointer-events-none">
          <div
            className={`px-3.5 py-2.5 rounded-2xl shadow-xl border text-xs font-extrabold flex items-center gap-2 ${
              toast.type === "warning"
                ? "bg-amber-500 border-amber-300 text-[#0B1F3B]"
                : toast.type === "info"
                ? "bg-[#0B1F3B] border-[#FF6A00] text-white"
                : "bg-[#0F9D58] border-emerald-300 text-white"
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
};
