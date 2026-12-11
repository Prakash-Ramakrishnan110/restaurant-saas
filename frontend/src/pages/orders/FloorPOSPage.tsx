import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Utensils,
  Plus,
  Minus,
  Send,
  Receipt,
  Search,
  Bell,
  CheckCircle2,
  Layers,
  ArrowLeft,
  ArrowRightLeft,
  Users,
  Zap,
  RefreshCw,
  QrCode,
  PauseCircle,
  PlayCircle,
  Trash2,
  Clock,
  Printer,
  MessageCircle,
  Phone,
} from "lucide-react";
import { apiClient, extractApiErrorMessage, isOfflineNetworkError } from "../../api/client";
import {
  ordersApi,
  getOrderTableLabel,
  OrderItemPayload,
  ServiceRequest,
  BillInvoice,
  BillCalculation,
} from "../../api/orders";
import { unwrapList } from "../../api/pagination";
import { useAuth } from "../../context/AuthContext";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Badge } from "../../components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "../../components/ui/dialog";
import { formatRupees } from "../../utils/currency";
import {
  generateClientOrderId,
  saveFloorReadCache,
  loadFloorReadCache,
  enqueueOfflineOrder,
} from "../../utils/offlineQueue";
import { TokenSlipModal, TokenSlipOrderData } from "../../components/orders/TokenSlipModal";
import { WaiterHandheldPOS } from "./WaiterHandheldPOS";
import { ReceiptTaxBreakdown, ReviewQrFooter } from "../../components/billing/ReceiptTaxAndQrBlock";
import { isLiveSyncConnected, triggerLiveSync, useLiveSync } from "../../realtime/liveSync";
import { isNativeApp, resolveMediaUrl } from "../../native/bridge";
import { BottomSheet, ConfirmSheet, QtyStepper } from "../../components/mobile/PhoneSheets";
import { UpiQrSheet } from "../../components/mobile/UpiQrSheet";
import { ComboImageCollage } from "../../components/menu/ComboImageCollage";
import {
  HELD_BILLS_UPDATED_EVENT,
  HeldPosCart,
  listHeldPosCarts,
  removeHeldPosCart,
  saveHeldPosCart,
} from "../../utils/heldBills";

interface DiningTableItem {
  id: string;
  label: string;
  capacity: number;
  status: "AVAILABLE" | "OCCUPIED" | "RESERVED" | "CLEANING" | "BLOCKED";
  section?: { name: string };
  sessions?: { id: string; status: string; guest_count: number }[];
}

interface MenuItemData {
  id: string;
  name: string;
  name_ta?: string;
  category: string | { id: string; name: string } | null;
  category_name?: string;
  base_price_paise: number;
  food_type: "VEG" | "NON_VEG" | "EGG" | "VEGAN";
  is_active: boolean;
  is_combo?: boolean;
  combo_compare_price_paise?: number;
  prep_minutes?: number;
  image_thumb?: string | null;
  image_card?: string | null;
  image_original?: string | null;
  image_focus_x?: number;
  image_focus_y?: number;
  combo_items?: Array<{
    item_name: string;
    image_card?: string;
    image_thumb?: string;
  }>;
}

interface CartItem extends OrderItemPayload {
  id: string;
  name: string;
  unit_price_paise: number;
  course: "STARTER" | "MAIN" | "DESSERT" | "BEVERAGE";
}

export const FloorPOSPage: React.FC = () => {
  const { activeRole } = useAuth();
  if (isNativeApp() || activeRole === "WAITER") {
    return <WaiterHandheldPOS />;
  }
  return <CounterPOSView />;
};

