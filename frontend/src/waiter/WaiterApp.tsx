import React, { useCallback, useEffect, useMemo, useState } from "react";
import { App } from "@capacitor/app";
import { apiClient } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useLiveSync, isLiveSyncConnected } from "../realtime/liveSync";
import { isNativeApp } from "../native/bridge";
import {
  getOfflineOrderQueue,
  replayOfflineOrders,
  recordOfflineSync,
} from "../utils/offlineQueue";
import {
  isSoundEnabled,
  setSoundEnabled,
} from "../utils/soundAlerts";
import { WaiterHeader } from "./Header";
import { SecondaryHeader } from "./SecondaryHeader";
import { BottomNav } from "./BottomNav";
import { Toast } from "./bits";
import { HomeTab } from "./HomeTab";
import { TablesTab } from "./TablesTab";
import { OrderTab } from "./OrderTab";
import { RequestsTab } from "./RequestsTab";
import { MoreTab } from "./MoreTab";
import type {
  Order,
  OrdersSubTab,
  RequestSubTab,
  Screen,
  ServiceRequest,
  WaiterMenuItem,
  WaiterSession,
  WaiterTable,
  WaiterTab,
} from "./types";

export const WaiterApp: React.FC = () => {
  const { user, activeTenant, activeBranch, activeBranchId, activeRole, logout } = useAuth();

  const [activeTab, setActiveTab] = useState<WaiterTab>("home");
  const [ordersSubTab, setOrdersSubTab] = useState<OrdersSubTab>("new");
  const [requestsSubTab, setRequestsSubTab] = useState<RequestSubTab>("PENDING");
  const [queueOpen, setQueueOpen] = useState(false);

  // Navigation stack for secondary screens
  const [screenStack, setScreenStack] = useState<Screen[]>([
    { id: "root", type: "main", tab: "home", title: "Home" },
  ]);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [liveConnected, setLiveConnected] = useState(isLiveSyncConnected());
  const [syncing, setSyncing] = useState(false);
  const [soundOn, setSoundOn] = useState(isSoundEnabled());
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [queuedCount, setQueuedCount] = useState(() => getOfflineOrderQueue().length);

  const [tables, setTables] = useState<WaiterTable[]>([]);
  const [sessions, setSessions] = useState<WaiterSession[]>([]);
  const [menuItems, setMenuItems] = useState<WaiterMenuItem[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [orders, setOrders] = useState<Order[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);

  const [activeTableId, setActiveTableId] = useState<string | null>(null);
  const [orderMode, setOrderMode] = useState<"Dine-In" | "Parcel">("Dine-In");

  // Navigation functions
  const pushScreen = useCallback((screen: Omit<Screen, "id">) => {
    setScreenStack((prev) => [
      ...prev,
      { ...screen, id: `screen-${Date.now()}` },
    ]);
  }, []);

  const popScreen = useCallback(() => {
    setScreenStack((prev) => {
      if (prev.length <= 1) return prev;
      const newStack = prev.slice(0, -1);
      const top = newStack[newStack.length - 1];
      if (top.tab) setActiveTab(top.tab);
      return newStack;
    });
  }, []);

  const navigateToTab = useCallback((tab: WaiterTab) => {
    setActiveTab(tab);
    setScreenStack([{ id: "root", type: "main", tab, title: tab.charAt(0).toUpperCase() + tab.slice(1) }]);
  }, []);

  const currentScreen = screenStack[screenStack.length - 1];
  const isMainScreen = screenStack.length === 1;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 2800);
  }, []);

  const refreshQueueCount = useCallback(() => {
    setQueuedCount(getOfflineOrderQueue().length);
  }, []);

  const fetchData = useCallback(async () => {
    const branchParams = activeBranchId ? { branch_id: activeBranchId } : {};
    setSyncing(true);
    try {
      const [tblRes, sessRes, menuRes, availRes, ordRes, reqRes] = await Promise.all([
        apiClient.get<any>("/venues/tables/", { params: branchParams }),
        apiClient.get<any>("/table-sessions/", { params: { ...branchParams, status: "OPEN" } }),
        apiClient.get<any>("/menu/items/", { params: branchParams }),
        apiClient.get<any>("/menu/availability/", { params: branchParams }),
        apiClient.get<any>("/orders/", { params: branchParams }),
        apiClient.get<any>("/orders/service-requests/", { params: branchParams }),
      ]);

      const pick = <T,>(d: any): T[] =>
        (Array.isArray(d) ? d : d?.results || []) as T[];

      const tblList = pick<WaiterTable>(tblRes.data);
      const sessList = pick<WaiterSession>(sessRes.data);
      const mList = pick<WaiterMenuItem>(menuRes.data);
      const aList = pick<any>(availRes.data);
      const oList = pick<Order>(ordRes.data);
      const rList = pick<ServiceRequest>(reqRes.data);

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
      setIsOnline(true);
      setLiveConnected(isLiveSyncConnected());
    } catch {
      setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : false);
    } finally {
      setSyncing(false);
      refreshQueueCount();
    }
  }, [activeBranchId, refreshQueueCount]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // Android hardware back button support
  useEffect(() => {
    if (!isNativeApp()) return;

    const backHandler = App.addListener("backButton", () => {
      if (screenStack.length > 1) {
        popScreen();
      } else {
        // On root screen, let default behavior (exit app or show confirmation)
        void App.exitApp();
      }
    });

    return () => void backHandler.then((h) => h.remove());
  }, [screenStack.length, popScreen]);

  useLiveSync(() => {
    void fetchData();
  });

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void fetchData();
      void replayOfflineOrders().then(() => {
        recordOfflineSync();
        refreshQueueCount();
      });
    };
    const onOffline = () => setIsOnline(false);
    const onQueue = () => refreshQueueCount();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("smf-offline-queue-updated", onQueue);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("smf-offline-queue-updated", onQueue);
    };
  }, [fetchData, refreshQueueCount]);

  // Default selected table: first occupied, else first available
  useEffect(() => {
    if (activeTableId && tables.some((t) => t.id === activeTableId)) return;
    const occupied = tables.find((t) => t.status === "OCCUPIED");
    setActiveTableId((occupied || tables[0])?.id || null);
  }, [tables, activeTableId]);

  const activeOrders = useMemo(
    () => orders.filter((o) => !["COMPLETED", "CANCELLED", "BILLED"].includes(o.status)),
    [orders]
  );
  const readyOrders = useMemo(
    () => activeOrders.filter((o) => o.status === "READY"),
    [activeOrders]
  );
  const pendingRequests = useMemo(
    () => serviceRequests.filter((r) => r.status === "PENDING"),
    [serviceRequests]
  );
  const acknowledgedRequests = useMemo(
    () => serviceRequests.filter((r) => r.status === "ACKNOWLEDGED"),
    [serviceRequests]
  );
  const resolvedRequests = useMemo(
    () =>
      serviceRequests.filter((r) =>
        ["RESOLVED", "COMPLETED", "CLOSED", "CANCELLED"].includes(r.status)
      ),
    [serviceRequests]
  );

  const liveState: "IDLE" | "LIVE" | "RECONNECTING" = !isOnline
    ? "IDLE"
    : liveConnected
      ? "LIVE"
      : "RECONNECTING";

  const handleSync = () => {
    if (syncing) return;
    void (async () => {
      const res = await replayOfflineOrders();
      recordOfflineSync();
      refreshQueueCount();
      await fetchData();
      if (res.synced > 0) showToast(`${res.synced} orders synced`);
    })();
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
  };

  const handleSelectTable = (table: WaiterTable) => {
    setActiveTableId(table.id);
    setOrderMode("Dine-In");
    setOrdersSubTab("new");
    navigateToTab("orders");
  };

  const navigate = (tab: WaiterTab, sub?: string) => {
    if (sub === "new" || sub === "live" || sub === "ready") setOrdersSubTab(sub as OrdersSubTab);
    if (tab === "requests") setRequestsSubTab("PENDING");
    navigateToTab(tab);
  };

  const outletName =
    activeBranch?.name || activeTenant?.tenant_name || "ServeMyFood";
  const staffName = user?.full_name || user?.email || "Staff";
  const nativeApp = isNativeApp();

  // Determine which header to show
  const showGlobalHeader = nativeApp && isMainScreen;
  const showSecondaryHeader = nativeApp && !isMainScreen;
  const showBottomNav = nativeApp && isMainScreen;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F5F7FA] text-slate-900">
      {showGlobalHeader && (
        <WaiterHeader
          outletName={outletName}
          staffName={staffName}
          role={activeRole || "WAITER"}
          isOnline={isOnline}
          syncing={syncing}
          liveState={liveState}
          soundOn={soundOn}
          queuedCount={queuedCount}
          onToggleSound={handleToggleSound}
          onSync={handleSync}
          onOpenQueue={() => setQueueOpen(true)}
        />
      )}
      {showSecondaryHeader && currentScreen && (
        <SecondaryHeader
          title={currentScreen.title}
          subtitle={currentScreen.subtitle}
          rightAction={currentScreen.rightAction}
          onBack={currentScreen.onBack || popScreen}
        />
      )}

      <main className="min-h-0 flex-1 overflow-hidden">
        {isMainScreen ? (
          <>
            {activeTab === "home" && (
              <div className="h-full overflow-y-auto">
                <HomeTab
                  tables={tables}
                  activeOrders={activeOrders}
                  readyOrders={readyOrders}
                  pendingRequests={pendingRequests}
                  staffName={staffName}
                  onNavigate={navigate}
                  onPushScreen={pushScreen}
                />
              </div>
            )}
            {activeTab === "tables" && (
              <div className="h-full overflow-y-auto">
                <TablesTab
                  tables={tables}
                  sessions={sessions}
                  selectedTableId={activeTableId}
                  onSelectTable={handleSelectTable}
                  onChanged={fetchData}
                  showToast={showToast}
                  onPushScreen={pushScreen}
                />
              </div>
            )}
            {activeTab === "orders" && (
              <OrderTab
                tables={tables}
                sessions={sessions}
                menuItems={menuItems}
                availabilityMap={availabilityMap}
                activeTableId={activeTableId}
                onSelectTable={handleSelectTable}
                orderMode={orderMode}
                onOrderModeChange={setOrderMode}
                ordersSubTab={ordersSubTab}
                onOrdersSubTabChange={setOrdersSubTab}
                orders={orders}
                activeBranchId={activeBranchId}
                tenantId={activeTenant?.tenant_id}
                onSubmitted={fetchData}
                showToast={showToast}
                onPushScreen={pushScreen}
              />
            )}
            {activeTab === "requests" && (
              <div className="h-full overflow-y-auto">
                <RequestsTab
                  pending={pendingRequests}
                  acknowledged={acknowledgedRequests}
                  resolved={resolvedRequests}
                  activeSubTab={requestsSubTab}
                  onSubTabChange={setRequestsSubTab}
                  onChanged={fetchData}
                  showToast={showToast}
                  onPushScreen={pushScreen}
                />
              </div>
            )}
            {activeTab === "more" && (
              <div className="h-full overflow-y-auto">
                <MoreTab
                  staffName={staffName}
                  staffEmail={user?.email}
                  staffRole={activeRole || undefined}
                  outletName={outletName}
                  outletDetails={activeBranch?.venue_profile || activeTenant?.venue_profile || undefined}
                  onSignOut={() => void logout()}
                  showToast={showToast}
                  onPushScreen={pushScreen}
                />
              </div>
            )}
          </>
        ) : (
          // Secondary screen placeholder - in production, this would render actual secondary screens
          <div className="h-full overflow-y-auto p-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-extrabold text-slate-900">{currentScreen?.title}</h2>
              {currentScreen?.subtitle && (
                <p className="mt-1 text-sm font-semibold text-slate-500">{currentScreen.subtitle}</p>
              )}
              <p className="mt-4 text-sm text-slate-600">
                This is a secondary screen. The back button above will return to the previous screen.
              </p>
            </div>
          </div>
        )}
      </main>

      {showBottomNav && (
        <BottomNav
          active={activeTab}
          onChange={navigateToTab}
          requestsBadge={pendingRequests.length}
          readyBadge={readyOrders.length}
          ordersBadge={activeOrders.length}
        />
      )}

      {/* Queued orders quick view */}
      {queueOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={() => setQueueOpen(false)}
        >
          <div
            className="max-h-[70dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl"
            style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            <QueuedOrdersPanel
              onChanged={() => {
                refreshQueueCount();
                void fetchData();
              }}
              showToast={showToast}
            />
          </div>
        </div>
      )}

      <Toast message={toastMessage} />
    </div>
  );
};

