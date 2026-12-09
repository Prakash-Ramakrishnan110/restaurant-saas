import React, { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  RefreshCw,
  Utensils,
  Zap,
  Clock,
  Bell,
  Check,
  Volume2,
  Droplets,
  Receipt,
  MessageCircle,
} from "lucide-react";
import { ordersApi, Order, ServiceRequest, getOrderTableLabel } from "../../api/orders";
import { apiClient } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { unwrapList } from "../../api/pagination";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { isLiveSyncConnected, triggerLiveSync, useLiveSync } from "../../realtime/liveSync";
import { isNativeApp } from "../../native/bridge";
import { BottomSheet, ConfirmSheet } from "../../components/mobile/PhoneSheets";

export const ReadyToServePage: React.FC = () => {
  const { user, activeBranchId } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<Order[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [acknowledgedReqIds, setAcknowledgedReqIds] = useState<Set<string>>(new Set());
  const [requestSegment, setRequestSegment] = useState<"GUEST" | "APPROVALS">("GUEST");
  const [serveAllTarget, setServeAllTarget] = useState<{ label: string; ids: string[] } | null>(
    null
  );
  const [rejectOrderTarget, setRejectOrderTarget] = useState<Order | null>(null);
  const [waNotifyingId, setWaNotifyingId] = useState<string | null>(null);
  const [waNotifiedIds, setWaNotifiedIds] = useState<Set<string>>(new Set());
  const [deliveryEnabled, setDeliveryEnabled] = useState(false);
  const [riders, setRiders] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [selectedRider, setSelectedRider] = useState<Record<string, string>>({});
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("Out of stock");
  const [loading, setLoading] = useState<boolean>(true);
  const [servingId, setServingId] = useState<string | null>(null);
  const [callingId, setCallingId] = useState<string | null>(null);
  const [mySectionIds, setMySectionIds] = useState<string[]>([]);
  const [tableSectionMap, setTableSectionMap] = useState<Record<string, string>>({});
  const [sectionScope, setSectionScope] = useState<"MINE" | "ALL">("MINE");
  const prevReadyIdsRef = useRef<Set<string> | null>(null);
  const prevReqIdsRef = useRef<Set<string> | null>(null);

  const fetchReadyOrders = async () => {
    try {
      setLoading(true);
      const branchQuery = activeBranchId ? { branch_id: activeBranchId } : undefined;
      const [res, reqRes, assignRes, tblRes, appRes] = await Promise.all([
        ordersApi.getOrders({ status: "READY", ...(branchQuery || {}) }),
        ordersApi.getServiceRequests("PENDING").catch(() => ({ data: [] })),
        apiClient.get<any>("/staff-assignments/").catch(() => ({ data: [] })),
        apiClient.get<any>("/tables/", { params: branchQuery }).catch(() => ({ data: [] })),
        ordersApi
          .getOrders({ status: "PENDING_APPROVAL", ...(branchQuery || {}) })
          .catch(() => ({ data: [] })),
      ]);
      setPendingApprovals(unwrapList<Order>(appRes.data));
      const nextOrders = unwrapList<Order>(res.data);
      const nextReqs = unwrapList<ServiceRequest>(reqRes.data);

      const nextReadyIds = new Set(nextOrders.map((o) => o.id));
      prevReadyIdsRef.current = nextReadyIds;

      const nextReqIds = new Set(nextReqs.map((r) => r.id));
      prevReqIdsRef.current = nextReqIds;

      setOrders(nextOrders);
      setServiceRequests(nextReqs);
      const assigns = assignRes.data?.results || assignRes.data || [];
      const mine = Array.isArray(assigns)
        ? assigns
            .filter((a: any) => user?.email && a.user_email === user.email)
            .map((a: any) => String(a.section))
        : [];
      setMySectionIds(mine);
      const tbls = tblRes.data?.results || tblRes.data || [];
      if (Array.isArray(tbls)) {
        const map: Record<string, string> = {};
        tbls.forEach((t: any) => {
          if (t.label && t.section) map[String(t.label)] = String(t.section);
        });
        setTableSectionMap(map);
      }
    } catch (err) {
      console.error("Failed to fetch ready orders", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    apiClient
      .get<any>("/business/")
      .then((res) => {
        const enabled = Boolean(res.data?.delivery_enabled);
        setDeliveryEnabled(enabled);
        if (enabled) {
          return apiClient
            .get<Array<{ id: string; name: string; role: string }>>("/orders/delivery-riders/")
            .then((r) => setRiders(Array.isArray(r.data) ? r.data : []));
        }
      })
      .catch(() => {});
  }, []);

  const handleAssignRider = async (orderId: string) => {
    const riderId = selectedRider[orderId] || riders[0]?.id;
    if (!riderId) return;
    setAssigningId(orderId);
    try {
      await apiClient.post(`/orders/${orderId}/assign-rider/`, { rider_id: riderId });
      await fetchReadyOrders();
    } catch (err: any) {
      alert(err?.response?.data?.error?.message || "Failed to assign delivery rider.");
    } finally {
      setAssigningId(null);
    }
  };

  useEffect(() => {
    fetchReadyOrders();
    let tick = 0;
    const interval = setInterval(() => {
      tick += 1;
      if (!isLiveSyncConnected() || tick % 3 === 0) {
        void fetchReadyOrders();
      }
    }, 4000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchId]);

  useLiveSync(() => {
    void fetchReadyOrders();
  });

  const handleMarkServed = async (orderId: string) => {
    try {
      setServingId(orderId);
      await ordersApi.serveOrder(orderId);
      await fetchReadyOrders();
      triggerLiveSync({ type: "order.status_changed" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      alert("Failed to mark order as served: " + message);
    } finally {
      setServingId(null);
    }
  };

  const handleCallToken = async (orderId: string) => {
    try {
      setCallingId(orderId);
      await ordersApi.callToken(orderId);
      await fetchReadyOrders();
    } catch {
      // ignore transient error
    } finally {
      setCallingId(null);
    }
  };

  const handleNotifyWhatsApp = async (ord: Order) => {
    const existingPhone = ord.customer_phone || ord.guest_phone || "";
    const phone =
      existingPhone || window.prompt("Enter guest WhatsApp mobile number (10 digits):") || "";
    if (!phone.trim()) return;
    try {
      setWaNotifyingId(ord.id);
      await apiClient.post(`/orders/${ord.id}/send-ready-whatsapp/`, {
        phone: phone.trim(),
      });
      setWaNotifiedIds((prev) => new Set(prev).add(ord.id));
    } catch (err: any) {
      alert(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          "Failed to send WhatsApp notification."
      );
    } finally {
      setWaNotifyingId(null);
    }
  };

  const allReadyOrders = Array.isArray(orders) ? orders : [];
  const hasAssignments = mySectionIds.length > 0;
  const orderList =
    hasAssignments && sectionScope === "MINE"
      ? allReadyOrders.filter((o) => {
          const tblLabel = getOrderTableLabel(o);
          if (!tblLabel) return true;
          const secId = tableSectionMap[tblLabel];
          return !secId || mySectionIds.includes(secId);
        })
      : allReadyOrders;

  const nativeApp = isNativeApp();
  const [searchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") === "requests" ? "requests" : "ready";

  const filteredRequests = serviceRequests.filter((r) => {
    if (!hasAssignments || sectionScope !== "MINE" || !r.table_label) return true;
    const secId = tableSectionMap[r.table_label];
    return !secId || mySectionIds.includes(secId);
  });

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const formatWaitTimer = (iso?: string) => {
    if (!iso) return { text: "00:00", mins: 0, isLate: false };
    const secs = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return {
      text: `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`,
      mins,
      isLate: mins >= 6,
    };
  };

  if (nativeApp) {
    const sortedReady = [...orderList].sort(
      (a, b) => Date.parse(a.placed_at || "") - Date.parse(b.placed_at || "")
    );
    const readyByTable = sortedReady.reduce<Record<string, string[]>>((acc, o) => {
      const tblLabel = getOrderTableLabel(o);
      if (tblLabel) {
        acc[tblLabel] = [...(acc[tblLabel] || []), o.id];
      }
      return acc;
    }, {});

    const requestsBlock = (
      <div className="space-y-3">
        <div className="flex items-center gap-2 bg-muted p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setRequestSegment("GUEST")}
            className={`flex-1 min-h-[44px] rounded-lg text-xs font-extrabold transition-colors ${
              requestSegment === "GUEST" ? "bg-[#0B1F3B] text-white" : "text-muted-foreground"
            }`}
          >
            Guest requests ({filteredRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setRequestSegment("APPROVALS")}
            className={`flex-1 min-h-[44px] rounded-lg text-xs font-extrabold transition-colors ${
              requestSegment === "APPROVALS" ? "bg-[#0B1F3B] text-white" : "text-muted-foreground"
            }`}
          >
            Approvals ({pendingApprovals.length})
          </button>
        </div>

        {requestSegment === "GUEST" ? (
          filteredRequests.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
              No pending guest requests
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRequests.map((req) => {
                const reqType = req.request_type.toUpperCase();
                const ReqIcon = reqType.includes("BILL")
                  ? Receipt
                  : reqType.includes("WATER")
                    ? Droplets
                    : Bell;
                const reqTimer = formatWaitTimer(
                  (req as unknown as { created_at?: string }).created_at
                );
                const overdue = reqTimer.mins >= 3;
                const isAcked =
                  acknowledgedReqIds.has(req.id) ||
                  String((req as unknown as { status?: string }).status || "").toUpperCase() ===
                    "ACKNOWLEDGED";
                return (
                  <div
                    key={req.id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 shadow-xs ${
                      overdue
                        ? "border-rose-400 bg-rose-50/70 dark:bg-rose-950/20"
                        : "border-border bg-card"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ReqIcon className="h-5 w-5 text-[#0B1F3B] dark:text-[#FF6A00] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-base font-bold text-foreground truncate">
                          {req.table_label || "Table"} · {req.request_type.replace(/_/g, " ")}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {reqTimer.text}
                          {overdue ? " · Over 3 min" : ""}
                        </p>
                      </div>
                    </div>
                    {!isAcked ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={async () => {
                          await ordersApi.acknowledgeServiceRequest(req.id).catch(() => null);
                          setAcknowledgedReqIds((prev) => new Set([...prev, req.id]));
                        }}
                        className="min-h-[56px] px-4 rounded-xl font-bold text-sm shrink-0"
                      >
                        Got it
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        onClick={async () => {
                          await ordersApi.resolveServiceRequest(req.id);
                          await fetchReadyOrders();
                          triggerLiveSync({ type: "table.updated" });
                        }}
                        className="min-h-[56px] px-5 rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-sm shrink-0"
                      >
                        Done
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : pendingApprovals.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            No QR orders waiting for approval
          </div>
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map((ord) => (
              <div
                key={ord.id}
                className="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[20px] font-extrabold text-foreground">
                    {getOrderTableLabel(ord)
                      ? getOrderTableLabel(ord)
                      : ord.daily_token
                        ? `Token #${ord.daily_token}`
                        : ord.order_number}
                  </span>
                  <span className="text-xs font-bold text-muted-foreground">
                    {ord.order_number}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {(ord.items || []).map((i) => `${i.quantity} ${i.item_name}`).join(", ")}
                </p>
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setRejectOrderTarget(ord);
                      setRejectReason("Out of stock");
                    }}
                    className="flex-1 min-h-[56px] rounded-xl font-bold text-sm text-rose-700 border-rose-300"
                  >
                    Reject
                  </Button>
                  <Button
                    type="button"
                    onClick={async () => {
                      await ordersApi.approveOrder(ord.id);
                      await fetchReadyOrders();
                      triggerLiveSync({ type: "order.status_changed" });
                    }}
                    className="flex-1 min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-sm"
                  >
                    Accept
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );

    const readyBlock = (
      <div className="space-y-3">
        {sortedReady.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            <CheckCircle2 className="h-10 w-10 mx-auto text-emerald-500/40 mb-2" />
            <p className="font-bold text-foreground text-base">All Orders Served</p>
            <p className="mt-1">Ready dishes from the kitchen will appear here.</p>
          </div>
        ) : (
          sortedReady.map((ord) => {
            const timer = formatWaitTimer(ord.placed_at);
            const edgeCls =
              timer.mins >= 6
                ? "border-l-4 border-l-rose-600"
                : timer.mins >= 3
                  ? "border-l-4 border-l-amber-500"
                  : "border-l-4 border-l-emerald-500";
            const summary = (ord.items || [])
              .map((it) => `${it.quantity} ${it.item_name}`)
              .join(", ");
            const ordTableLabel = getOrderTableLabel(ord);
            const isCounter = ord.order_workflow === "COUNTER_TOKEN" && !ordTableLabel;
            const tableReadyIds = ordTableLabel ? readyByTable[ordTableLabel] || [] : [];
            return (
              <div
                key={ord.id}
                className={`rounded-2xl border border-border ${edgeCls} bg-card p-4 shadow-xs space-y-3`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[22px] font-extrabold text-[#0B1F3B] dark:text-white">
                    {ordTableLabel
                      ? ordTableLabel
                      : ord.daily_token
                        ? `Token #${ord.daily_token}`
                        : "Takeaway"}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                      timer.mins >= 6
                        ? "text-rose-600"
                        : timer.mins >= 3
                          ? "text-amber-700"
                          : "text-emerald-700"
                    }`}
                  >
                    {timer.isLate && <Clock className="h-3.5 w-3.5" />}
                    {timer.isLate ? `Late ${timer.text}` : timer.text}
                  </span>
                </div>
                <p className="text-base text-muted-foreground line-clamp-2">{summary}</p>
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleNotifyWhatsApp(ord)}
                    disabled={waNotifyingId === ord.id}
                    className="min-h-[56px] px-3 rounded-xl font-bold text-xs gap-1.5 border-emerald-600/40 text-emerald-700 dark:text-emerald-300 shrink-0"
                    title="Notify guest on WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {waNotifiedIds.has(ord.id) ? "Sent" : "WhatsApp"}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => handleMarkServed(ord.id)}
                    disabled={servingId === ord.id}
                    className="flex-1 min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base"
                  >
                    {servingId === ord.id ? "Updating..." : isCounter ? "Collected" : "Served"}
                  </Button>
                  {ordTableLabel && tableReadyIds.length > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setServeAllTarget({
                          label: ordTableLabel || "Table",
                          ids: tableReadyIds,
                        })
                      }
                      className="min-h-[56px] px-4 rounded-xl font-bold text-sm shrink-0"
                    >
                      Serve all ({tableReadyIds.length})
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    );

    return (
      <div className="space-y-4 pb-24" data-testid="native-ready-page">
        <div className="-mx-4 -mt-4 bg-card border-b border-border px-4 py-3 flex items-center justify-between">
          <h1 className="text-[20px] font-extrabold text-foreground">
            {activeTab === "requests"
              ? `Requests · ${filteredRequests.length + pendingApprovals.length}`
              : `Ready to serve · ${sortedReady.length}`}
          </h1>
          <button
            type="button"
            onClick={fetchReadyOrders}
            className="text-xs font-bold text-[#0B1F3B] dark:text-white flex items-center gap-1.5 min-h-[44px] px-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {activeTab === "requests" ? (
          <>
            {requestsBlock}
            <div className="pt-2 space-y-2.5">
              <h2 className="text-sm font-extrabold text-foreground">
                Ready to serve · {sortedReady.length}
              </h2>
              {readyBlock}
            </div>
          </>
        ) : (
          <>
            {readyBlock}
            {requestsBlock}
          </>
        )}

        <ConfirmSheet
          open={Boolean(serveAllTarget)}
          onClose={() => setServeAllTarget(null)}
          title={serveAllTarget ? `Serve all for ${serveAllTarget.label}?` : "Serve all"}
          description={`Mark all ${serveAllTarget?.ids.length || 0} ready orders as served now?`}
          confirmLabel="Serve all"
          onConfirm={async () => {
            if (!serveAllTarget) return;
            await Promise.allSettled(serveAllTarget.ids.map((id) => ordersApi.serveOrder(id)));
            setServeAllTarget(null);
            await fetchReadyOrders();
            triggerLiveSync({ type: "order.status_changed" });
          }}
        />

        <BottomSheet
          open={Boolean(rejectOrderTarget)}
          onClose={() => setRejectOrderTarget(null)}
          title="Reject QR order"
        >
          <div className="flex flex-wrap gap-2">
            {["Out of stock", "Wrong table", "Kitchen closed", "Other"].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRejectReason(r)}
                className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold border ${
                  rejectReason === r
                    ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                    : "bg-card text-foreground border-border"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <Button
            type="button"
            onClick={async () => {
              if (!rejectOrderTarget) return;
              await ordersApi.rejectOrder(rejectOrderTarget.id, rejectReason);
              setRejectOrderTarget(null);
              await fetchReadyOrders();
              triggerLiveSync({ type: "order.status_changed" });
            }}
            className="w-full min-h-[56px] rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold text-base"
          >
            Confirm reject
          </Button>
        </BottomSheet>
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              Ready to Serve
            </h1>
            {orderList.length > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800">
                {orderList.length} Ready
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Kitchen items prepared and waiting for waiter or counter pickup
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {hasAssignments && (
            <div className="flex items-center gap-1 rounded-md border border-input bg-card p-1">
              <button
                type="button"
                onClick={() => setSectionScope("MINE")}
                className={`px-2.5 py-1 rounded text-xs font-semibold min-h-[32px] ${
                  sectionScope === "MINE"
                    ? "bg-[#FF6A00] text-[#0B1F3B]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                My Sections
              </button>
              <button
                type="button"
                onClick={() => setSectionScope("ALL")}
                className={`px-2.5 py-1 rounded text-xs font-semibold min-h-[32px] ${
                  sectionScope === "ALL"
                    ? "bg-[#FF6A00] text-[#0B1F3B]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                All Sections
              </button>
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={fetchReadyOrders}
            disabled={loading}
            className="min-h-[44px] text-xs font-semibold"
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Queue
          </Button>
        </div>
      </div>

      {/* Guest Service Requests (Call waiter, Water, Bill, Cutlery) */}
      {serviceRequests.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-900 dark:text-amber-200">
            <Bell className="h-4 w-4 text-[#FF6A00]" />
            <span>Guest Table Requests ({serviceRequests.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {serviceRequests
              .filter((r) => {
                if (!hasAssignments || sectionScope !== "MINE" || !r.table_label) return true;
                const secId = tableSectionMap[r.table_label];
                return !secId || mySectionIds.includes(secId);
              })
              .map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-card p-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-foreground">
                      Table {req.table_label || "—"} • {req.request_type.replace(/_/g, " ")}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={async () => {
                      await ordersApi.resolveServiceRequest(req.id);
                      await fetchReadyOrders();
                    }}
                    className="h-8 px-3 bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold"
                  >
                    <Check className="h-3.5 w-3.5 mr-1" />
                    Done
                  </Button>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Main Pickup Queue */}
      {loading && orderList.length === 0 ? (
        <div className="p-12 text-center text-muted-foreground text-xs flex flex-col items-center gap-2">
          <div className="w-6 h-6 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
          Checking ready orders...
        </div>
      ) : orderList.length === 0 ? (
        <Card className="p-12 text-center text-muted-foreground border-dashed">
          <CheckCircle2 className="h-12 w-12 mx-auto text-emerald-500/40 mb-3" />
          <h3 className="text-sm font-bold text-foreground">All Orders Served</h3>
          <p className="text-xs text-muted-foreground mt-1">
            No dishes are currently waiting for table or counter delivery.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {orderList.map((ord) => (
            <Card
              key={ord.id}
              className="border-emerald-300 dark:border-emerald-800 bg-emerald-50/20 dark:bg-emerald-950/10 shadow-sm"
            >
              <CardContent className="p-5 flex flex-col justify-between h-full space-y-4">
                <div>
                  {/* Top Bar: Table / Token & Time */}
                  <div className="flex items-start justify-between">
                    <div>
                      {getOrderTableLabel(ord) ? (
                        <div className="text-xl font-black text-foreground flex items-center gap-2">
                          <Utensils className="h-5 w-5 text-[#FF6A00]" />
                          Table {getOrderTableLabel(ord)}
                        </div>
                      ) : ord.daily_token ? (
                        <div className="text-xl font-black text-foreground flex items-center gap-2">
                          <Zap className="h-5 w-5 text-[#FF6A00]" />
                          Token #{ord.daily_token}
                        </div>
                      ) : (
                        <div className="text-xl font-black text-foreground">Takeaway Order</div>
                      )}
                      <div className="text-xs text-muted-foreground font-mono mt-0.5">
                        {ord.order_number}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-semibold bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-1 rounded-full border border-emerald-300 dark:border-emerald-800">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Ready Now</span>
                    </div>
                  </div>

                  {/* Items List */}
                  <div className="mt-4 space-y-1.5 bg-card/80 p-3 rounded-lg border border-border">
                    {(ord.items || []).map((it, idx) => (
                      <div
                        key={idx}
                        className="flex justify-between text-xs text-foreground font-medium"
                      >
                        <span>
                          <span className="font-bold text-[#FF6A00] mr-1.5">{it.quantity}x</span>
                          {it.item_name}
                        </span>
                        {it.notes && (
                          <span className="text-xs text-amber-800 dark:text-amber-300 italic">
                            ({it.notes})
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Big Touch-Friendly Buttons (56px) */}
                <div className="flex flex-col sm:flex-row gap-2">
                  {(ord.token_number || ord.daily_token) && (
                    <Button
                      type="button"
                      onClick={() => handleCallToken(ord.id)}
                      disabled={callingId === ord.id}
                      data-testid="call-token-btn"
                      className="sm:w-auto min-h-[56px] px-4 text-sm font-bold bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] gap-2"
                    >
                      <Volume2 className="h-5 w-5" />
                      Call #{ord.token_number || ord.daily_token}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleNotifyWhatsApp(ord)}
                    disabled={waNotifyingId === ord.id}
                    className="sm:w-auto min-h-[56px] px-4 text-sm font-bold border-emerald-600/40 text-emerald-700 dark:text-emerald-300 gap-1.5"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {waNotifyingId === ord.id
                      ? "Sending..."
                      : waNotifiedIds.has(ord.id)
                        ? "WhatsApp Sent"
                        : "WhatsApp Ready"}
                  </Button>
                  <Button
                    onClick={() => handleMarkServed(ord.id)}
                    disabled={servingId === ord.id}
                    className="flex-1 min-h-[56px] text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition-transform active:scale-[0.98]"
                  >
                    {servingId === ord.id ? (
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Updating...
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-2">
                        <CheckCircle2 className="h-5 w-5" />
                        Mark Served to Guest
                      </div>
                    )}
                  </Button>
                </div>

                {deliveryEnabled && riders.length > 0 && (
                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                    <select
                      value={selectedRider[ord.id] ?? ord.assigned_rider_id ?? riders[0]?.id ?? ""}
                      onChange={(e) =>
                        setSelectedRider((prev) => ({ ...prev, [ord.id]: e.target.value }))
                      }
                      aria-label="Select delivery boy"
                      className="h-9 flex-1 rounded-lg border border-input bg-background px-2.5 text-xs"
                    >
                      {riders.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.role})
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={assigningId === ord.id}
                      onClick={() => void handleAssignRider(ord.id)}
                      className="h-9 px-3 text-xs font-semibold shrink-0"
                    >
                      {assigningId === ord.id
                        ? "Assigning..."
                        : ord.assigned_rider_name
                          ? `Assigned: ${ord.assigned_rider_name}`
                          : "Assign Rider"}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