const CounterPOSView: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { activeTenant, user, activeRole, activeBranchId, activeBranch } = useAuth();
  const isWaiter = activeRole === "WAITER";

  const profileUsesTables = useMemo(() => {
    if (activeBranch?.venue_profile) {
      return activeBranch.venue_profile !== "QUICK_SERVICE";
    }
    const tenant = activeTenant as
      | (typeof activeTenant & {
          uses_tables?: boolean;
          business_type?: string;
          venue_profile?: string;
        })
      | null;
    if (!tenant) return true;
    return !(
      tenant.uses_tables === false ||
      tenant.business_type === "TEA_SHOP" ||
      tenant.venue_profile === "QUICK_SERVICE" ||
      tenant.business_type === "FOOD_COURT"
    );
  }, [activeTenant, activeBranch?.venue_profile]);

  // Data states
  const [tables, setTables] = useState<DiningTableItem[]>([]);
  const [posOrderMode, setPosOrderMode] = useState<"auto" | "tables" | "token" | "parcel">("auto");
  const hasTablesConfigured = tables.length > 0;
  const defaultUsesTables = profileUsesTables ? hasTablesConfigured : false;
  const usesTables =
    posOrderMode === "tables"
      ? true
      : posOrderMode === "token" || posOrderMode === "parcel"
      ? false
      : defaultUsesTables;
  const isParcelMode = posOrderMode === "parcel";

  useEffect(() => {
    setPosOrderMode("auto");
  }, [activeBranchId]);
  const [mySectionIds, setMySectionIds] = useState<string[]>([]);
  const [myShiftLabel, setMyShiftLabel] = useState<string>("");
  const [tableScope, setTableScope] = useState<"MINE" | "ALL">("MINE");
  const [lastBillModalOpen, setLastBillModalOpen] = useState<boolean>(false);
  const [lastBillData, setLastBillData] = useState<
    | (BillInvoice & {
        found?: boolean;
        current_bill?: BillCalculation | null;
        last_bill?: BillInvoice | null;
      })
    | null
  >(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemData[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [activeSessions, setActiveSessions] = useState<any[]>([]);
  const [qrTableLabels, setQrTableLabels] = useState<Set<string>>(new Set());
  const [serviceRequests, setServiceRequests] = useState<any[]>([]);

  // Selection states
  const [selectedTable, setSelectedTable] = useState<DiningTableItem | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [counterToken, setCounterToken] = useState<number>(1);
  const [lastTokenSlipOrder, setLastTokenSlipOrder] = useState<TokenSlipOrderData | null>(null);
  const [tokenSlipOpen, setTokenSlipOpen] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedFoodType, setSelectedFoodType] = useState<string>("ALL");

  // Cart & Pacing
  const [cart, setCart] = useState<CartItem[]>([]);
  const [holdMains] = useState<boolean>(false);
  const [orderNotes, setOrderNotes] = useState<string>("");

  // Modals
  const [seatModalOpen, setSeatModalOpen] = useState<boolean>(false);
  const [guestCount, setGuestCount] = useState<number>(2);
  const [transferModalOpen, setTransferModalOpen] = useState<boolean>(false);
  const [targetTableId, setTargetTableId] = useState<string>("");

  // Loading & Notification states
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const nativeApp = isNativeApp();
  const [nativeStep, setNativeStep] = useState<"TABLES" | "TABLE_DETAIL" | "TAKE_ORDER">("TABLES");
  const [nativeTableFilter, setNativeTableFilter] = useState<"ALL" | "FREE" | "BUSY" | "READY">(
    "ALL"
  );
  const [desktopTableFilter, setDesktopTableFilter] = useState<"ALL" | "FREE" | "BUSY">("ALL");
  const [readyTableLabels, setReadyTableLabels] = useState<Set<string>>(new Set());
  const [counterOrdersToday, setCounterOrdersToday] = useState<any[]>([]);
  const [allOrdersList, setAllOrdersList] = useState<any[]>([]);
  const [topItemIds, setTopItemIds] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [activeCustomerSeat, setActiveCustomerSeat] = useState<number | null>(null);
  const [billRequestSeat, setBillRequestSeat] = useState<number | null>(null);
  const [billPaymentHint, setBillPaymentHint] = useState<"CASH" | "UPI" | "CARD" | "SPLIT">("UPI");
  const [upiQrOpen, setUpiQrOpen] = useState<boolean>(false);
  const [upiQrAmountPaise, setUpiQrAmountPaise] = useState<number>(0);
  const [upiQrLabel, setUpiQrLabel] = useState<string>("");
  const [upiQrUri, setUpiQrUri] = useState<string>("");
  const [serverSessionBill, setServerSessionBill] = useState<BillCalculation | null>(null);
  const [seatSheetTable, setSeatSheetTable] = useState<DiningTableItem | null>(null);
  const [cleaningConfirmTable, setCleaningConfirmTable] = useState<DiningTableItem | null>(null);
  const [reservedInfoTable, setReservedInfoTable] = useState<DiningTableItem | null>(null);
  const [requestBillConfirmOpen, setRequestBillConfirmOpen] = useState<boolean>(false);
  const [billRequestedAtMap, setBillRequestedAtMap] = useState<Record<string, string>>({});
  const [lastSentUndo, setLastSentUndo] = useState<{
    orderId: string;
    orderNumber: string;
  } | null>(null);
  const [reviewOpen, setReviewOpen] = useState<boolean>(false);
  const [heldPosCarts, setHeldPosCarts] = useState<HeldPosCart[]>(() =>
    listHeldPosCarts(activeTenant?.tenant_id)
  );
  const [heldBillsModalOpen, setHeldBillsModalOpen] = useState<boolean>(false);
  const [holdModalOpen, setHoldModalOpen] = useState<boolean>(false);
  const [holdNoteInput, setHoldNoteInput] = useState<string>("");
  const [posPaymentMethod, setPosPaymentMethod] = useState<"CASH" | "UPI" | "CARD">("CASH");
  const [posCustomerPhone, setPosCustomerPhone] = useState<string>("");
  const [posSettledInvoice, setPosSettledInvoice] = useState<BillInvoice | null>(null);
  const [posReceiptOpen, setPosReceiptOpen] = useState<boolean>(false);
  const [posWaPhone, setPosWaPhone] = useState<string>("");
  const [posWaSending, setPosWaSending] = useState<boolean>(false);
  const [posWaResult, setPosWaResult] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    const syncHeld = () => setHeldPosCarts(listHeldPosCarts(activeTenant?.tenant_id));
    syncHeld();
    window.addEventListener(HELD_BILLS_UPDATED_EVENT, syncHeld);
    return () => window.removeEventListener(HELD_BILLS_UPDATED_EVENT, syncHeld);
  }, [activeTenant?.tenant_id]);

  // Per-table local cart persistence (item ids, quantities, notes only — no tokens)
  useEffect(() => {
    if (!nativeApp || !activeTenant?.tenant_id) return;
    const key = `smf:cart:${activeTenant.tenant_id}:${usesTables ? selectedTable?.id || "none" : "counter"}`;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw && menuItems.length > 0) {
        const parsed = JSON.parse(raw) as Array<{
          menu_item_id: string;
          quantity: number;
          notes?: string;
        }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          const restored: CartItem[] = [];
          parsed.forEach((p) => {
            const mi = menuItems.find((m) => m.id === p.menu_item_id);
            if (mi && p.quantity > 0) {
              restored.push({
                id: mi.id,
                menu_item_id: mi.id,
                name: mi.name,
                unit_price_paise: mi.base_price_paise,
                quantity: p.quantity,
                course: "MAIN",
                notes: p.notes || "",
              });
            }
          });
          setCart(restored);
        } else {
          setCart([]);
        }
      }
    } catch {
      // Ignore corrupt local cart
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTable?.id, nativeApp, activeTenant?.tenant_id]);

  useEffect(() => {
    if (!nativeApp || !activeTenant?.tenant_id) return;
    const key = `smf:cart:${activeTenant.tenant_id}:${usesTables ? selectedTable?.id || "none" : "counter"}`;
    try {
      if (cart.length === 0) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(
          key,
          JSON.stringify(
            cart.map((c) => ({
              menu_item_id: c.menu_item_id,
              quantity: c.quantity,
              notes: c.notes || "",
            }))
          )
        );
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, nativeApp, activeTenant?.tenant_id, selectedTable?.id, usesTables]);

  const handleSelectTable = (tbl: DiningTableItem, sessionList?: any[]) => {
    setSelectedTable(tbl);
    const sessions = sessionList || activeSessions;
    // Look up active open session (s.table can be string UUID or {id: string})
    const openSess = sessions.find((s: any) => {
      const sessTableId = typeof s.table === "object" ? s.table?.id : s.table;
      return sessTableId === tbl.id && s.status === "OPEN";
    });
    if (openSess) {
      setSelectedSessionId(openSess.id);
      if (nativeApp) {
        setGuestCount(Number(openSess.guest_count) || tbl.capacity || 2);
        setNativeStep("TABLE_DETAIL");
      }
      return;
    }

    setSelectedSessionId(null);
    if (nativeApp) {
      if (tbl.status === "CLEANING") {
        setCleaningConfirmTable(tbl);
        return;
      }
      if (tbl.status === "RESERVED") {
        setReservedInfoTable(tbl);
        return;
      }
      setGuestCount(Math.min(20, Math.max(1, tbl.capacity ? 2 : 2)));
      setSeatSheetTable(tbl);
      return;
    }

    if (tbl.status === "AVAILABLE" || (!tbl.status && !openSess)) {
      setGuestCount(tbl.capacity || 2);
      setSeatModalOpen(true);
    }
  };

  // Fetch initial floor data
  const fetchData = async () => {
    if (!activeTenant) return;
    try {
      const branchFilterId = activeBranchId || activeTenant.branch_ids?.[0];
      const branchQuery = branchFilterId ? { branch_id: branchFilterId } : undefined;
      const tblPromise = apiClient
        .get<any>("/tables/", { params: branchQuery })
        .then((res) => {
          const data = res.data?.results || res.data || [];
          setTables(data);
          return data;
        })
        .catch(() => []);

      const [tblData, catRes, itemRes, sessRes, srvRes, availRes, ordRes, assignRes] =
        await Promise.all([
          tblPromise,
          apiClient.get<any>("/menu/categories/", { params: branchQuery }),
          apiClient.get<any>("/menu/items/", { params: branchQuery }),
          apiClient.get<any>("/sessions/", { params: branchQuery }).catch(() => ({ data: [] })),
          ordersApi.getServiceRequests("PENDING").catch(() => ({ data: [] })),
          apiClient
            .get<any>("/menu/availability/", {
              params: {
                page_size: 500,
                ...(branchFilterId ? { branch: branchFilterId } : {}),
              },
            })
            .catch(() => ({ data: [] })),
          ordersApi.getOrders(branchQuery).catch(() => ({ data: [] })),
          apiClient.get<any>("/staff-assignments/").catch(() => ({ data: [] })),
        ]);
      const assigns = assignRes.data?.results || assignRes.data || [];
      if (Array.isArray(assigns) && user?.email) {
        const myAssigns = assigns.filter((a: any) => a.user_email === user.email);
        setMySectionIds(myAssigns.map((a: any) => String(a.section)));
        if (myAssigns[0]?.shift_name) {
          const s = myAssigns[0];
          setMyShiftLabel(
            `${String(s.shift_name).replace(/_/g, " ")}${s.shift_start && s.shift_end ? ` (${s.shift_start}-${s.shift_end})` : ""}`
          );
        }
      }

      const sessData = sessRes.data?.results || sessRes.data || [];
      const rawOrd = ordRes.data as { results?: any[] } | any[];
      const ordData = Array.isArray(rawOrd) ? rawOrd : rawOrd?.results || [];
      const qrLabels = new Set<string>(
        ordData
          .filter(
            (o: any) =>
              o.source === "QR" &&
              o.status !== "BILLED" &&
              o.status !== "CANCELLED" &&
              getOrderTableLabel(o)
          )
          .map((o: any) => String(getOrderTableLabel(o)))
      );
      const readyLabels = new Set<string>(
        ordData
          .filter((o: any) => o.status === "READY" && getOrderTableLabel(o))
          .map((o: any) => String(getOrderTableLabel(o)))
      );
      const catList = catRes.data?.results || catRes.data || [];
      const itemList = itemRes.data?.results || itemRes.data || [];
      setQrTableLabels(qrLabels);
      setReadyTableLabels(readyLabels);
      setAllOrdersList(ordData);
      const todayCounterOrders = ordData.filter((o: any) => o.order_workflow === "COUNTER_TOKEN");
      setCounterOrdersToday(todayCounterOrders.slice(0, 30));
      const maxTokenToday = todayCounterOrders.reduce((max: number, o: any) => {
        const tn = Number(o.token_number || 0);
        return tn > max ? tn : max;
      }, 0);
      setCounterToken(maxTokenToday > 0 ? maxTokenToday + 1 : 1);
      void ordersApi
        .getTopMenuItems(activeBranchId || activeTenant.branch_ids?.[0])
        .then((topRes) => {
          setTopItemIds((topRes.data?.items || []).map((t) => t.menu_item_id));
        })
        .catch(() => {});
      setTables(tblData);
      setCategories(catList);
      setMenuItems(itemList);
      setActiveSessions(sessData);
      setServiceRequests(srvRes.data || []);

      saveFloorReadCache(activeTenant.tenant_id, {
        tables: tblData,
        categories: catList,
        menuItems: itemList,
        activeSessions: sessData,
        cachedAt: new Date().toISOString(),
      });

      const availList = availRes.data?.results || availRes.data || [];
      const aMap: Record<string, boolean> = {};
      availList.forEach((a: any) => {
        const itemId = a.item_id || (typeof a.item === "string" ? a.item : a.item?.id);
        if (itemId) aMap[itemId] = a.is_available;
      });
      setAvailabilityMap(aMap);

      // If preselected table in URL
      const preselect = searchParams.get("table");
      if (preselect && tblData.length > 0) {
        const found = tblData.find(
          (t: DiningTableItem) => t.id === preselect || t.label === preselect
        );
        if (found) handleSelectTable(found, sessData);
      }
    } catch {
      const cached = loadFloorReadCache(activeTenant.tenant_id);
      if (cached) {
        setTables(cached.tables || []);
        setCategories(cached.categories || []);
        setMenuItems(cached.menuItems || []);
        setActiveSessions(cached.activeSessions || []);
      } else {
        setErrorToast("Failed to load live floor operations.");
      }
    }
  };

  // Fast live refresh (tables, sessions, orders, service requests only — skips static menu/staff)
  const fetchLiveFloor = async () => {
    if (!activeTenant) return;
    try {
      const branchFilterId = activeBranchId || activeTenant.branch_ids?.[0];
      const branchQuery = branchFilterId ? { branch_id: branchFilterId } : undefined;
      const [tblRes, sessRes, srvRes, ordRes] = await Promise.all([
        usesTables
          ? apiClient.get<any>("/tables/", { params: branchQuery }).catch(() => null)
          : Promise.resolve(null),
        apiClient.get<any>("/sessions/", { params: branchQuery }).catch(() => null),
        ordersApi.getServiceRequests("PENDING").catch(() => null),
        ordersApi.getOrders(branchQuery).catch(() => null),
      ]);
      if (tblRes) {
        const tblData = tblRes.data?.results || tblRes.data || [];
        setTables(tblData);
      }
      if (sessRes) {
        setActiveSessions(sessRes.data?.results || sessRes.data || []);
      }
      if (srvRes) {
        setServiceRequests(unwrapList<ServiceRequest>(srvRes.data));
      }
      if (ordRes) {
        const rawOrd = ordRes.data as { results?: any[] } | any[];
        const ordData = Array.isArray(rawOrd) ? rawOrd : rawOrd?.results || [];
        setQrTableLabels(
          new Set<string>(
            ordData
              .filter(
                (o: any) =>
                  o.source === "QR" &&
                  o.status !== "BILLED" &&
                  o.status !== "CANCELLED" &&
                  getOrderTableLabel(o)
              )
              .map((o: any) => String(getOrderTableLabel(o)))
          )
        );
        setReadyTableLabels(
          new Set<string>(
            ordData
              .filter((o: any) => o.status === "READY" && getOrderTableLabel(o))
              .map((o: any) => String(getOrderTableLabel(o)))
          )
        );
        setAllOrdersList(ordData);
        setCounterOrdersToday(
          ordData.filter((o: any) => o.order_workflow === "COUNTER_TOKEN").slice(0, 30)
        );
      }
    } catch {
      // Non-fatal; keep existing floor state
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchLiveFloor();
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    let tick = 0;
    const interval = setInterval(() => {
      tick += 1;
      // Poll every 4s when WebSocket is disconnected; every 12s safety sync when connected
      if (!isLiveSyncConnected() || tick % 3 === 0) {
        void fetchLiveFloor();
      }
    }, 4000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTenant?.tenant_id, activeBranchId, usesTables]);

  useLiveSync(() => {
    void fetchLiveFloor();
    if (selectedSessionId) {
      void ordersApi
        .getTableSessionBill(selectedSessionId, true)
        .then((res) => setServerSessionBill(res.data))
        .catch(() => null);
    }
  });

  useEffect(() => {
    if (!selectedSessionId) {
      setServerSessionBill(null);
      return;
    }
    void ordersApi
      .getTableSessionBill(selectedSessionId, true)
      .then((res) => setServerSessionBill(res.data))
      .catch(() => setServerSessionBill(null));
  }, [selectedSessionId, allOrdersList.length]);

  const handleSeatGuests = async () => {
    if (!selectedTable) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post<any>("/table-sessions/open/", {
        table_id: selectedTable.id,
        guest_count: guestCount,
      });
      setSelectedSessionId(res.data.id);
      setSeatModalOpen(false);
      setSuccessToast(`Table ${selectedTable.label} seated with ${guestCount} guests.`);
      await fetchData();
      triggerLiveSync({ type: "order.created" });
      if (nativeApp) {
        setReviewOpen(false);
        if (usesTables) {
          setNativeStep("TABLES");
        }
      }
    } catch (err: any) {
      const msg =
        err.response?.data?.error?.message ||
        err.response?.data?.detail ||
        "Could not seat guests at this table.";
      setErrorToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransferTable = async () => {
    if (!selectedSessionId || !targetTableId) return;
    setSubmitting(true);
    try {
      await apiClient.post(`/sessions/${selectedSessionId}/transfer/`, {
        new_table_id: targetTableId,
      });
      setTransferModalOpen(false);
      setSuccessToast("Table session successfully transferred.");
      await fetchData();
      triggerLiveSync({ type: "order.created" });
      if (nativeApp) {
        setReviewOpen(false);
        if (usesTables) {
          setNativeStep("TABLES");
        }
      }
    } catch {
      setErrorToast("Could not transfer table session.");
    } finally {
      setSubmitting(false);
    }
  };

  const addToCart = (item: MenuItemData) => {
    const isAvail = availabilityMap[item.id] !== false && item.is_active;
    if (!isAvail) {
      setErrorToast(`'${item.name}' is sold out.`);
      return;
    }

    setCart((prev) => {
      const existing = prev.find((i) => i.menu_item_id === item.id);
      if (existing) {
        return prev.map((i) =>
          i.menu_item_id === item.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          id: item.id,
          menu_item_id: item.id,
          name: item.name,
          unit_price_paise: item.base_price_paise,
          quantity: 1,
          course: "MAIN",
          seat_number: activeCustomerSeat,
          notes: "",
        },
      ];
    });
  };

  const updateQuantity = (itemId: string, delta: number) => {
    setCart(
      (prev) =>
        prev
          .map((i) => {
            if (i.menu_item_id === itemId) {
              const newQty = i.quantity + delta;
              return newQty > 0 ? { ...i, quantity: newQty } : null;
            }
            return i;
          })
          .filter(Boolean) as CartItem[]
    );
  };

  const updateCourse = (itemId: string, course: "STARTER" | "MAIN" | "DESSERT" | "BEVERAGE") => {
    setCart((prev) => prev.map((i) => (i.menu_item_id === itemId ? { ...i, course } : i)));
  };

  const updateSeatNumber = (itemId: string, seatNumber: number | null) => {
    setCart((prev) =>
      prev.map((i) => (i.menu_item_id === itemId ? { ...i, seat_number: seatNumber } : i))
    );
  };

  const updateItemNotes = (itemId: string, notes: string) => {
    setCart((prev) => prev.map((i) => (i.menu_item_id === itemId ? { ...i, notes } : i)));
  };

  const cartTotalPaise = useMemo(
    () => cart.reduce((sum, item) => sum + item.unit_price_paise * item.quantity, 0),
    [cart]
  );

  const handleConfirmHoldCart = () => {
    if (cart.length === 0 || !activeTenant?.tenant_id) return;
    const defaultLabel =
      usesTables && selectedTable ? `Table ${selectedTable.label}` : `Counter #${counterToken}`;
    const entry: HeldPosCart = {
      id: `hold-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: defaultLabel,
      note: holdNoteInput.trim(),
      tableId: usesTables && selectedTable ? selectedTable.id : null,
      tableLabel: usesTables && selectedTable ? selectedTable.label : null,
      items: cart.map((c) => ({
        menu_item_id: c.menu_item_id,
        name: c.name,
        unit_price_paise: c.unit_price_paise,
        quantity: c.quantity,
        course: c.course,
        notes: c.notes,
        seat_number: c.seat_number ?? null,
      })),
      totalPaise: cartTotalPaise,
      heldAt: new Date().toISOString(),
    };
    saveHeldPosCart(activeTenant.tenant_id, entry);
    setCart([]);
    setOrderNotes("");
    setHoldNoteInput("");
    setHoldModalOpen(false);
    setSuccessToast(`Bill put on hold (${defaultLabel}${entry.note ? ` · ${entry.note}` : ""}).`);
  };

  const handleResumeHeldCart = (held: HeldPosCart) => {
    if (held.tableId && usesTables) {
      const matchedTable = tables.find((t) => t.id === held.tableId);
      if (matchedTable) {
        handleSelectTable(matchedTable);
      }
    }
    setCart(
      held.items.map((it) => ({
        id: it.menu_item_id,
        menu_item_id: it.menu_item_id,
        name: it.name,
        unit_price_paise: it.unit_price_paise,
        quantity: it.quantity,
        course: it.course,
        notes: it.notes || "",
        seat_number: it.seat_number ?? null,
      }))
    );
    removeHeldPosCart(activeTenant?.tenant_id, held.id);
    setHeldBillsModalOpen(false);
    setSuccessToast(`Resumed held bill (${held.label}).`);
  };

  const handleDiscardHeldCart = (heldId: string) => {
    removeHeldPosCart(activeTenant?.tenant_id, heldId);
  };

  const ensureTableSession = async (): Promise<string | null | undefined> => {
    let resolvedSessionId = selectedSessionId;
    if (usesTables && !resolvedSessionId && selectedTable) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setErrorToast("Please seat the table while online before queuing offline orders.");
        return undefined;
      }
      try {
        const seatRes = await apiClient.post<any>("/table-sessions/open/", {
          table_id: selectedTable.id,
          guest_count: guestCount || 2,
        });
        resolvedSessionId = seatRes.data.id;
        setSelectedSessionId(resolvedSessionId);
      } catch (seatErr: any) {
        setErrorToast(
          seatErr?.response?.data?.error?.message || "Could not auto-seat the selected table."
        );
        return undefined;
      }
    }
    return resolvedSessionId;
  };

  const buildOrderPayload = (resolvedSessionId: string | null | undefined, clientOrderId: string) => {
    const itemsPayload = cart.map((i) => ({
      menu_item_id: i.menu_item_id,
      quantity: i.quantity,
      course: i.course,
      seat_number: i.seat_number || null,
      is_fired: !(holdMains && i.course === "MAIN"),
      notes: i.notes,
    }));
    const resolvedBranchId = activeBranchId || activeTenant?.branch_ids?.[0];
    const trimmedNotes = orderNotes.trim();
    const finalNotes = isParcelMode
      ? trimmedNotes
        ? `[PARCEL] ${trimmedNotes}`
        : "[PARCEL]"
      : orderNotes;
    return {
      ...(resolvedBranchId ? { branch_id: resolvedBranchId } : {}),
      table_session_id: usesTables ? resolvedSessionId : null,
      token_number: null,
      order_workflow: (usesTables ? "TABLE_SERVICE" : "COUNTER_TOKEN") as
        | "TABLE_SERVICE"
        | "COUNTER_TOKEN",
      notes: finalNotes,
      idempotency_key: clientOrderId,
      items: itemsPayload,
    };
  };

  const handleFireOrder = async () => {
    if (cart.length === 0) return;
    if (usesTables && !selectedTable) {
      setErrorToast("Please select a table first.");
      return;
    }

    setSubmitting(true);
    const resolvedSessionId = await ensureTableSession();
    if (resolvedSessionId === undefined) {
      setSubmitting(false);
      return;
    }

    const clientOrderId = generateClientOrderId();
    const orderPayload = buildOrderPayload(resolvedSessionId, clientOrderId);

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueOfflineOrder({
        client_order_id: clientOrderId,
        tenant_id: activeTenant?.tenant_id || "default",
        table_label: usesTables ? selectedTable?.label : `Token #${counterToken}`,
        payload: {
          ...orderPayload,
          token_number: !usesTables ? counterToken : null,
        },
      });
      setSuccessToast("Offline: Order queued and will sync automatically when online.");
      setCart([]);
      setOrderNotes("");
      if (!usesTables) setCounterToken((prev) => prev + 1);
      setSubmitting(false);
      return;
    }

    try {
      const createdRes = await ordersApi.createOrder(orderPayload);
      const assignedToken = createdRes.data?.token_number;

      setSuccessToast(
        usesTables
          ? `Sent to kitchen. Order #${createdRes.data?.order_number || ""}`
          : `Counter Order fired for Token #${assignedToken ?? counterToken}!`
      );
      if (createdRes.data?.id) {
        const sentId = createdRes.data.id;
        setLastSentUndo({
          orderId: sentId,
          orderNumber: createdRes.data.order_number || "",
        });
        window.setTimeout(() => {
          setLastSentUndo((curr) => (curr?.orderId === sentId ? null : curr));
        }, 30000);
      }
      if (!usesTables && createdRes.data) {
        setLastTokenSlipOrder({
          order_number: createdRes.data.order_number,
          token_number: assignedToken ?? counterToken,
          placed_at: createdRes.data.placed_at,
          items:
            createdRes.data.items ||
            cart.map((c) => ({ item_name: c.name, quantity: c.quantity, notes: c.notes })),
        });
        setTokenSlipOpen(true);
      }
      setCart([]);
      setOrderNotes("");
      if (!usesTables) {
        setCounterToken((prev) =>
          typeof assignedToken === "number" ? assignedToken + 1 : prev + 1
        );
      }
      await fetchData();
      triggerLiveSync({ type: "order.created" });
      if (nativeApp) {
        setReviewOpen(false);
        if (usesTables) {
          setNativeStep("TABLES");
        }
      }
    } catch (err: unknown) {
      if (isOfflineNetworkError(err)) {
        enqueueOfflineOrder({
          client_order_id: clientOrderId,
          tenant_id: activeTenant?.tenant_id || "default",
          table_label: usesTables ? selectedTable?.label : `Token #${counterToken}`,
          payload: orderPayload,
        });
        setSuccessToast("Offline: Order queued and will sync automatically when online.");
        setCart([]);
        setOrderNotes("");
        if (!usesTables) setCounterToken((prev) => prev + 1);
      } else {
        setErrorToast(extractApiErrorMessage(err, "Failed to dispatch order."));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayAndPrintOrder = async () => {
    if (cart.length === 0) return;
    if (usesTables && !selectedTable) {
      setErrorToast("Please select a table first.");
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrorToast("Cannot settle & print bill while offline. Use Fire Order Only to queue.");
      return;
    }

    setSubmitting(true);
    const resolvedSessionId = await ensureTableSession();
    if (resolvedSessionId === undefined) {
      setSubmitting(false);
      return;
    }

    const clientOrderId = generateClientOrderId();
    const orderPayload = buildOrderPayload(resolvedSessionId, clientOrderId);

    try {
      const createdRes = await ordersApi.createOrder(orderPayload);
      const createdOrderId = createdRes.data?.id;
      const assignedToken = createdRes.data?.token_number;
      if (!createdOrderId) {
        throw new Error("Order created without ID.");
      }

      const cleanPhone = posCustomerPhone.trim();
      const settleRes = await ordersApi.settleOrder(createdOrderId, {
        payment_method: posPaymentMethod,
        amount_tendered_paise: cartTotalPaise,
        customer_phone: cleanPhone || undefined,
        keep_kitchen_open: true,
        notes: "Counter POS quick settle",
      });

      setPosSettledInvoice(settleRes.data);
      setPosWaPhone(cleanPhone);
      setPosWaResult(null);
      setPosReceiptOpen(true);

      setSuccessToast(
        usesTables
          ? `Paid & sent to kitchen! Bill #${settleRes.data?.invoice_number || ""}`
          : `Paid & sent! Token #${assignedToken ?? counterToken} · Bill #${settleRes.data?.invoice_number || ""}`
      );
      setCart([]);
      setOrderNotes("");
      setPosCustomerPhone("");
      if (!usesTables) {
        setCounterToken((prev) =>
          typeof assignedToken === "number" ? assignedToken + 1 : prev + 1
        );
      }
      await fetchData();
      triggerLiveSync({ type: "order.created" });
      if (nativeApp) {
        setReviewOpen(false);
        if (usesTables) {
          setNativeStep("TABLES");
        }
      }
    } catch (err: unknown) {
      setErrorToast(extractApiErrorMessage(err, "Failed to complete payment & print bill."));
    } finally {
      setSubmitting(false);
    }
  };

  // Filtered menu items
  const filteredMenuItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (availabilityMap[item.id] === false || !item.is_active) return false;
      if (selectedCategory !== "ALL") {
        const itemCategoryId =
          typeof item.category === "string" ? item.category : item.category?.id;
        if (String(itemCategoryId ?? "") !== String(selectedCategory)) return false;
      }
      if (selectedFoodType !== "ALL") {
        const itemFoodType = String(item.food_type || "").toUpperCase();
        if (selectedFoodType === "VEG") {
          if (itemFoodType !== "VEG" && itemFoodType !== "VEGAN") return false;
        } else if (itemFoodType !== selectedFoodType) {
          return false;
        }
      }
      if (query) {
        const matchesName = item.name.toLowerCase().includes(query);
        const matchesTa = item.name_ta?.toLowerCase().includes(query);
        const matchesCat = item.category_name?.toLowerCase().includes(query);
        if (!matchesName && !matchesTa && !matchesCat) return false;
      }
      return true;
    });
  }, [menuItems, availabilityMap, selectedCategory, selectedFoodType, searchQuery]);

  return (
    <div className="flex flex-col md:h-[calc(100vh-4rem)] md:overflow-hidden pb-20 md:pb-0 font-sans">
      {/* Toast notifications */}
      {successToast && (
        <div
          role="status"
          className="fixed top-20 right-4 max-w-[calc(100vw-2rem)] z-50 bg-emerald-700 text-white px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2 animate-in slide-in-from-top"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span className="text-sm font-semibold">{successToast}</span>
          {lastSentUndo && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await ordersApi.cancelOrder(lastSentUndo.orderId, "Waiter undo");
                  setLastSentUndo(null);
                  setSuccessToast("Order cancelled.");
                  await fetchData();
                  triggerLiveSync({ type: "order.status_changed" });
                } catch {
                  setErrorToast("Order already cooking and cannot be cancelled.");
                }
              }}
              className="ml-1 px-2.5 py-1 rounded bg-white text-[#0B1F3B] text-xs font-extrabold"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss success notification"
            onClick={() => setSuccessToast(null)}
            className="ml-2 font-bold min-h-[36px] min-w-[36px] flex items-center justify-center rounded hover:bg-white/15"
          >
            ×
          </button>
        </div>
      )}
      {errorToast && (
        <div
          role="alert"
          className="fixed top-20 right-4 max-w-[calc(100vw-2rem)] z-50 bg-destructive text-white px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2 animate-in slide-in-from-top"
        >
          <span className="text-sm font-semibold">{errorToast}</span>
          <button
            type="button"
            aria-label="Dismiss error notification"
            onClick={() => setErrorToast(null)}
            className="ml-2 font-bold min-h-[36px] min-w-[36px] flex items-center justify-center rounded hover:bg-white/15"
          >
            ×
          </button>
        </div>
      )}

      {/* Call Bell Alert Bar - Hidden per scope trim */}
      {false && serviceRequests.length > 0 && (
        <div className="bg-amber-500 text-white px-4 py-2 flex items-center justify-between text-xs font-bold animate-pulse">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4" />
            <span>
              {serviceRequests.length} active service call(s): Table{" "}
              {serviceRequests[0].table_label} requested {serviceRequests[0].request_type}
            </span>
          </div>
          <button
            onClick={async () => {
              await ordersApi.acknowledgeServiceRequest(serviceRequests[0].id);
              fetchData();
            }}
            className="bg-black/20 hover:bg-black/40 px-2.5 py-1 rounded text-white text-[11px]"
          >
            Acknowledge
          </button>
        </div>
      )}

      {/* Main 3-Column Split Screen (Web) OR 2-Step Native App Flow */}
      {nativeApp ? (
        <div className="flex-1 flex flex-col min-h-0" data-testid="native-waiter-pos">
          {!usesTables && nativeStep === "TABLES" ? (
            <div className="p-4 space-y-4 pb-24" data-testid="native-counter-home">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[20px] font-extrabold text-foreground">Counter orders</h2>
                <Button
                  type="button"
                  onClick={() => setNativeStep("TAKE_ORDER")}
                  className="min-h-[56px] px-5 rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base gap-2"
                >
                  <Plus className="h-5 w-5" />
                  New order
                </Button>
              </div>
              {counterOrdersToday.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  No counter tokens yet today. Tap New order to begin.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {counterOrdersToday.map((ord) => (
                    <div
                      key={ord.id}
                      className="rounded-2xl border border-border bg-card px-4 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-base font-extrabold text-foreground">
                          Token #{ord.daily_token || ord.token_number || ord.order_number}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {(ord.items || []).length} items · {ord.order_number}
                        </p>
                      </div>
                      <Badge variant="outline" className="text-xs font-bold">
                        {ord.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : usesTables && nativeStep === "TABLES" ? (
            <div className="p-3.5 space-y-3.5 pb-24">
              {/* Summary Filter Pills: Free N, Busy N, Ready N */}
              {(() => {
                const visibleTables =
                  mySectionIds.length > 0 && tableScope === "MINE"
                    ? tables.filter(
                        (t: any) => !t.section || mySectionIds.includes(String(t.section))
                      )
                    : tables;
                const getTblState = (tbl: DiningTableItem) => {
                  const openSess = activeSessions.find((s: any) => {
                    const sessTableId = typeof s.table === "object" ? s.table?.id : s.table;
                    return sessTableId === tbl.id && s.status === "OPEN";
                  });
                  const isReady = readyTableLabels.has(tbl.label);
                  const isCleaning = tbl.status === "CLEANING";
                  const isBusy = tbl.status === "OCCUPIED" || Boolean(openSess);
                  return { openSess, isReady, isCleaning, isBusy };
                };
                const freeCount = visibleTables.filter((t) => {
                  const st = getTblState(t);
                  return !st.isBusy && !st.isCleaning && !st.isReady;
                }).length;
                const busyCount = visibleTables.filter((t) => getTblState(t).isBusy).length;
                const readyCount = visibleTables.filter((t) => getTblState(t).isReady).length;

                const filtered = visibleTables.filter((t) => {
                  const st = getTblState(t);
                  if (nativeTableFilter === "FREE")
                    return !st.isBusy && !st.isCleaning && !st.isReady;
                  if (nativeTableFilter === "BUSY") return st.isBusy;
                  if (nativeTableFilter === "READY") return st.isReady;
                  return true;
                });

                return (
                  <>
                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setNativeTableFilter((prev) => (prev === "FREE" ? "ALL" : "FREE"))
                        }
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap ${
                          nativeTableFilter === "FREE"
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                        }`}
                      >
                        Free {freeCount}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setNativeTableFilter((prev) => (prev === "BUSY" ? "ALL" : "BUSY"))
                        }
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap ${
                          nativeTableFilter === "BUSY"
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                        }`}
                      >
                        Busy {busyCount}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setNativeTableFilter((prev) => (prev === "READY" ? "ALL" : "READY"))
                        }
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap ${
                          nativeTableFilter === "READY"
                            ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                            : "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                        }`}
                      >
                        Ready {readyCount}
                      </button>
                      <button
                        type="button"
                        aria-label="Refresh tables"
                        onClick={() => void handleManualRefresh()}
                        className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-bold border border-border bg-card text-foreground shrink-0"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        Refresh
                      </button>
                    </div>

                    {/* 2-Column Color-Coded Status Tiles (Option 1) */}
                    <div className="grid grid-cols-2 gap-3">
                      {filtered.map((tbl) => {
                        const { openSess, isReady, isCleaning, isBusy } = getTblState(tbl);
                        const startedIso = openSess?.opened_at || openSess?.created_at;
                        const busyMins = startedIso
                          ? Math.max(1, Math.floor((Date.now() - Date.parse(startedIso)) / 60000))
                          : null;
                        const busyLabel =
                          busyMins === null
                            ? "Busy"
                            : busyMins < 60
                              ? `Busy · ${busyMins} min`
                              : busyMins < 1440
                                ? `Busy · ${Math.floor(busyMins / 60)}h ${busyMins % 60}m`
                                : `Busy · ${Math.floor(busyMins / 1440)}d ${Math.floor((busyMins % 1440) / 60)}h`;
                        const accentBarClass = isReady
                          ? "bg-[#FF6A00]"
                          : isCleaning
                            ? "bg-amber-500"
                            : isBusy
                              ? "bg-blue-600"
                              : "bg-emerald-500";
                        const dotClass = isReady
                          ? "bg-[#FF6A00]"
                          : isCleaning
                            ? "bg-amber-500"
                            : isBusy
                              ? "bg-blue-600"
                              : "bg-emerald-500";
                        const cardStyle = isReady
                          ? "bg-card border-2 border-[#0B1F3B] dark:border-[#FF6A00]"
                          : isCleaning
                            ? "bg-card border-amber-200 dark:border-amber-800/70"
                            : isBusy
                              ? "bg-card border-blue-200 dark:border-blue-800/70"
                              : "bg-card border-emerald-200 dark:border-emerald-800/70";
                        const seatDotCount = Math.min(6, Math.max(1, tbl.capacity || 2));

                        return (
                          <button
                            key={tbl.id}
                            type="button"
                            onClick={() => handleSelectTable(tbl)}
                            className={`overflow-hidden rounded-2xl border text-left flex flex-col justify-between min-h-[112px] shadow-xs active:scale-[0.98] transition-all ${cardStyle}`}
                          >
                            <div className={`h-1.5 w-full ${accentBarClass}`} />
                            <div className="p-3 flex-1 flex flex-col justify-between gap-2 w-full">
                              <div className="flex items-center justify-between gap-1.5">
                                {isReady ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0B1F3B] text-white text-[10px] font-bold">
                                    <Bell className="h-2.5 w-2.5 text-[#FF6A00]" />
                                    Food ready
                                  </span>
                                ) : isCleaning ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                                    <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                                    Cleaning
                                  </span>
                                ) : isBusy ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-800 dark:text-blue-300 truncate">
                                    <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`} />
                                    <span className="truncate">{busyLabel}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                                    <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                                    Free
                                  </span>
                                )}
                                {qrTableLabels.has(tbl.label) && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#FF6A00] text-[#0B1F3B] text-[9px] font-black leading-none shrink-0">
                                    QR
                                  </span>
                                )}
                              </div>

                              <div className="text-lg font-extrabold text-[#0B1F3B] dark:text-white truncate leading-tight">
                                {tbl.label}
                              </div>

                              <div className="flex items-center justify-between pt-1.5 border-t border-border/50">
                                <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                                  <Users className="h-3 w-3 shrink-0" />
                                  {tbl.capacity} seats
                                </span>
                                <span className="flex items-center gap-0.5" aria-hidden="true">
                                  {Array.from({ length: seatDotCount }).map((_, idx) => (
                                    <span
                                      key={idx}
                                      className={`h-1.5 w-1.5 rounded-full opacity-70 ${dotClass}`}
                                    />
                                  ))}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>
          ) : nativeStep === "TABLE_DETAIL" && selectedTable ? (
            /* Stage 2.2: Table Detail */
            <div className="flex-1 flex flex-col min-h-0 pb-28" data-testid="native-table-detail">
              <div className="bg-[#0B1F3B] text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setNativeStep("TABLES")}
                  className="flex items-center gap-2 min-h-[44px] text-sm font-bold"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>
                    {selectedTable.label} · {guestCount} guests
                  </span>
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Refresh table"
                    onClick={() => void handleManualRefresh()}
                    className="p-2 rounded bg-white/10 text-white"
                  >
                    <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferModalOpen(true)}
                    className="text-xs font-bold text-[#FF6A00] px-2.5 py-1.5 rounded bg-white/10"
                  >
                    Transfer
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-4 overflow-y-auto">
                {(() => {
                  const tableOrders = allOrdersList.filter((o: any) => {
                    const ordSessionId = o.table_session_id || o.table_session;
                    const ordTableLabel = getOrderTableLabel(o);
                    return (
                      (selectedSessionId && ordSessionId === selectedSessionId) ||
                      (selectedTable.label &&
                        ordTableLabel === selectedTable.label &&
                        o.status !== "BILLED" &&
                        o.status !== "CANCELLED")
                    );
                  });
                  const runningEstimate = Number(serverSessionBill?.total_paise ?? 0);
                  const billTime = selectedSessionId ? billRequestedAtMap[selectedSessionId] : null;
                  const customerList = (serverSessionBill?.seat_subtotals || []).filter(
                    (s) => s.seat_number !== null && s.seat_number > 0
                  );

                  return (
                    <>
                      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold text-muted-foreground">
                              Running total (estimate)
                            </p>
                            <p className="text-2xl font-extrabold text-foreground tabular-nums">
                              {formatRupees(runningEstimate)}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              DEMO RECEIPT - NOT A TAX INVOICE
                            </p>
                          </div>
                          {billTime ? (
                            <span className="px-3 py-2 rounded-xl bg-blue-50 text-blue-900 border border-blue-200 text-xs font-bold">
                              Bill requested {billTime}
                            </span>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => {
                                setBillRequestSeat(null);
                                setRequestBillConfirmOpen(true);
                              }}
                              className="min-h-[48px] px-3.5 rounded-xl font-bold text-sm gap-1.5"
                            >
                              <Receipt className="h-4 w-4" />
                              Request bill
                            </Button>
                          )}
                        </div>
                        {runningEstimate > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={async () => {
                              if (!selectedSessionId) return;
                              try {
                                const res = await ordersApi.getTableSessionUpiQr(selectedSessionId);
                                setUpiQrUri(res.data.upi_uri);
                                setUpiQrLabel(res.data.label);
                                setUpiQrAmountPaise(res.data.amount_paise);
                                setUpiQrOpen(true);
                              } catch {
                                setUpiQrUri("");
                                setUpiQrLabel(`Table ${selectedTable.label}`);
                                setUpiQrAmountPaise(runningEstimate);
                                setUpiQrOpen(true);
                              }
                            }}
                            className="w-full min-h-[44px] rounded-xl font-bold text-xs gap-2 border-dashed"
                          >
                            <QrCode className="h-4 w-4 text-[#FF6A00]" />
                            Show UPI QR ({formatRupees(runningEstimate)})
                          </Button>
                        )}
                      </div>

                      {customerList.length > 0 && (
                        <div className="rounded-2xl border border-border bg-card p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                              <Users className="h-3.5 w-3.5 text-[#FF6A00]" />
                              Split by Customer ({customerList.length})
                            </h3>
                          </div>
                          <div className="space-y-2">
                            {customerList.map((seatInfo) => {
                              const seat = Number(seatInfo.seat_number);
                              return (
                                <div
                                  key={seat}
                                  className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2"
                                >
                                  <div>
                                    <p className="text-sm font-extrabold text-foreground">
                                      {seatInfo.label}
                                    </p>
                                    <p className="text-xs text-muted-foreground tabular-nums">
                                      {seatInfo.items_count} items ·{" "}
                                      {formatRupees(seatInfo.subtotal_paise)}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setUpiQrLabel(
                                          `Table ${selectedTable.label} · Customer ${seat}`
                                        );
                                        setUpiQrAmountPaise(seatInfo.subtotal_paise);
                                        setUpiQrOpen(true);
                                      }}
                                      className="h-9 px-2.5 rounded-lg text-xs font-bold gap-1"
                                    >
                                      <QrCode className="h-3.5 w-3.5 text-[#FF6A00]" />
                                      UPI
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setBillRequestSeat(seat);
                                        setRequestBillConfirmOpen(true);
                                      }}
                                      className="h-9 px-2.5 rounded-lg text-xs font-bold gap-1"
                                    >
                                      <Receipt className="h-3.5 w-3.5" />
                                      Bill
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <Button
                        type="button"
                        onClick={() => setNativeStep("TAKE_ORDER")}
                        className="w-full min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base gap-2"
                      >
                        <Plus className="h-5 w-5" />
                        Add items
                      </Button>

                      <div className="space-y-2.5">
                        <h3 className="text-sm font-extrabold text-foreground">
                          Rounds ({tableOrders.length})
                        </h3>
                        {tableOrders.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                            No dishes ordered yet. Tap Add items above.
                          </div>
                        ) : (
                          tableOrders.map((ord: any, idx: number) => (
                            <div
                              key={ord.id}
                              className="rounded-2xl border border-border bg-card p-3.5 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-extrabold">
                                  Round {idx + 1} · {ord.order_number}
                                </span>
                                <Badge variant="outline" className="text-xs font-bold">
                                  {ord.status}
                                </Badge>
                              </div>
                              <div className="space-y-1">
                                {(ord.items || []).map((it: any, iIdx: number) => (
                                  <div
                                    key={it.id || iIdx}
                                    className="text-xs text-muted-foreground"
                                  >
                                    <span className="font-semibold text-foreground">
                                      {it.quantity}× {it.item_name}
                                    </span>
                                    {it.seat_number ? (
                                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300 text-[10px] font-bold">
                                        Customer {it.seat_number}
                                      </span>
                                    ) : null}
                                    {it.notes ? (
                                      <span className="block text-[11px] text-amber-700 dark:text-amber-400 font-medium pl-2">
                                        Note: {it.notes}
                                      </span>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                              {ord.notes ? (
                                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 rounded-lg">
                                  Kitchen note: {ord.notes}
                                </p>
                              ) : null}
                            </div>
                          ))
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              <BottomSheet
                open={requestBillConfirmOpen}
                onClose={() => setRequestBillConfirmOpen(false)}
                title={
                  billRequestSeat
                    ? `Request bill · ${selectedTable.label} (Customer ${billRequestSeat})`
                    : `Request bill for ${selectedTable.label}?`
                }
              >
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    {billRequestSeat
                      ? `Notifies the cashier to split and print Customer ${billRequestSeat}'s bill while other guests stay seated.`
                      : "Notifies the cashier to prepare and print the guest bill."}
                  </p>
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-muted-foreground">
                      Guest payment preference
                    </p>
                    <div className="grid grid-cols-4 gap-2">
                      {(["UPI", "CASH", "CARD", "SPLIT"] as const).map((pref) => (
                        <button
                          key={pref}
                          type="button"
                          onClick={() => setBillPaymentHint(pref)}
                          className={`min-h-[44px] rounded-xl text-xs font-extrabold border transition-all ${
                            billPaymentHint === pref
                              ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                              : "bg-card text-foreground border-border"
                          }`}
                        >
                          {pref === "CASH"
                            ? "Cash"
                            : pref === "CARD"
                              ? "Card"
                              : pref === "SPLIT"
                                ? "Split"
                                : "UPI"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setRequestBillConfirmOpen(false)}
                      className="flex-1 min-h-[52px] rounded-xl font-bold text-sm"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      disabled={submitting}
                      onClick={async () => {
                        setSubmitting(true);
                        try {
                          await ordersApi.requestServiceCall(selectedTable.id, "BILL");
                          const nowStr = new Date().toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          });
                          if (selectedSessionId && !billRequestSeat) {
                            setBillRequestedAtMap((prev) => ({
                              ...prev,
                              [selectedSessionId]: nowStr,
                            }));
                          }
                          setRequestBillConfirmOpen(false);
                          setSuccessToast(
                            billRequestSeat
                              ? `Bill requested for ${selectedTable.label} · Customer ${billRequestSeat} (${billPaymentHint})`
                              : `Bill requested for ${selectedTable.label} (${billPaymentHint})`
                          );
                          triggerLiveSync({ type: "table.updated" });
                        } catch {
                          setErrorToast("Could not send bill request.");
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                      className="flex-1 min-h-[52px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-sm"
                    >
                      {submitting ? "Sending..." : "Request bill"}
                    </Button>
                  </div>
                </div>
              </BottomSheet>

              <UpiQrSheet
                open={upiQrOpen}
                onClose={() => setUpiQrOpen(false)}
                venueName={activeTenant?.tenant_name || "ServeMyFood"}
                label={upiQrLabel || `Table ${selectedTable.label}`}
                amountPaise={upiQrAmountPaise}
                upiUri={upiQrUri}
              />
            </div>
          ) : (
            /* Screen 4: Take Order */
            <div className="flex-1 flex flex-col min-h-0 pb-28">
              {/* Deep Navy Sub-header */}
              <div className="bg-[#0B1F3B] text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    usesTables && setNativeStep(selectedSessionId ? "TABLE_DETAIL" : "TABLES")
                  }
                  className="flex items-center gap-2 min-h-[36px] text-sm font-bold"
                >
                  {usesTables && <ArrowLeft className="h-4 w-4" />}
                  <span>
                    {usesTables
                      ? `${selectedTable?.label || "Table"} · ${guestCount} guests`
                      : `Counter · Token #${counterToken}`}
                  </span>
                </button>
                {usesTables && selectedSessionId && (
                  <button
                    type="button"
                    onClick={() => setTransferModalOpen(true)}
                    className="text-xs font-semibold text-[#FF6A00] px-2 py-1 rounded bg-white/10"
                  >
                    Transfer
                  </button>
                )}
              </div>

              {/* Search + Category Pills */}
              <div className="p-3.5 space-y-2.5 border-b border-border bg-card">
                {usesTables && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <span className="text-[11px] font-bold text-muted-foreground shrink-0 mr-0.5">
                      For:
                    </span>
                    {[
                      { label: "Whole Table", value: null as number | null },
                      { label: "Customer 1", value: 1 as number | null },
                      { label: "Customer 2", value: 2 as number | null },
                      { label: "Customer 3", value: 3 as number | null },
                      { label: "Customer 4", value: 4 as number | null },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setActiveCustomerSeat(opt.value)}
                        className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap border transition-colors ${
                          activeCustomerSeat === opt.value
                            ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                            : "bg-muted/40 text-muted-foreground border-border"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search dish"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-11 rounded-xl text-sm"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory("ALL")}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                      selectedCategory === "ALL"
                        ? "bg-[#0B1F3B] text-white"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    All
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                        selectedCategory === cat.id
                          ? "bg-[#0B1F3B] text-white"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
                {topItemIds.length > 0 && searchQuery === "" && selectedCategory === "ALL" && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                      Recent
                    </p>
                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                      {topItemIds
                        .map((id) => menuItems.find((m) => m.id === id))
                        .filter((m): m is MenuItemData => Boolean(m))
                        .map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => addToCart(item)}
                            className="min-h-[44px] px-3 rounded-xl border border-border bg-background text-xs font-bold whitespace-nowrap hover:border-[#FF6A00]"
                          >
                            + {item.name}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Single-Column Dish Rows */}
              <div className="flex-1 overflow-y-auto divide-y divide-border bg-card">
                {filteredMenuItems.map((item) => {
                  const isOutOfStock = availabilityMap[item.id] === false;
                  const inCart = cart.find((c) => c.menu_item_id === item.id);
                  const isVeg = item.food_type === "VEG" || item.food_type === "VEGAN";

                  return (
                    <div
                      key={item.id}
                      className={`px-4 py-3.5 flex items-center justify-between gap-3 ${
                        isOutOfStock ? "opacity-50" : ""
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-14 w-14 rounded-xl overflow-hidden shrink-0 bg-muted/50 border border-border flex items-center justify-center">
                          {item.is_combo ? (
                            <ComboImageCollage
                              customImage={item.image_card || item.image_thumb}
                              comboItems={item.combo_items || []}
                              alt={item.name}
                              className="w-full h-full"
                            />
                          ) : item.image_thumb || item.image_card || item.image_original ? (
                            <img
                              src={resolveMediaUrl(
                                item.image_thumb || item.image_card || item.image_original
                              )}
                              alt={item.name}
                              loading="lazy"
                              className="w-full h-full object-cover"
                              style={{
                                objectPosition: `${item.image_focus_x ?? 50}% ${item.image_focus_y ?? 50}%`,
                              }}
                            />
                          ) : (
                            <Utensils className="h-5 w-5 text-muted-foreground/40" />
                          )}
                        </div>
                        <span
                          className={`mt-0.5 h-3.5 w-3.5 rounded-xs border flex items-center justify-center shrink-0 ${
                            isVeg ? "border-emerald-600" : "border-rose-600"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isVeg ? "bg-emerald-600" : "bg-rose-600"
                            }`}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-bold text-foreground truncate">
                              {item.name}
                            </p>
                            {item.is_combo && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FF6A00]/15 text-[#FF6A00] text-[10px] font-black shrink-0">
                                COMBO
                              </span>
                            )}
                          </div>
                          {isOutOfStock ? (
                            <p className="text-xs font-semibold text-rose-600">Sold out</p>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              {isVeg ? "Veg" : "Non-veg"} · {formatRupees(item.base_price_paise)}
                            </p>
                          )}
                        </div>
                      </div>

                      {!isOutOfStock && (
                        <div className="shrink-0">
                          {inCart ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={`Decrease ${item.name}`}
                                onClick={() => updateQuantity(item.id, -1)}
                                className="h-9 w-9 rounded-xl border border-border bg-background flex items-center justify-center font-bold"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <span className="w-5 text-center text-sm font-extrabold">
                                {inCart.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase ${item.name}`}
                                onClick={() => updateQuantity(item.id, 1)}
                                className="h-11 w-11 rounded-xl bg-[#FF6A00] text-[#0B1F3B] flex items-center justify-center font-bold"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Add ${item.name}`}
                              onClick={() => addToCart(item)}
                              className="h-12 w-12 rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] flex items-center justify-center font-bold shadow-xs"
                            >
                              <Plus className="h-5 w-5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Sticky Dark Navy Review Bar */}
              {cart.length > 0 && (
                <div
                  className="fixed left-3 right-3 z-30 flex items-center justify-between gap-3 rounded-2xl bg-[#0B1F3B] text-white px-4 py-3 shadow-xl border border-white/10"
                  style={{ bottom: "calc(72px + env(safe-area-inset-bottom))" }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold truncate">
                      {cart.reduce((s, i) => s + i.quantity, 0)} items ·{" "}
                      {formatRupees(cartTotalPaise)}
                    </p>
                    <p className="text-[11px] text-white/75">estimate</p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => setReviewOpen(true)}
                    className="min-h-[56px] px-5 rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-sm shrink-0"
                  >
                    Review
                  </Button>
                </div>
              )}

              {/* Review & Send to Kitchen Dialog */}
              <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
                <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>
                      {usesTables
                        ? `Review Order · ${selectedTable?.label || "Table"}`
                        : `Review Counter Order`}
                    </DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3 py-2">
                    {cart.map((line) => (
                      <div
                        key={line.menu_item_id}
                        className="p-3 rounded-xl border border-border space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm">{line.name}</span>
                          <span className="text-sm font-extrabold">
                            ×{line.quantity} · {formatRupees(line.unit_price_paise * line.quantity)}
                          </span>
                        </div>
                        {usesTables && (
                          <div className="flex items-center gap-1 overflow-x-auto">
                            {[null, 1, 2, 3, 4].map((seatVal) => (
                              <button
                                key={String(seatVal)}
                                type="button"
                                onClick={() => updateSeatNumber(line.menu_item_id, seatVal)}
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${
                                  (line.seat_number ?? null) === seatVal
                                    ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                                    : "bg-muted/30 text-muted-foreground border-border"
                                }`}
                              >
                                {seatVal === null ? "Table" : `Cust ${seatVal}`}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          {["Less Spicy", "No Onion/Garlic", "Extra Crispy", "Jain", "Parcel"].map(
                            (chip) => {
                              const active = (line.notes || "").includes(chip);
                              return (
                                <button
                                  key={chip}
                                  type="button"
                                  onClick={() => {
                                    const current = line.notes || "";
                                    const next = active
                                      ? current
                                          .split(",")
                                          .map((s) => s.trim())
                                          .filter((s) => s && s !== chip)
                                          .join(", ")
                                      : current
                                        ? `${current}, ${chip}`
                                        : chip;
                                    updateItemNotes(line.menu_item_id, next);
                                  }}
                                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                                    active
                                      ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                                      : "bg-muted/40 text-muted-foreground border-border"
                                  }`}
                                >
                                  {chip}
                                </button>
                              );
                            }
                          )}
                        </div>
                        <Input
                          value={line.notes || ""}
                          maxLength={100}
                          onChange={(e) => updateItemNotes(line.menu_item_id, e.target.value)}
                          placeholder="Custom prep note (e.g. no peanuts, less oil)"
                          className="h-10 rounded-lg text-xs"
                        />
                      </div>
                    ))}
                    <div className="space-y-1 pt-1">
                      <label className="text-xs font-bold text-muted-foreground">
                        Kitchen note for whole order (optional)
                      </label>
                      <Input
                        value={orderNotes}
                        maxLength={300}
                        onChange={(e) => setOrderNotes(e.target.value)}
                        placeholder="e.g. Serve starters first, birthday cake later"
                        className="h-10 rounded-lg text-xs"
                      />
                    </div>
                  </div>
                  <DialogFooter className="gap-2">
                    <Button
                      variant="outline"
                      className="min-h-[48px]"
                      onClick={() => setReviewOpen(false)}
                    >
                      Back
                    </Button>
                    <Button
                      className="min-h-[56px] bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold flex-1"
                      disabled={submitting}
                      onClick={handleFireOrder}
                    >
                      <Send className="h-4 w-4 mr-1.5" />
                      {submitting ? "Sending..." : "Send to kitchen"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          )}

          {/* Stage 1.4 Native Bottom Sheets: Seat Guests, Mark Free, Reserved */}
          <BottomSheet
            open={Boolean(seatSheetTable)}
            onClose={() => setSeatSheetTable(null)}
            title={seatSheetTable ? `Seat ${seatSheetTable.label}` : "Seat guests"}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-base font-bold text-foreground">Guests</span>
              <QtyStepper
                value={guestCount}
                itemName="guests"
                onDecrement={() => setGuestCount((g) => Math.max(1, g - 1))}
                onIncrement={() => setGuestCount((g) => Math.min(20, g + 1))}
              />
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                if (!seatSheetTable) return;
                setSubmitting(true);
                try {
                  const res = await apiClient.post<any>("/table-sessions/open/", {
                    table_id: seatSheetTable.id,
                    guest_count: guestCount,
                  });
                  setSelectedTable(seatSheetTable);
                  setSelectedSessionId(res.data.id);
                  setSeatSheetTable(null);
                  setNativeStep("TAKE_ORDER");
                  await fetchData();
                } catch {
                  setErrorToast("Could not seat guests.");
                } finally {
                  setSubmitting(false);
                }
              }}
              className="w-full min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base"
            >
              {submitting ? "Seating..." : "Seat guests"}
            </button>
          </BottomSheet>

          <ConfirmSheet
            open={Boolean(cleaningConfirmTable)}
            onClose={() => setCleaningConfirmTable(null)}
            title={cleaningConfirmTable ? `${cleaningConfirmTable.label} · Cleaning` : "Mark free"}
            description="Mark this table as clean and ready for new guests?"
            confirmLabel="Mark free"
            busy={submitting}
            onConfirm={async () => {
              if (!cleaningConfirmTable) return;
              setSubmitting(true);
              try {
                await apiClient.patch(`/tables/${cleaningConfirmTable.id}/`, {
                  status: "AVAILABLE",
                });
                setCleaningConfirmTable(null);
                await fetchData();
                triggerLiveSync({ type: "table.updated" });
              } catch {
                setErrorToast("Could not mark table free.");
              } finally {
                setSubmitting(false);
              }
            }}
          />

          <BottomSheet
            open={Boolean(reservedInfoTable)}
            onClose={() => setReservedInfoTable(null)}
            title={reservedInfoTable ? `${reservedInfoTable.label} · Reserved` : "Reserved"}
          >
            <p className="text-sm text-muted-foreground">
              Capacity: {reservedInfoTable?.capacity || 2} guests. Tap below when the reserved party
              arrives.
            </p>
            <button
              type="button"
              onClick={() => {
                const tbl = reservedInfoTable;
                setReservedInfoTable(null);
                if (tbl) {
                  setGuestCount(Math.min(20, Math.max(1, tbl.capacity || 2)));
                  setSeatSheetTable(tbl);
                }
              }}
              className="w-full min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base"
            >
              Seat guests
            </button>
          </BottomSheet>
        </div>
      ) : (
        <div className="flex-1 grid grid-cols-12 gap-0 md:overflow-hidden">
          {/* COLUMN 1: Tables or Counter Selector (3 of 12 cols) */}
          <div className="col-span-12 md:col-span-3 md:border-r border-b md:border-b-0 border-border bg-card/60 p-4 flex flex-col md:h-full md:overflow-hidden">
            <div className="flex flex-col gap-2 pb-3 border-b border-border">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  {usesTables ? (
                    <Layers className="h-4 w-4 text-[#C2410C] dark:text-[#FF6A00]" />
                  ) : (
                    <Zap className="h-4 w-4 text-[#C2410C] dark:text-[#FF6A00]" />
                  )}
                  {usesTables ? "Floor Tables" : "Counter Orders"}
                </h2>
                <div className="flex items-center gap-1.5">
                  <div
                    className="inline-flex items-center rounded-md bg-muted p-0.5 border border-border"
                    role="group"
                    aria-label="POS order mode"
                    data-testid="pos-mode-toggle"
                  >
                    {hasTablesConfigured && (
                      <button
                        type="button"
                        onClick={() => setPosOrderMode("tables")}
                        className={`px-2 py-1 text-[11px] font-bold rounded transition-colors ${
                          usesTables
                            ? "bg-background text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Tables
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPosOrderMode("token")}
                      className={`px-2 py-1 text-[11px] font-bold rounded transition-colors ${
                        !usesTables && !isParcelMode
                          ? "bg-[#FF6A00] text-white shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Token #
                    </button>
                    <button
                      type="button"
                      onClick={() => setPosOrderMode("parcel")}
                      className={`px-2 py-1 text-[11px] font-bold rounded transition-colors ${
                        isParcelMode
                          ? "bg-emerald-600 text-white shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Parcel
                    </button>
                  </div>
                  {usesTables && selectedSessionId && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-[36px] text-xs gap-1"
                      onClick={() => setTransferModalOpen(true)}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer
                    </Button>
                  )}
                </div>
              </div>
              {myShiftLabel && (
                <div className="px-2.5 py-1 rounded bg-[#FF6A00]/10 border border-[#FF6A00]/30 text-xs font-semibold text-[#0B1F3B] dark:text-amber-200 w-fit">
                  Shift: {myShiftLabel}
                </div>
              )}
            </div>

            {usesTables ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                {mySectionIds.length > 0 && (
                  <div className="flex items-center gap-1 pt-2">
                    <button
                      type="button"
                      onClick={() => setTableScope("MINE")}
                      className={`flex-1 py-1 rounded text-xs font-semibold min-h-[30px] border ${
                        tableScope === "MINE"
                          ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                          : "bg-card text-muted-foreground border-border"
                      }`}
                    >
                      My Sections
                    </button>
                    <button
                      type="button"
                      onClick={() => setTableScope("ALL")}
                      className={`flex-1 py-1 rounded text-xs font-semibold min-h-[30px] border ${
                        tableScope === "ALL"
                          ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                          : "bg-card text-muted-foreground border-border"
                      }`}
                    >
                      All Tables
                    </button>
                  </div>
                )}
                {(() => {
                  const scopedTables =
                    mySectionIds.length > 0 && tableScope === "MINE"
                      ? tables.filter(
                          (t: any) => !t.section || mySectionIds.includes(String(t.section))
                        )
                      : tables;
                  const isTblOccupied = (tbl: DiningTableItem) => {
                    const hasOpenSession = Boolean(
                      activeSessions.find((s: any) => {
                        const sessTableId = typeof s.table === "object" ? s.table?.id : s.table;
                        return sessTableId === tbl.id && s.status === "OPEN";
                      })
                    );
                    return tbl.status === "OCCUPIED" || hasOpenSession;
                  };
                  const busyTablesCount = scopedTables.filter((t) => isTblOccupied(t)).length;
                  const freeTablesCount = scopedTables.filter(
                    (t) => !isTblOccupied(t) && t.status !== "CLEANING"
                  ).length;
                  const visibleDesktopTables = scopedTables.filter((t) => {
                    if (desktopTableFilter === "FREE") {
                      return !isTblOccupied(t) && t.status !== "CLEANING";
                    }
                    if (desktopTableFilter === "BUSY") {
                      return isTblOccupied(t);
                    }
                    return true;
                  });

                  return (
                    <>
                      <div className="flex items-center gap-1.5 pt-2.5 pb-1">
                        <button
                          type="button"
                          onClick={() => setDesktopTableFilter("ALL")}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                            desktopTableFilter === "ALL"
                              ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                              : "bg-card text-muted-foreground border-border hover:text-foreground"
                          }`}
                        >
                          All ({scopedTables.length})
                        </button>
                        <button
                          type="button"
                          data-testid="desktop-table-filter-free"
                          onClick={() =>
                            setDesktopTableFilter((prev) => (prev === "FREE" ? "ALL" : "FREE"))
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                            desktopTableFilter === "FREE"
                              ? "bg-emerald-600 text-white border-emerald-600"
                              : "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800"
                          }`}
                        >
                          Free ({freeTablesCount})
                        </button>
                        <button
                          type="button"
                          data-testid="desktop-table-filter-busy"
                          onClick={() =>
                            setDesktopTableFilter((prev) => (prev === "BUSY" ? "ALL" : "BUSY"))
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                            desktopTableFilter === "BUSY"
                              ? "bg-rose-600 text-white border-rose-600"
                              : "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800"
                          }`}
                        >
                          Busy ({busyTablesCount})
                        </button>
                      </div>
                      <div className="flex-1 overflow-y-auto pt-2 grid grid-cols-2 content-start auto-rows-max gap-2.5 pr-1">
                        {visibleDesktopTables.map((tbl) => {
                          const isSelected = selectedTable?.id === tbl.id;
                          const isOccupied = isTblOccupied(tbl);
                          const isCleaning = tbl.status === "CLEANING";
                          const isReady = readyTableLabels.has(tbl.label);
                          const accentBarClass = isSelected
                            ? "bg-[#FF6A00]"
                            : isReady
                              ? "bg-[#FF6A00]"
                              : isOccupied
                                ? "bg-rose-500"
                                : isCleaning
                                  ? "bg-sky-500"
                                  : "bg-emerald-500";
                          const dotClass = isReady
                            ? "bg-[#FF6A00]"
                            : isOccupied
                              ? "bg-rose-500"
                              : isCleaning
                                ? "bg-sky-500"
                                : "bg-emerald-500";
                          const cardClass = isSelected
                            ? "border-[#FF6A00] ring-2 ring-[#FF6A00]/25 bg-orange-50/40 dark:bg-orange-950/20"
                            : isOccupied
                              ? "border-rose-200 bg-card hover:border-rose-300 dark:border-rose-900/60"
                              : isCleaning
                                ? "border-sky-200 bg-card hover:border-sky-300 dark:border-sky-900/60"
                                : "border-border bg-card hover:border-[#FF6A00]/50";
                          const seatDotCount = Math.min(6, Math.max(1, tbl.capacity || 2));

                          return (
                            <button
                              key={tbl.id}
                              onClick={() => handleSelectTable(tbl)}
                              className={`overflow-hidden rounded-xl border text-left flex flex-col justify-between transition-all min-h-[104px] shadow-xs ${cardClass}`}
                            >
                              <div className={`h-1.5 w-full ${accentBarClass}`} />
                              <div className="p-2.5 flex-1 flex flex-col justify-between gap-2 w-full">
                                <div className="flex items-center justify-between gap-1.5">
                                  <span
                                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                                      isReady
                                        ? "text-[#C2410C] dark:text-[#FF6A00]"
                                        : isOccupied
                                          ? "text-rose-700 dark:text-rose-300"
                                          : isCleaning
                                            ? "text-sky-700 dark:text-sky-300"
                                            : "text-emerald-700 dark:text-emerald-300"
                                    }`}
                                  >
                                    <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`} />
                                    {isReady
                                      ? "Ready"
                                      : isOccupied
                                        ? "Occupied"
                                        : isCleaning
                                          ? "Cleaning"
                                          : "Free"}
                                  </span>
                                  {qrTableLabels.has(tbl.label) && (
                                    <span className="px-1.5 py-0.5 text-[9px] font-black leading-none rounded bg-[#FF6A00] text-[#0B1F3B] shrink-0">
                                      QR
                                    </span>
                                  )}
                                </div>

                                <div className="font-heading font-extrabold text-base text-foreground truncate leading-snug">
                                  {tbl.label}
                                </div>

                                <div className="flex items-center justify-between pt-1.5 border-t border-border/50">
                                  <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                                    <Users className="h-3 w-3 shrink-0" /> {tbl.capacity} seats
                                  </span>
                                  <span className="flex items-center gap-0.5" aria-hidden="true">
                                    {Array.from({ length: seatDotCount }).map((_, idx) => (
                                      <span
                                        key={idx}
                                        className={`h-1.5 w-1.5 rounded-full opacity-70 ${dotClass}`}
                                      />
                                    ))}
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-4 pt-4">
                <div className="p-4 rounded-xl border border-border bg-card text-center">
                  <span className="text-xs text-muted-foreground">Active Daily Token</span>
                  <div className="text-3xl font-extrabold text-[#0B1F3B] dark:text-[#FF6A00] mt-1">
                    #{counterToken}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {activeTenant?.tenant_name || "Main"} Takeaway Counter
                  </span>
                </div>
                <Button
                  variant="outline"
                  className="w-full text-xs font-semibold"
                  onClick={() => setCounterToken((prev) => prev + 1)}
                >
                  + Next Token Sequence
                </Button>
                {lastTokenSlipOrder && (
                  <Button
                    type="button"
                    onClick={() => setTokenSlipOpen(true)}
                    data-testid="open-last-token-slip-btn"
                    className="w-full min-h-[44px] bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold text-xs gap-1.5"
                  >
                    <Receipt className="h-4 w-4" />
                    Print Last Token Slip (#{lastTokenSlipOrder.token_number})
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* COLUMN 2: Menu Catalog Picker (5 of 12 cols) */}
          <div className="col-span-12 md:col-span-5 md:border-r border-b md:border-b-0 border-border p-4 flex flex-col md:h-full md:overflow-hidden bg-background">
            {/* Search & Food Type Filter */}
            <div className="flex gap-2 pb-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  aria-label="Search menu items"
                  placeholder="Search dish or தமிழ்..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-10 text-xs"
                />
              </div>
              <select
                aria-label="Filter menu by diet type"
                value={selectedFoodType}
                onChange={(e) => setSelectedFoodType(e.target.value)}
                className="h-10 px-2.5 rounded-md border border-input bg-card text-xs font-semibold"
              >
                <option value="ALL">All Diets</option>
                <option value="VEG">Veg Only</option>
                <option value="NON_VEG">Non-Veg</option>
                <option value="EGG">Egg</option>
                <option value="VEGAN">Vegan</option>
              </select>
            </div>

            {/* Categories Tab Rail */}
            <div className="flex gap-1.5 overflow-x-auto pb-2 scrollbar-none">
              <button
                onClick={() => setSelectedCategory("ALL")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  selectedCategory === "ALL"
                    ? "bg-[#0A192F] text-white dark:bg-white dark:text-black"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                All Items
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCategory(c.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    selectedCategory === c.id
                      ? "bg-[#0A192F] text-white dark:bg-white dark:text-black"
                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            {/* Menu Items Grid */}
            <div className="flex-1 overflow-y-auto pt-2 grid grid-cols-2 xl:grid-cols-3 content-start auto-rows-max gap-3 pr-1">
              {filteredMenuItems.length === 0 ? (
                <div className="col-span-full py-12 text-center border border-dashed border-border rounded-xl bg-muted/20 space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    No dishes match the active category or diet filter.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedCategory("ALL");
                      setSelectedFoodType("ALL");
                      setSearchQuery("");
                    }}
                    className="h-8 text-xs font-bold"
                  >
                    Reset filters
                  </Button>
                </div>
              ) : (
                filteredMenuItems.map((item) => {
                  const isAvail = availabilityMap[item.id] !== false && item.is_active;
                  const imgSrc = resolveMediaUrl(
                    item.image_card || item.image_thumb || item.image_original
                  );
                  return (
                    <div
                      key={item.id}
                      onClick={() => isAvail && addToCart(item)}
                      className={`group rounded-xl border overflow-hidden flex flex-col justify-between transition-all cursor-pointer ${
                        !isAvail
                          ? "opacity-50 bg-muted/40 cursor-not-allowed border-dashed"
                          : "bg-card hover:border-[#FF6A00] hover:shadow-sm"
                      }`}
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted/40 border-b border-border/50 flex items-center justify-center shrink-0">
                        {item.is_combo ? (
                          <ComboImageCollage
                            customImage={item.image_card || item.image_thumb}
                            comboItems={item.combo_items || []}
                            alt={item.name}
                            className="w-full h-full"
                          />
                        ) : imgSrc ? (
                          <img
                            src={imgSrc}
                            alt={item.name}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            style={{
                              objectPosition: `${item.image_focus_x ?? 50}% ${item.image_focus_y ?? 50}%`,
                            }}
                          />
                        ) : (
                          <Utensils className="h-7 w-7 text-muted-foreground/35" />
                        )}
                        <span
                          className={`absolute top-2 left-2 text-[10px] font-bold px-1.5 py-0.5 rounded shadow-xs ${
                            item.food_type === "VEG" || item.food_type === "VEGAN"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {item.food_type}
                        </span>
                        {!isAvail && (
                          <span className="absolute top-2 right-2 text-[10px] font-bold px-1.5 py-0.5 rounded bg-destructive text-white shadow-xs">
                            SOLD OUT
                          </span>
                        )}
                      </div>
                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-xs text-foreground line-clamp-1">
                            {item.name}
                          </h3>
                          {item.name_ta && (
                            <p className="text-[11px] text-muted-foreground line-clamp-1">
                              {item.name_ta}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-border">
                          {!isWaiter ? (
                            <span className="font-extrabold text-sm text-[#0B1F3B] dark:text-[#FF6A00]">
                              {formatRupees(item.base_price_paise)}
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-muted-foreground">
                              Tap to add
                            </span>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Add ${item.name} to order`}
                            className="h-9 w-9 p-0 rounded-full"
                            disabled={!isAvail}
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* COLUMN 3: Cart, Ticket Pacing & Dispatch (4 of 12 cols) */}
          <div className="col-span-12 md:col-span-4 bg-card/40 p-4 flex flex-col md:h-full md:overflow-hidden">
            {/* Header Anchor */}
            <div className="pb-3 border-b border-border space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] uppercase font-bold text-muted-foreground block">
                    Order Target
                  </span>
                  <h3 className="text-base font-extrabold font-heading text-foreground truncate">
                    {usesTables
                      ? selectedTable
                        ? `Table ${selectedTable.label}`
                        : "No Table Selected"
                      : `Counter Token #${counterToken}`}
                  </h3>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="pos-held-bills-btn"
                  onClick={() => setHeldBillsModalOpen(true)}
                  className={`h-8 text-xs gap-1.5 shrink-0 ${
                    heldPosCarts.length > 0
                      ? "border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-700"
                      : ""
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 text-[#FF6A00]" />
                  <span>Held Bills</span>
                  {heldPosCarts.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-[#FF6A00] text-[#0B1F3B] text-[10px] font-extrabold">
                      {heldPosCarts.length}
                    </span>
                  )}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {usesTables &&
                  selectedTable &&
                  !selectedSessionId &&
                  selectedTable.status === "CLEANING" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs gap-1 text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:text-emerald-300 dark:border-emerald-800"
                      disabled={submitting}
                      onClick={async () => {
                        try {
                          setSubmitting(true);
                          await apiClient.post(`/tables/${selectedTable.id}/status/`, {
                            status: "AVAILABLE",
                            reason: "Marked free from Counter POS",
                          });
                          setSuccessToast(`Table ${selectedTable.label} is now Free.`);
                          await fetchData();
                          triggerLiveSync({ type: "order.created" });
                          setSelectedTable((prev) =>
                            prev ? { ...prev, status: "AVAILABLE" } : null
                          );
                        } catch (err: any) {
                          setErrorToast(
                            err?.response?.data?.error?.message || "Could not mark table free."
                          );
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                    >
                      Mark Free
                    </Button>
                  )}
                {usesTables && selectedTable && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs gap-1"
                    disabled={submitting}
                    onClick={async () => {
                      try {
                        const res = await ordersApi.getLastBillForTable(selectedTable.id);
                        setLastBillData(res.data);
                        setLastBillModalOpen(true);
                      } catch {
                        setErrorToast("Could not load last bill.");
                      }
                    }}
                  >
                    <Receipt className="h-3.5 w-3.5 text-[#FF6A00]" />
                    Current / Last Bill
                  </Button>
                )}
                {usesTables && selectedSessionId && (
                  <>
                    {isWaiter && selectedTable && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-xs gap-1 border-[#FF6A00] text-[#0B1F3B] dark:text-amber-200"
                        disabled={submitting}
                        onClick={async () => {
                          try {
                            setSubmitting(true);
                            await ordersApi.requestServiceCall(selectedTable.id, "BILL");
                            setSuccessToast(
                              `Payment requested from Cashier for Table ${selectedTable.label}.`
                            );
                          } catch {
                            setErrorToast("Could not send payment request.");
                          } finally {
                            setSubmitting(false);
                          }
                        }}
                      >
                        <Bell className="h-3.5 w-3.5 text-[#FF6A00]" /> Request Payment
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs gap-1 text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                      disabled={submitting}
                      onClick={async () => {
                        try {
                          setSubmitting(true);
                          await apiClient.post(`/sessions/${selectedSessionId}/close/`);
                          setSelectedSessionId(null);
                          setSelectedTable(null);
                          setCart([]);
                          setSuccessToast("Table freed.");
                          await fetchData();
                          triggerLiveSync({ type: "order.created" });
                        } catch (err: any) {
                          setErrorToast(
                            err?.response?.data?.error?.message ||
                              err?.response?.data?.detail ||
                              "Cannot free table with active orders."
                          );
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                    >
                      Free Table
                    </Button>
                    {!isWaiter && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-xs gap-1.5"
                        onClick={() => navigate(`/billing?session_id=${selectedSessionId}`)}
                      >
                        <Receipt className="h-3.5 w-3.5 text-[#FF6A00]" /> Checkout
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Cart Item Lines */}
            <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
              {cart.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-muted-foreground">
                  <Utensils className="h-8 w-8 text-muted-foreground/40 mb-2" />
                  <p className="text-xs font-semibold">Cart is empty.</p>
                  <p className="text-[11px] text-muted-foreground/80 mt-0.5">
                    Tap dishes from the menu to add to this order.
                  </p>
                </div>
              ) : (
                cart.map((line) => (
                  <div
                    key={line.menu_item_id}
                    className="p-2.5 rounded-lg border border-border bg-card flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-foreground line-clamp-1">
                        {line.name}
                      </span>
                      {!isWaiter && (
                        <span className="font-extrabold text-xs text-foreground">
                          {formatRupees(line.unit_price_paise * line.quantity)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Course for ${line.name}`}
                          value={line.course}
                          onChange={(e) =>
                            updateCourse(
                              line.menu_item_id,
                              e.target.value as "STARTER" | "MAIN" | "DESSERT" | "BEVERAGE"
                            )
                          }
                          className="h-9 text-xs px-2 rounded border border-input bg-card font-semibold"
                        >
                          <option value="STARTER">Starter</option>
                          <option value="MAIN">Main</option>
                          <option value="DESSERT">Dessert</option>
                          <option value="BEVERAGE">Beverage</option>
                        </select>

                        {usesTables && selectedTable && (
                          <select
                            value={line.seat_number ?? ""}
                            onChange={(e) =>
                              updateSeatNumber(
                                line.menu_item_id,
                                e.target.value ? Number(e.target.value) : null
                              )
                            }
                            aria-label="Assign to chair"
                            className="h-9 text-xs px-2 rounded border border-input bg-card font-semibold text-muted-foreground"
                          >
                            <option value="">Table Shared</option>
                            {Array.from(
                              { length: selectedTable.capacity || 4 },
                              (_, idx) => idx + 1
                            ).map((cNum) => (
                              <option key={cNum} value={cNum}>
                                Chair #{cNum}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${line.name}`}
                          onClick={() => updateQuantity(line.menu_item_id, -1)}
                          className="h-10 w-10 rounded bg-muted flex items-center justify-center hover:bg-muted/80"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="font-bold text-xs min-w-[16px] text-center">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${line.name}`}
                          onClick={() => updateQuantity(line.menu_item_id, 1)}
                          className="h-10 w-10 rounded bg-muted flex items-center justify-center hover:bg-muted/80"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      aria-label={`Special instructions for ${line.name}`}
                      placeholder="Special instructions (e.g. less spicy)..."
                      value={line.notes || ""}
                      onChange={(e) => updateItemNotes(line.menu_item_id, e.target.value)}
                      className="h-9 text-xs px-2 rounded border border-input/60 bg-transparent text-foreground placeholder:text-muted-foreground/70"
                    />
                    <div className="flex flex-wrap gap-1">
                      {["Less Spicy", "No Onion/Garlic", "Parcel"].map((chip) => {
                        const active = (line.notes || "").includes(chip);
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => {
                              const current = line.notes || "";
                              const next = active
                                ? current
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter((s) => s && s !== chip)
                                    .join(", ")
                                : current
                                  ? `${current}, ${chip}`
                                  : chip;
                              updateItemNotes(line.menu_item_id, next);
                            }}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                              active
                                ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                                : "bg-muted/40 text-muted-foreground border-border hover:text-foreground"
                            }`}
                          >
                            {chip}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Controls & Pacing */}
            <div className="pt-3 pb-20 md:pb-0 border-t border-border space-y-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{cart.length} item(s) in cart</span>
                {!isWaiter && (
                  <span className="text-xs font-medium">Server calculates final bill</span>
                )}
              </div>

              {!isWaiter && (
                <>
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-muted-foreground">Estimated Total:</span>
                    <span className="font-extrabold text-lg text-foreground font-heading">
                      {formatRupees(cartTotalPaise)}
                    </span>
                  </div>

                  {/* Customer Phone (optional, for Loyalty Points & WhatsApp) */}
                  <div className="relative">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      value={posCustomerPhone}
                      onChange={(e) => setPosCustomerPhone(e.target.value)}
                      placeholder="Customer mobile (optional · Loyalty & WhatsApp)"
                      className="w-full h-9 rounded-lg border border-input bg-background pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                    />
                  </div>

                  {/* Quick Payment Method Selector */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["CASH", "UPI", "CARD"] as const).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPosPaymentMethod(method)}
                        className={`h-8 rounded-lg text-xs font-bold border transition-colors ${
                          posPaymentMethod === method
                            ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                            : "bg-background text-muted-foreground border-input hover:bg-muted/50"
                        }`}
                      >
                        {method}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {!isWaiter ? (
                <div className="space-y-2">
                  <Button
                    type="button"
                    className="w-full min-h-[52px] md:min-h-[46px] text-sm font-bold bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] gap-2 shadow-sm"
                    disabled={cart.length === 0 || submitting}
                    onClick={handlePayAndPrintOrder}
                  >
                    <Printer className="h-4 w-4" />
                    {submitting
                      ? "Processing..."
                      : `Pay & Print Bill (${formatRupees(cartTotalPaise)})`}
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      data-testid="pos-hold-bill-btn"
                      className="min-h-[42px] text-xs font-bold gap-1.5 shrink-0 border-amber-400 text-amber-900 hover:bg-amber-50 dark:text-amber-200 dark:border-amber-700"
                      disabled={cart.length === 0 || submitting}
                      onClick={() => {
                        setHoldNoteInput("");
                        setHoldModalOpen(true);
                      }}
                    >
                      <PauseCircle className="h-4 w-4 text-[#FF6A00]" />
                      Hold Bill
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 min-h-[42px] text-xs font-bold gap-1.5"
                      disabled={cart.length === 0 || submitting}
                      onClick={handleFireOrder}
                    >
                      <Send className="h-3.5 w-3.5" />
                      {submitting ? "Sending..." : "Fire Order Only"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="pos-hold-bill-btn"
                    className="min-h-[56px] md:min-h-[48px] text-xs font-bold gap-1.5 shrink-0 border-amber-400 text-amber-900 hover:bg-amber-50 dark:text-amber-200 dark:border-amber-700"
                    disabled={cart.length === 0 || submitting}
                    onClick={() => {
                      setHoldNoteInput("");
                      setHoldModalOpen(true);
                    }}
                  >
                    <PauseCircle className="h-4 w-4 text-[#FF6A00]" />
                    Hold Bill
                  </Button>
                  <Button
                    className="flex-1 min-h-[56px] md:min-h-[48px] text-sm font-bold bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] gap-2 shadow-sm"
                    disabled={cart.length === 0 || submitting}
                    onClick={handleFireOrder}
                  >
                    <Send className="h-4 w-4" />
                    {submitting ? "Firing..." : "Fire Order to Kitchen"}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Seating Guest Count Modal */}
      <Dialog open={seatModalOpen} onOpenChange={setSeatModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Seat Guests at Table {selectedTable?.label}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <label className="text-xs font-semibold text-muted-foreground">
              Party Size (Number of Guests)
            </label>
            <div className="flex items-center gap-3">
              {[1, 2, 4, 6, 8].map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setGuestCount(count)}
                  className={`flex-1 min-h-[44px] py-2 rounded-lg border font-bold text-sm ${
                    guestCount === count
                      ? "border-[#FF6A00] bg-orange-50 dark:bg-orange-950/30 text-[#0B1F3B] dark:text-[#FF6A00]"
                      : "border-border bg-card text-foreground"
                  }`}
                >
                  {count}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSeatModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSeatGuests}
              disabled={submitting}
              className="bg-[#FF6A00] text-[#0B1F3B] font-bold"
            >
              Seat Guests
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transfer Table Modal */}
      <Dialog open={transferModalOpen} onOpenChange={setTransferModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Transfer Session from Table {selectedTable?.label}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="text-xs font-semibold text-muted-foreground">
              Select New Physical Table
            </label>
            <select
              aria-label="Target table for session transfer"
              value={targetTableId}
              onChange={(e) => setTargetTableId(e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-input bg-card text-sm"
            >
              <option value="">-- Choose Target Table --</option>
              {tables
                .filter((t) => t.id !== selectedTable?.id && t.status === "AVAILABLE")
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    Table {t.label} ({t.capacity} seats)
                  </option>
                ))}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleTransferTable}
              disabled={!targetTableId || submitting}
              className="bg-[#FF6A00] text-[#0B1F3B]"
            >
              Confirm Transfer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Read-Only Current & Last Bill Check Modal (Waiter & Staff) */}
      <Dialog open={lastBillModalOpen} onOpenChange={setLastBillModalOpen}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Table Bill — Table {selectedTable?.label || ""}</DialogTitle>
          </DialogHeader>
          {!lastBillData?.current_bill && !lastBillData?.found ? (
            <p className="text-xs text-muted-foreground py-4">
              No active or finalized bill found for this table yet.
            </p>
          ) : (
            <div className="space-y-4 py-2 text-xs">
              {lastBillData?.current_bill && (
                <div className="rounded-xl border border-[#FF6A00]/40 bg-[#FF6A00]/5 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground">Current Running Bill</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                      Open ({lastBillData.current_bill.session_code})
                    </span>
                  </div>
                  <div className="divide-y divide-border border-y border-border">
                    {lastBillData.current_bill.items.length === 0 ? (
                      <div className="py-2 text-muted-foreground">No items ordered yet.</div>
                    ) : (
                      lastBillData.current_bill.items.map((it, idx) => (
                        <div key={idx} className="py-1.5 flex items-center justify-between">
                          <span>
                            {it.quantity} × {it.item_name}
                          </span>
                          <span className="font-semibold">{formatRupees(it.subtotal_paise)}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="flex items-center justify-between font-extrabold text-sm">
                    <span>Current Total</span>
                    <span className="text-[#FF6A00]">
                      {formatRupees(lastBillData.current_bill.total_paise)}
                    </span>
                  </div>
                </div>
              )}

              {(lastBillData?.last_bill || lastBillData?.found) && (
                <div className="rounded-xl border border-border bg-card p-3 space-y-2">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="font-mono font-bold text-foreground">
                      Last Paid: {(lastBillData.last_bill || lastBillData).invoice_number}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                      {(lastBillData.last_bill || lastBillData).payment_method} • Paid
                    </span>
                  </div>
                  <div className="divide-y divide-border border-y border-border">
                    {(
                      (lastBillData.last_bill || lastBillData).items ||
                      (lastBillData.last_bill || lastBillData).snapshot_lines ||
                      []
                    ).map((it, idx) => (
                      <div key={idx} className="py-1.5 flex items-center justify-between">
                        <span>
                          {it.quantity} × {it.item_name}
                        </span>
                        <span className="font-semibold">
                          {formatRupees(it.subtotal_paise || it.unit_price_paise * it.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between font-extrabold text-sm pt-1">
                    <span>Final Bill Total</span>
                    <span className="text-[#FF6A00]">
                      {formatRupees((lastBillData.last_bill || lastBillData).total_paise)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setLastBillModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TokenSlipModal
        open={tokenSlipOpen}
        onOpenChange={setTokenSlipOpen}
        restaurantName={activeTenant?.tenant_name || "ServeMyFood"}
        order={lastTokenSlipOrder}
      />

      {/* Hold Current Cart Dialog */}
      <Dialog open={holdModalOpen} onOpenChange={setHoldModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hold Current Bill</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <p className="text-muted-foreground">
              Park these{" "}
              <strong className="text-foreground">
                {cart.reduce((s, i) => s + i.quantity, 0)} item(s)
              </strong>{" "}
              ({formatRupees(cartTotalPaise)}) so you can take the next order and resume anytime.
            </p>
            <div>
              <label className="font-semibold block mb-1" htmlFor="pos-hold-note-input">
                Guest name or note (optional)
              </label>
              <Input
                id="pos-hold-note-input"
                data-testid="pos-hold-note-input"
                value={holdNoteInput}
                maxLength={80}
                placeholder="e.g. Raja — coming back in 5 mins"
                onChange={(e) => setHoldNoteInput(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setHoldModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              data-testid="pos-confirm-hold-btn"
              onClick={handleConfirmHoldCart}
              className="bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold"
            >
              Put on Hold
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Held Bills Queue Dialog */}
      <Dialog open={heldBillsModalOpen} onOpenChange={setHeldBillsModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Held Bills ({heldPosCarts.length})</DialogTitle>
          </DialogHeader>
          {heldPosCarts.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              No bills on hold right now. Use &ldquo;Hold Bill&rdquo; to park a cart while serving
              another guest.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {heldPosCarts.map((held) => (
                <div
                  key={held.id}
                  data-testid={`pos-held-card-${held.id}`}
                  className="p-3 rounded-xl border border-border bg-card flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-foreground">{held.label}</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                        {held.items.reduce((s, i) => s + i.quantity, 0)} items ·{" "}
                        {formatRupees(held.totalPaise)}
                      </span>
                    </div>
                    {held.note && (
                      <p className="text-xs text-foreground font-medium">{held.note}</p>
                    )}
                    <p className="text-[11px] text-muted-foreground line-clamp-2">
                      {held.items.map((it) => `${it.quantity}× ${it.name}`).join(", ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleResumeHeldCart(held)}
                      className="h-8 text-xs bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold gap-1"
                    >
                      <PlayCircle className="h-3.5 w-3.5" />
                      Resume
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Discard held bill ${held.label}`}
                      onClick={() => handleDiscardHeldCart(held.id)}
                      className="h-8 w-8 p-0 text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setHeldBillsModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Printable 80mm Thermal Receipt Modal (Counter POS Quick Settle) */}
      <Dialog open={posReceiptOpen} onOpenChange={setPosReceiptOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Receipt {posSettledInvoice?.invoice_number}</DialogTitle>
          </DialogHeader>
          <div className="p-4 bg-white text-black font-mono text-xs rounded-lg border border-border/80 space-y-2 select-all shadow-inner print:shadow-none">
            <div className="text-center pb-2 border-b border-dashed border-gray-400 space-y-0.5">
              {posSettledInvoice?.logo_url && (
                <img
                  src={resolveMediaUrl(posSettledInvoice.logo_url)}
                  alt="Restaurant logo"
                  className="h-12 w-auto mx-auto object-contain mb-1"
                />
              )}
              <h2 className="font-black text-sm uppercase">
                {posSettledInvoice?.legal_name || activeTenant?.tenant_name || "ServeMyFood"}
              </h2>
              {posSettledInvoice?.branch_name && (
                <p className="text-[11px] text-gray-700">{posSettledInvoice.branch_name}</p>
              )}
              {posSettledInvoice?.registered_address && (
                <p className="text-[10px] text-gray-600">{posSettledInvoice.registered_address}</p>
              )}
              {posSettledInvoice?.branch_phone && (
                <p className="text-[10px] text-gray-600">Ph: {posSettledInvoice.branch_phone}</p>
              )}
              {posSettledInvoice?.gstin && (
                <p className="text-[11px] text-gray-700 font-semibold">
                  GSTIN: {posSettledInvoice.gstin}
                </p>
              )}
              <p className="text-xs text-gray-700 font-bold">
                {posSettledInvoice?.gstin && (posSettledInvoice?.tax_paise || 0) > 0
                  ? "TAX INVOICE"
                  : "BILL OF SUPPLY"}
              </p>
              <p className="text-xs text-gray-600">Bill #: {posSettledInvoice?.invoice_number}</p>
              <p className="text-xs text-gray-600">
                {posSettledInvoice?.table_label && posSettledInvoice.table_label !== "Counter"
                  ? `Table: ${posSettledInvoice.table_label}`
                  : posSettledInvoice?.token_number
                    ? `Token: #${posSettledInvoice.token_number}`
                    : "Counter Order"}{" "}
                • {new Date().toLocaleTimeString()}
              </p>
              {posSettledInvoice?.cashier_name && (
                <p className="text-[11px] text-gray-600">
                  Cashier: {posSettledInvoice.cashier_name}
                </p>
              )}
            </div>

            <div className="py-2 border-b border-dashed border-gray-400 space-y-1">
              {(posSettledInvoice?.items || posSettledInvoice?.snapshot_lines || []).map(
                (it: any, i: number) => (
                  <div key={i} className="flex justify-between text-xs">
                    <span>
                      {it.quantity}x {it.item_name}
                    </span>
                    <span>
                      {formatRupees(it.subtotal_paise || it.unit_price_paise * it.quantity)}
                    </span>
                  </div>
                )
              )}
            </div>

            <ReceiptTaxBreakdown
              subtotalPaise={posSettledInvoice?.subtotal_paise || 0}
              discountPaise={posSettledInvoice?.discount_paise || 0}
              acChargePaise={posSettledInvoice?.ac_charge_paise || 0}
              taxablePaise={posSettledInvoice?.taxable_paise || 0}
              cgstPaise={posSettledInvoice?.cgst_paise || 0}
              sgstPaise={posSettledInvoice?.sgst_paise || 0}
              taxPaise={posSettledInvoice?.tax_paise || 0}
              taxRatePercent={posSettledInvoice?.tax_rate_percent || 0}
              taxMode={posSettledInvoice?.tax_mode || "INCLUSIVE"}
              totalPaise={posSettledInvoice?.total_paise || 0}
            />
            <div className="flex justify-between text-xs text-gray-600 pt-1">
              <span>
                Payment: {posSettledInvoice?.payment_method} (
                {posSettledInvoice?.is_settled ? "PAID" : "UNPAID"})
                {posSettledInvoice?.payment_reference
                  ? ` | Ref: ${posSettledInvoice.payment_reference}`
                  : ""}
              </span>
              <span>
                {formatRupees(
                  posSettledInvoice?.amount_tendered_paise || posSettledInvoice?.total_paise || 0
                )}
              </span>
            </div>

            {((posSettledInvoice?.loyalty_points_earned || 0) > 0 ||
              (posSettledInvoice?.loyalty_points_balance || 0) > 0 ||
              (posSettledInvoice?.stamp_count || 0) > 0) && (
              <div className="pt-1 border-t border-dashed border-gray-300 text-[11px] text-gray-700 space-y-0.5">
                {((posSettledInvoice?.loyalty_points_earned || 0) > 0 ||
                  (posSettledInvoice?.loyalty_points_balance || 0) > 0) && (
                  <div className="flex justify-between">
                    <span>
                      Loyalty Earned: +{posSettledInvoice?.loyalty_points_earned || 0} pts
                    </span>
                    <span>Balance: {posSettledInvoice?.loyalty_points_balance || 0} pts</span>
                  </div>
                )}
                {(posSettledInvoice?.stamp_count || 0) > 0 && (
                  <div className="flex justify-between">
                    <span>Stamp Card:</span>
                    <span>
                      {posSettledInvoice?.stamp_count} / {posSettledInvoice?.stamp_target || 5} stamps
                    </span>
                  </div>
                )}
              </div>
            )}

            <ReviewQrFooter
              reviewQrUrl={posSettledInvoice?.review_qr_url}
              reviewQrLabel={posSettledInvoice?.review_qr_label}
              receiptFooterText={posSettledInvoice?.receipt_footer_text}
            />
          </div>

          {posSettledInvoice && (
            <div className="print:hidden space-y-1.5 pt-1">
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  value={posWaPhone}
                  onChange={(e) => setPosWaPhone(e.target.value)}
                  placeholder="Guest WhatsApp mobile (10 digits)"
                  className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={posWaSending || !posWaPhone.trim()}
                  onClick={async () => {
                    setPosWaSending(true);
                    setPosWaResult(null);
                    try {
                      await apiClient.post(
                        `/orders/invoices/${posSettledInvoice.id}/send-whatsapp/`,
                        { phone: posWaPhone.trim() }
                      );
                      setPosWaResult({ ok: true, msg: "Bill sent via WhatsApp!" });
                    } catch (err: any) {
                      setPosWaResult({
                        ok: false,
                        msg:
                          err?.response?.data?.error?.message ||
                          err?.response?.data?.message ||
                          "Failed to send WhatsApp bill.",
                      });
                    } finally {
                      setPosWaSending(false);
                    }
                  }}
                  className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  {posWaSending ? "Sending..." : "Send WhatsApp"}
                </Button>
              </div>
              {posWaResult && (
                <p
                  className={`text-xs font-semibold ${
                    posWaResult.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
                  }`}
                >
                  {posWaResult.msg}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="print:hidden gap-2">
            <Button type="button" variant="outline" onClick={() => setPosReceiptOpen(false)}>
              Done
            </Button>
            <Button
              type="button"
              onClick={() => window.print()}
              className="bg-[#0B1F3B] hover:bg-[#0B1F3B]/90 text-white font-bold gap-1.5"
            >
              <Printer className="h-4 w-4" />
              Print 80mm Receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sticky Mobile Quick-Fire Order Bar (Web mobile only; Native uses Review bar) */}
      {!nativeApp && cart.length > 0 && (
        <div
          className="sm:hidden fixed left-3 right-3 z-30 flex items-center justify-between gap-2 rounded-xl bg-[#0B1F3B] text-white px-3.5 py-2.5 shadow-xl border border-white/10"
          style={{ bottom: "calc(74px + env(safe-area-inset-bottom))" }}
        >
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">
              {cart.reduce((s, i) => s + i.quantity, 0)} items
              {usesTables && selectedTable ? ` · Table ${selectedTable.label}` : ""}
            </p>
            {!isWaiter && (
              <p className="text-[11px] text-white/80">{formatRupees(cartTotalPaise)}</p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!isWaiter && (
              <Button
                type="button"
                size="sm"
                disabled={submitting}
                onClick={handlePayAndPrintOrder}
                className="min-h-[40px] px-3 bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold text-xs gap-1"
              >
                <Printer className="h-3.5 w-3.5" />
                {submitting ? "..." : "Pay & Print"}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={submitting}
              onClick={handleFireOrder}
              className={
                !isWaiter
                  ? "min-h-[40px] px-3 bg-white/15 hover:bg-white/25 text-white font-bold text-xs gap-1"
                  : "min-h-[40px] px-4 bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold text-xs gap-1.5 shrink-0"
              }
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? "Sending..." : !isWaiter ? "Fire Only" : "Place Order"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