const QueuedOrdersPanel: React.FC<{
  onChanged: () => void;
  showToast: (msg: string) => void;
}> = ({ onChanged, showToast }) => {
  const [entries, setEntries] = useState(getOfflineOrderQueue());
  const [syncing, setSyncing] = useState(false);
  const refresh = () => setEntries(getOfflineOrderQueue());

  const runSync = async () => {
    setSyncing(true);
    try {
      const res = await replayOfflineOrders();
      recordOfflineSync();
      refresh();
      onChanged();
      showToast(
        res.synced > 0
          ? `${res.synced} orders synced`
          : res.conflicts > 0
            ? `${res.conflicts} conflicts`
            : "Nothing to sync"
      );
    } finally {
      setSyncing(false);
    }
  };

  if (entries.length === 0) {
    return (
      <div className="py-8 text-center">
        <p className="text-sm font-bold text-slate-700">All orders synced</p>
        <p className="mt-1 text-xs text-slate-500">No queued orders</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-extrabold text-slate-900">
          Queued Orders ({entries.length})
        </h3>
        <button
          type="button"
          onClick={runSync}
          disabled={syncing}
          className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-extrabold text-white disabled:opacity-60"
        >
          {syncing ? "Syncing..." : "Sync Now"}
        </button>
      </div>
      {entries.map((e) => (
        <div key={e.client_order_id} className="rounded-xl border border-slate-200 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-slate-900">
              {e.table_label || "Order"}
            </span>
            <span className="text-[10px] font-bold uppercase text-slate-400">{e.status}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {e.payload.items.length} items · {new Date(e.created_at).toLocaleTimeString()}
          </div>
        </div>
      ))}
    </div>
  );
};
