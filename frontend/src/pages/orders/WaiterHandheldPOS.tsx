import React, { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  Home,
  LayoutGrid,
  ClipboardList,
  Bell,
  Menu as MenuIcon,
  Search,
  Plus,
  Minus,
  Users,
  CheckCircle2,
  Flame,
  Wifi,
  WifiOff,
  Volume2,
  VolumeX,
  RefreshCw,
  LogOut,
  Globe,
  Moon,
  Sun,
  X,
  Check,
  UtensilsCrossed,
  Clock,
  AlertCircle,
} from "lucide-react";
import { apiClient, extractApiErrorMessage } from "../../api/client";
import { ordersApi } from "../../api/orders";
import { useAuth } from "../../context/AuthContext";
import { formatRupees } from "../../utils/currency";
import {
  enqueueOfflineOrder,
  generateClientOrderId,
  listOfflineOrders,
} from "../../utils/offlineQueue";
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
  const { i18n } = useTranslation();
  const { user, activeTenant, activeBranch, activeBranchId, activeRole, logout } = useAuth();

  const [activeTab, setActiveTab] = useState<"Home" | "Tables" | "Orders" | "Requests" | "More">("Home");
  const [ordersSubTab, setOrdersSubTab] = useState<"New" | "Live" | "Ready">("New");
  const [darkMode, setDarkMode] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [syncing, setSyncing] = useState(false);

  // Live API Data
  const [tables, setTables] = useState<TableItem[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemData[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [orders, setOrders] = useState<any[]>([]);
  const [serviceRequests, setServiceRequests] = useState<any[]>([]);
  const [offlineCount, setOfflineCount] = useState<number>(() => listOfflineOrders().length);

  // Active Selection
  const [activeTableId, setActiveTableId] = useState<string>("");
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [orderMode, setOrderMode] = useState<"Dine-In" | "Parcel">("Dine-In");
  const [submitting, setSubmitting] = useState(false);

  // Filters & Modals
  const [tableSearch, setTableSearch] = useState("");
  const [selectedZone, setSelectedZone] = useState("All Zones");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [seatModalTable, setSeatModalTable] = useState<TableItem | null>(null);
  const [modalGuests, setModalGuests] = useState(2);

  // Ordering
  const [menuSearch, setMenuSearch] = useState("");
  const [pureVegOnly, setPureVegOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [cart, setCart] = useState<Record<string, { item: MenuItemData; qty: number; spice: string; note: string }>>({});
  const [customizingItem, setCustomizingItem] = useState<MenuItemData | null>(null);
  const [custSpice, setCustSpice] = useState("Medium");
  const [custNote, setCustNote] = useState("");
  const [liveFilter, setLiveFilter] = useState("ALL");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2600);
  };

  const fetchData = async () => {
    const branchParams = activeBranchId ? { branch_id: activeBranchId } : {};
    setSyncing(true);
    try {
      const [tblRes, sessRes, menuRes, availRes, ordRes, reqRes] = await Promise.all([
        apiClient.get<any>("/venues/tables/", { params: branchParams }),
        apiClient.get<any>("/table-sessions/", { params: { ...branchParams, status: "OPEN" } }),
        apiClient.get<any>("/menu/items/", { params: branchParams }),
        apiClient.get<any>("/menu/availability/", { params: branchParams }),
        apiClient.get<any>("/orders/", { params: branchParams }),
        apiClient.get<any>("/orders/service-requests/", { params: { ...branchParams, status: "PENDING" } }),
      ]);

      const tblList: TableItem[] = Array.isArray(tblRes.data) ? tblRes.data : tblRes.data?.results || [];
      const sessList: any[] = Array.isArray(sessRes.data) ? sessRes.data : sessRes.data?.results || [];
      const mList: MenuItemData[] = Array.isArray(menuRes.data) ? menuRes.data : menuRes.data?.results || [];
      const aList: any[] = Array.isArray(availRes.data) ? availRes.data : availRes.data?.results || [];
      const oList: any[] = Array.isArray(ordRes.data) ? ordRes.data : ordRes.data?.results || [];
      const rList: any[] = Array.isArray(reqRes.data) ? reqRes.data : reqRes.data?.results || [];

      setTables(tblList);
      setSessions(sessList);
      setMenuItems(mList);
      const aMap: Record<string, boolean> = {};
      aList.forEach((a: any) => {
        aMap[a.menu_item || a.id] = a.is_available !== false;
      });
      setAvailabilityMap(aMap);
      setOrders(oList);
      setServiceRequests(rList);
      setOfflineCount(listOfflineOrders().length);

      if (!activeTableId && tblList.length > 0) {
        setActiveTableId(tblList[0].id);
      }
      setIsOnline(true);
    } catch {
      setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : false);
    } finally {
      setSyncing(false);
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

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== "COMPLETED" && o.status !== "CANCELLED"),
    [orders]
  );
  const readyOrders = useMemo(
    () => activeOrders.filter((o) => o.status === "READY"),
    [activeOrders]
  );

  const getTableUiStatus = (t: TableItem) => {
    if (t.status === "AVAILABLE") return "Available";
    if (t.status === "RESERVED") return "Reserved";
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
  }, [tables, selectedZone, selectedStatus, tableSearch]);

  const handleTableTap = (table: TableItem) => {
    if (table.status === "AVAILABLE") {
      setSeatModalTable(table);
      setModalGuests(Math.min(2, table.capacity || 2));
    } else {
      setActiveTableId(table.id);
      setOrderMode("Dine-In");
      setOrdersSubTab("New");
      setActiveTab("Orders");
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
      setOrderMode("Dine-In");
      setSeatModalTable(null);
      await fetchData();
      setOrdersSubTab("New");
      setActiveTab("Orders");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Could not open table"));
    }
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
          : { item, qty: 1, spice: "Medium", note: "" },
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

  const cartSummary = useMemo(() => {
    const entries = Object.values(cart);
    const totalQty = entries.reduce((sum, e) => sum + e.qty, 0);
    const totalPaise = entries.reduce((sum, e) => sum + e.item.base_price_paise * e.qty, 0);
    return { entries, totalQty, totalPaise };
  }, [cart]);

  const handleFireOrder = async () => {
    if (cartSummary.totalQty === 0) return;
    setSubmitting(true);
    const clientOrderId = generateClientOrderId();
    const resolvedBranchId = activeBranchId || activeTenant?.branch_ids?.[0];
    const isCounter = orderMode === "Parcel";
    const payload = {
      ...(resolvedBranchId ? { branch_id: resolvedBranchId } : {}),
      table_session_id: isCounter ? null : activeSessionId,
      token_number: null,
      order_workflow: (isCounter ? "COUNTER_TOKEN" : "TABLE_SERVICE") as "COUNTER_TOKEN" | "TABLE_SERVICE",
      notes: isCounter ? "[PARCEL]" : "",
      idempotency_key: clientOrderId,
      items: cartSummary.entries.map((e) => ({
        menu_item_id: e.item.id,
        quantity: e.qty,
        course: "MAIN" as const,
        is_fired: true,
        notes: [e.spice, e.note].filter(Boolean).join(" • "),
      })),
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueOfflineOrder({
        client_order_id: clientOrderId,
        tenant_id: activeTenant?.tenant_id || "default",
        table_label: isCounter ? "Parcel" : activeTable?.label,
        payload,
      });
      setOfflineCount(listOfflineOrders().length);
      setCart({});
      setSubmitting(false);
      showToast("Offline: Order queued for sync");
      return;
    }

    try {
      let sessId = activeSessionId;
      if (!isCounter && !sessId && activeTable) {
        const sRes = await apiClient.post<any>("/table-sessions/open/", {
          table_id: activeTable.id,
          guest_count: modalGuests || 2,
        });
        sessId = sRes.data.id;
        setActiveSessionId(sessId);
        payload.table_session_id = sessId;
      }
      await ordersApi.createOrder(payload);
      setCart({});
      await fetchData();
      triggerLiveSync({ type: "order.created" });
      setOrdersSubTab("Live");
      showToast("Order sent to Kitchen!");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to submit order"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkServed = async (orderId: string) => {
    try {
      await apiClient.post(`/orders/${orderId}/serve/`);
      await fetchData();
      triggerLiveSync({ type: "order.updated" });
      showToast("Marked Served!");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Could not mark served"));
    }
  };

  const handleRequestAction = async (reqId: string, action: "acknowledge" | "complete") => {
    try {
      await apiClient.post(`/orders/service-requests/${reqId}/${action}/`);
      await fetchData();
      showToast(action === "acknowledge" ? "Request accepted" : "Request completed");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to update request"));
    }
  };

  const bgCanvas = darkMode ? "bg-[#071426] text-slate-100" : "bg-[#F5F7FA] text-[#0B1F3A]";
  const cardSurface = darkMode
    ? "bg-[#0B1F3A] border-[#1E3A5F] text-slate-100"
    : "bg-white border-[#E2E8F0] text-[#0B1F3A]";
  const subtleText = darkMode ? "text-slate-400" : "text-[#64748B]";

  const staffName = user?.full_name || user?.email || "Staff";

  return (
    <div className={`min-h-screen w-full ${bgCanvas} flex flex-col justify-between relative select-none`}>
      {toastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-[#0B1F3A] text-white border border-[#F47700] px-4 py-2 rounded-full shadow-xl flex items-center gap-2 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 text-[#16A36A]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* COMPACT APPLICATION HEADER */}
      <header className="bg-[#0B1F3A] text-white px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm truncate">
              {activeBranch?.name || activeTenant?.tenant_name || "ServeMyFood"}
            </span>
            <span className={`w-2 h-2 rounded-full shrink-0 ${isOnline ? "bg-[#16A36A]" : "bg-[#DC3545]"}`} />
            {syncing && <RefreshCw className="w-3 h-3 animate-spin text-[#F47700]" />}
          </div>
          <div className="text-[11px] text-slate-300 truncate">
            {staffName} • {activeRole || "WAITER"}
            {offlineCount > 0 && ` • ${offlineCount} queued`}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setSoundOn(!soundOn)}
            className="p-2 rounded-xl bg-[#1E3A5F]/60 text-white"
            aria-label="Toggle Sound"
          >
            {soundOn ? <Volume2 className="w-4 h-4 text-[#F47700]" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>
          <button
            onClick={fetchData}
            className="p-2 rounded-xl bg-[#1E3A5F]/60 text-white"
            aria-label="Sync Now"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      {!isOnline && (
        <div className="bg-[#E9A23B] text-[#0B1F3A] px-4 py-1.5 text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <WifiOff className="w-3.5 h-3.5" />
            Offline Mode ({offlineCount} queued)
          </span>
          <button onClick={() => setActiveTab("More")} className="underline">
            View
          </button>
        </div>
      )}

      {/* MAIN CONTENT */}
      <main className="flex-1 overflow-y-auto pb-20">
        {/* 1. HOME DASHBOARD */}
        {activeTab === "Home" && (
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className={`rounded-2xl border p-3.5 shadow-xs ${cardSurface}`}>
                <div className={`text-xs font-semibold ${subtleText}`}>Available Tables</div>
                <div className="text-2xl font-extrabold text-[#16A36A] mt-1 tabular-nums">
                  {tables.filter((t) => t.status === "AVAILABLE").length} / {tables.length}
                </div>
              </div>
              <div className={`rounded-2xl border p-3.5 shadow-xs ${cardSurface}`}>
                <div className={`text-xs font-semibold ${subtleText}`}>Ready to Serve</div>
                <div className="text-2xl font-extrabold text-[#F47700] mt-1 tabular-nums">
                  {readyOrders.length}
                </div>
              </div>
              <div className={`rounded-2xl border p-3.5 shadow-xs ${cardSurface}`}>
                <div className={`text-xs font-semibold ${subtleText}`}>Active Orders</div>
                <div className="text-2xl font-extrabold mt-1 tabular-nums">{activeOrders.length}</div>
              </div>
              <div className={`rounded-2xl border p-3.5 shadow-xs ${cardSurface}`}>
                <div className={`text-xs font-semibold ${subtleText}`}>Guest Requests</div>
                <div className="text-2xl font-extrabold text-[#E9A23B] mt-1 tabular-nums">
                  {serviceRequests.length}
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-wider mb-2.5 text-[#64748B]">
                Quick Actions
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => setActiveTab("Tables")}
                  className="p-3.5 rounded-2xl bg-[#F47700] text-white font-bold text-xs flex items-center gap-2 shadow-sm"
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span>Open Tables</span>
                </button>
                <button
                  onClick={() => {
                    setOrdersSubTab("New");
                    setActiveTab("Orders");
                  }}
                  className="p-3.5 rounded-2xl bg-[#0B1F3A] text-white font-bold text-xs flex items-center gap-2 shadow-sm"
                >
                  <UtensilsCrossed className="w-4 h-4 text-[#F47700]" />
                  <span>New Order</span>
                </button>
                <button
                  onClick={() => {
                    setOrdersSubTab("Ready");
                    setActiveTab("Orders");
                  }}
                  className={`p-3.5 rounded-2xl border font-bold text-xs flex items-center gap-2 ${cardSurface}`}
                >
                  <CheckCircle2 className="w-4 h-4 text-[#16A36A]" />
                  <span>Ready to Serve ({readyOrders.length})</span>
                </button>
                <button
                  onClick={() => setActiveTab("Requests")}
                  className={`p-3.5 rounded-2xl border font-bold text-xs flex items-center gap-2 ${cardSurface}`}
                >
                  <Bell className="w-4 h-4 text-[#E9A23B]" />
                  <span>Requests ({serviceRequests.length})</span>
                </button>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-wider mb-2 text-[#64748B]">
                Recent Activity
              </h2>
              {activeOrders.length === 0 ? (
                <div className={`rounded-2xl border p-6 text-center text-xs ${subtleText} ${cardSurface}`}>
                  No active orders right now.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeOrders.slice(0, 4).map((o) => (
                    <div key={o.id} className={`rounded-xl border p-3 flex items-center justify-between text-xs ${cardSurface}`}>
                      <div>
                        <span className="font-bold">#{o.order_number}</span>
                        <span className={`ml-2 ${subtleText}`}>
                          {o.token_number ? `Token #${o.token_number}` : o.table_label || "Table"}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-md font-bold bg-[#F47700]/15 text-[#F47700]">
                        {o.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. TABLES */}
        {activeTab === "Tables" && (
          <div className="p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Search table or section..."
                className={`w-full border rounded-xl pl-10 pr-4 py-2.5 text-xs ${cardSurface}`}
              />
            </div>

            {zones.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {zones.map((z) => (
                  <button
                    key={z}
                    onClick={() => setSelectedZone(z)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border ${
                      selectedZone === z ? "bg-[#F47700] border-[#F47700] text-white" : cardSurface
                    }`}
                  >
                    {z}
                  </button>
                ))}
              </div>
            )}

            <div className="flex gap-2 overflow-x-auto pb-1">
              {["All", "Available", "Occupied", "Reserved"].map((st) => (
                <button
                  key={st}
                  onClick={() => setSelectedStatus(st)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                    selectedStatus === st ? "bg-[#0B1F3A] border-[#F47700] text-white" : cardSurface
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredTables.map((table) => {
                const st = getTableUiStatus(table);
                const badgeClass =
                  st === "Available"
                    ? "bg-[#16A36A]/15 text-[#16A36A]"
                    : st === "Reserved"
                    ? "bg-blue-500/15 text-blue-600"
                    : "bg-[#F47700]/15 text-[#F47700]";
                return (
                  <button
                    key={table.id}
                    onClick={() => handleTableTap(table)}
                    className={`text-left rounded-2xl border p-3.5 shadow-xs ${cardSurface}`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="font-extrabold text-base">{table.label}</span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${badgeClass}`}>{st}</span>
                    </div>
                    <div className={`mt-2 flex items-center justify-between text-[11px] ${subtleText}`}>
                      <span>{table.area_name || "Floor"}</span>
                      <span className="flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {table.capacity || 4}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. ORDERS (NEW | LIVE | READY) */}
        {activeTab === "Orders" && (
          <div className="flex flex-col h-full">
            <div className={`px-4 py-2 border-b grid grid-cols-3 gap-1 ${cardSurface}`}>
              {(["New", "Live", "Ready"] as const).map((sub) => (
                <button
                  key={sub}
                  onClick={() => setOrdersSubTab(sub)}
                  className={`py-2 rounded-xl text-xs font-bold ${
                    ordersSubTab === sub ? "bg-[#F47700] text-white" : subtleText
                  }`}
                >
                  {sub === "Ready" ? `Ready (${readyOrders.length})` : sub === "Live" ? `Live (${activeOrders.length})` : "New Order"}
                </button>
              ))}
            </div>

            {ordersSubTab === "New" && (
              <div className="p-4 space-y-3">
                <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${cardSurface}`}>
                  <span className="font-bold">
                    {orderMode === "Dine-In" ? `Table: ${activeTable?.label || "Select"}` : "Parcel / Counter"}
                  </span>
                  <button
                    onClick={() => setOrderMode(orderMode === "Dine-In" ? "Parcel" : "Dine-In")}
                    className="px-2.5 py-1 rounded-lg bg-[#F47700]/15 text-[#F47700] font-bold"
                  >
                    Switch to {orderMode === "Dine-In" ? "Parcel" : "Dine-In"}
                  </button>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Search dishes..."
                      className={`w-full border rounded-xl pl-9 pr-3 py-2 text-xs ${cardSurface}`}
                    />
                  </div>
                  <button
                    onClick={() => setPureVegOnly(!pureVegOnly)}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold ${
                      pureVegOnly ? "border-[#16A36A] bg-[#16A36A]/10 text-[#16A36A]" : cardSurface
                    }`}
                  >
                    Pure Veg
                  </button>
                </div>

                {categories.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                          selectedCategory === cat ? "bg-[#F47700] border-[#F47700] text-white" : cardSurface
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-2.5 pb-20">
                  {filteredMenu.map((item) => {
                    const inCart = cart[item.id];
                    const isVeg = item.food_type !== "NON_VEG";
                    return (
                      <div key={item.id} className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${cardSurface}`}>
                        <div
                          onClick={() => {
                            setCustomizingItem(item);
                            setCustSpice(inCart?.spice || "Medium");
                            setCustNote(inCart?.note || "");
                          }}
                          className="flex-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className={`w-3.5 h-3.5 border-2 rounded-sm flex items-center justify-center ${isVeg ? "border-[#16A36A]" : "border-[#DC3545]"}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${isVeg ? "bg-[#16A36A]" : "bg-[#DC3545]"}`} />
                            </span>
                            <span className="text-sm font-bold">{item.name}</span>
                          </div>
                          <div className="mt-1 text-xs font-bold tabular-nums">{formatRupees(item.base_price_paise)}</div>
                        </div>
                        {inCart ? (
                          <div className="flex items-center rounded-xl overflow-hidden border border-[#F47700]">
                            <button onClick={() => updateCartQty(item.id, -1)} className="w-8 h-8 bg-[#F47700] text-white flex items-center justify-center"><Minus className="w-3.5 h-3.5" /></button>
                            <span className="w-8 text-center text-xs font-extrabold">{inCart.qty}</span>
                            <button onClick={() => updateCartQty(item.id, 1)} className="w-8 h-8 bg-[#F47700] text-white flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button>
                          </div>
                        ) : (
                          <button onClick={() => addToCart(item)} className="px-3.5 py-2 rounded-xl border border-[#F47700] text-[#F47700] text-xs font-bold">
                            + Add
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {cartSummary.totalQty > 0 && (
                  <div className={`fixed bottom-16 inset-x-3 rounded-2xl border p-3 shadow-xl flex items-center justify-between gap-3 z-20 ${cardSurface}`}>
                    <div>
                      <div className="text-xs font-extrabold">{cartSummary.totalQty} Items • {formatRupees(cartSummary.totalPaise)}</div>
                    </div>
                    <button
                      disabled={submitting}
                      onClick={handleFireOrder}
                      className="bg-[#F47700] text-white text-xs font-extrabold px-4 py-2.5 rounded-xl flex items-center gap-1.5"
                    >
                      <Flame className="w-4 h-4" />
                      <span>{submitting ? "Sending..." : "Submit Order"}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {ordersSubTab === "Live" && (
              <div className="p-4 space-y-3">
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {["ALL", "PLACED", "PREPARING", "READY", "SERVED"].map((st) => (
                    <button
                      key={st}
                      onClick={() => setLiveFilter(st)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                        liveFilter === st ? "bg-[#0B1F3A] border-[#F47700] text-white" : cardSurface
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                {activeOrders
                  .filter((o) => liveFilter === "ALL" || o.status === liveFilter)
                  .map((o) => (
                    <div key={o.id} className={`rounded-2xl border p-3.5 space-y-2 ${cardSurface}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-sm">
                          #{o.order_number} • {o.token_number ? `Token #${o.token_number}` : o.table_label || "Table"}
                        </span>
                        <span className="text-xs font-bold text-[#F47700]">{o.status}</span>
                      </div>
                      <ul className="text-xs space-y-1">
                        {(o.items || []).map((it: any, i: number) => (
                          <li key={i}>• {it.quantity} × {it.item_name}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </div>
            )}

            {ordersSubTab === "Ready" && (
              <div className="p-4 space-y-3">
                {readyOrders.length === 0 ? (
                  <div className={`rounded-2xl border p-8 text-center text-xs ${subtleText} ${cardSurface}`}>
                    <CheckCircle2 className="w-8 h-8 text-[#16A36A] mx-auto mb-2" />
                    No orders waiting to be served right now.
                  </div>
                ) : (
                  readyOrders.map((o) => (
                    <div key={o.id} className={`rounded-2xl border p-4 space-y-3 ${cardSurface}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-sm">
                          {o.token_number ? `Token #${o.token_number}` : o.table_label || "Table"} • #{o.order_number}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#16A36A]/15 text-[#16A36A] text-xs font-bold">READY</span>
                      </div>
                      <ul className="text-xs space-y-1">
                        {(o.items || []).map((it: any, i: number) => (
                          <li key={i}>• {it.quantity} × {it.item_name}</li>
                        ))}
                      </ul>
                      <button
                        onClick={() => handleMarkServed(o.id)}
                        className="w-full py-2.5 rounded-xl bg-[#16A36A] text-white text-xs font-extrabold"
                      >
                        Mark Served
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* 4. GUEST REQUESTS */}
        {activeTab === "Requests" && (
          <div className="p-4 space-y-3">
            <h2 className="text-sm font-extrabold">Pending Guest Requests ({serviceRequests.length})</h2>
            {serviceRequests.length === 0 ? (
              <div className={`rounded-2xl border p-8 text-center text-xs ${subtleText} ${cardSurface}`}>
                No pending guest requests.
              </div>
            ) : (
              serviceRequests.map((req) => (
                <div key={req.id} className={`rounded-2xl border p-3.5 space-y-2.5 ${cardSurface}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sm">{req.table_label || "Table"}</span>
                    <span className="text-xs font-bold text-[#E9A23B]">{req.request_type}</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleRequestAction(req.id, "acknowledge")}
                      className="flex-1 py-2 rounded-xl bg-[#F47700] text-white text-xs font-bold"
                    >
                      Accept
                    </button>
                    <button
                      onClick={() => handleRequestAction(req.id, "complete")}
                      className="flex-1 py-2 rounded-xl bg-[#16A36A] text-white text-xs font-bold"
                    >
                      Complete
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* 5. MORE */}
        {activeTab === "More" && (
          <div className="p-4 space-y-4">
            <div className={`rounded-2xl border divide-y ${darkMode ? "divide-[#1E3A5F]" : "divide-[#E2E8F0]"} ${cardSurface}`}>
              <button
                onClick={() => i18n.changeLanguage(i18n.language === "ta" ? "en" : "ta")}
                className="w-full p-3.5 flex items-center justify-between text-xs font-bold"
              >
                <span className="flex items-center gap-2.5"><Globe className="w-4 h-4 text-[#F47700]" />Language</span>
                <span className="text-[#F47700]">{i18n.language === "ta" ? "தமிழ்" : "English"}</span>
              </button>
              <button
                onClick={() => setDarkMode(!darkMode)}
                className="w-full p-3.5 flex items-center justify-between text-xs font-bold"
              >
                <span className="flex items-center gap-2.5">
                  {darkMode ? <Sun className="w-4 h-4 text-[#F47700]" /> : <Moon className="w-4 h-4 text-[#F47700]" />}
                  Theme
                </span>
                <span>{darkMode ? "Dark" : "Light"}</span>
              </button>
              <button
                onClick={() => setSoundOn(!soundOn)}
                className="w-full p-3.5 flex items-center justify-between text-xs font-bold"
              >
                <span className="flex items-center gap-2.5"><Volume2 className="w-4 h-4 text-[#F47700]" />Sound & Voice Alerts</span>
                <span>{soundOn ? "ON" : "OFF"}</span>
              </button>
            </div>

            {offlineCount > 0 && (
              <div className={`rounded-2xl border p-3.5 flex items-center justify-between text-xs ${cardSurface}`}>
                <span className="flex items-center gap-2 font-bold">
                  <AlertCircle className="w-4 h-4 text-[#E9A23B]" />
                  {offlineCount} Offline Order(s) Queued
                </span>
                <button onClick={fetchData} className="text-[#F47700] font-bold">Sync</button>
              </div>
            )}

            <button
              onClick={logout}
              className="w-full py-3 rounded-xl bg-[#DC3545] text-white text-xs font-extrabold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </main>

      {/* FIXED 5-TAB BOTTOM NAVIGATION */}
      <nav className="fixed bottom-0 inset-x-0 bg-[#0B1F3A] border-t border-[#1E3A5F] px-2 py-2 grid grid-cols-5 gap-1 z-30">
        {(
          [
            { id: "Home", label: "Home", icon: Home },
            { id: "Tables", label: "Tables", icon: LayoutGrid },
            { id: "Orders", label: "Orders", icon: ClipboardList, badge: readyOrders.length },
            { id: "Requests", label: "Requests", icon: Bell, badge: serviceRequests.length },
            { id: "More", label: "More", icon: MenuIcon },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center py-1 rounded-xl ${
                active ? "text-[#F47700]" : "text-slate-300"
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {"badge" in tab && tab.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 px-1.5 rounded-full bg-[#F47700] text-white text-[9px] font-extrabold">
                    {tab.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-bold mt-1">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Seat Modal */}
      {seatModalTable && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl border p-5 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">Open {seatModalTable.label}</h3>
              <button onClick={() => setSeatModalTable(null)} className="p-1.5 rounded-full"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-4 flex items-center justify-between p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F]">
              <button onClick={() => setModalGuests(Math.max(1, modalGuests - 1))} className="w-9 h-9 rounded-lg bg-[#F47700] text-white flex items-center justify-center"><Minus className="w-4 h-4" /></button>
              <span className="text-lg font-extrabold">{modalGuests} Guests</span>
              <button onClick={() => setModalGuests(modalGuests + 1)} className="w-9 h-9 rounded-lg bg-[#F47700] text-white flex items-center justify-center"><Plus className="w-4 h-4" /></button>
            </div>
            <button onClick={confirmSeatTable} className="mt-5 w-full py-3.5 rounded-xl bg-[#16A36A] text-white text-xs font-extrabold">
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
                <p className={`text-xs ${subtleText}`}>{formatRupees(customizingItem.base_price_paise)}</p>
              </div>
              <button onClick={() => setCustomizingItem(null)} className="p-1.5 rounded-full"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {["Mild", "Medium", "Spicy"].map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setCustSpice(lvl)}
                  className={`py-2 rounded-xl border text-xs font-bold ${custSpice === lvl ? "bg-[#F47700] border-[#F47700] text-white" : cardSurface}`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={custNote}
              onChange={(e) => setCustNote(e.target.value)}
              placeholder="Chef note..."
              className={`mt-4 w-full border rounded-xl px-3 py-2 text-xs ${cardSurface}`}
            />
            <button
              onClick={() => {
                setCart((prev) => ({
                  ...prev,
                  [customizingItem.id]: {
                    item: customizingItem,
                    qty: prev[customizingItem.id]?.qty || 1,
                    spice: custSpice,
                    note: custNote,
                  },
                }));
                setCustomizingItem(null);
              }}
              className="mt-4 w-full py-3 rounded-xl bg-[#F47700] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Apply & Add</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
