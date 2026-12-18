import React, { useState, useEffect } from "react";
import QRCode from "qrcode";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  Receipt,
  CreditCard,
  QrCode,
  Banknote,
  Users,
  Printer,
  ChevronRight,
  ShieldCheck,
  Split,
  ArrowRightLeft,
  RefreshCw,
  Share2,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  Clock,
  CalendarClock,
} from "lucide-react";
import { ReservationsModal } from "../../components/venue/ReservationsModal";
import { apiClient } from "../../api/client";
import {
  ordersApi,
  BillCalculation,
  BillInvoice,
  Order,
  ServiceRequest,
} from "../../api/orders";
import { playWaiterCallAlert } from "../../utils/soundAlerts";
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
import { formatRupees, parseRupees } from "../../utils/currency";
import { unwrapList, ListResponse } from "../../api/pagination";
import { isLiveSyncConnected, triggerLiveSync, useLiveSync } from "../../realtime/liveSync";
import { isNativeApp, resolveMediaUrl } from "../../native/bridge";
import { computeEqualSplitShares } from "../../utils/thermalPrint";
import { UpiQrSheet } from "../../components/mobile/UpiQrSheet";
import { ReceiptTaxBreakdown, ReviewQrFooter } from "../../components/billing/ReceiptTaxAndQrBlock";
import { StampCardClaimBox } from "../../components/billing/StampCardClaimBox";
import {
  HELD_BILLS_UPDATED_EVENT,
  HeldBillingSession,
  HeldPosCart,
  holdBillingSession,
  listHeldBillingSessions,
  listHeldPosCarts,
  resumeBillingSession,
} from "../../utils/heldBills";

interface TableSessionInfo {
  id: string;
  table?: { label: string } | string;
  table_label?: string;
  session_code?: string;
  party_size?: number;
  orders_count?: number;
  is_settled?: boolean;
  status: string;
}

export const BillingPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { activeTenant, activeBranchId } = useAuth();
  const usesTables = React.useMemo(() => {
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
      tenant.business_type === "BAKERY" ||
      tenant.business_type === "FOOD_COURT" ||
      tenant.business_type === "FOOD_TRUCK_COURT" ||
      tenant.business_type === "QUICK_SERVICE" ||
      tenant.venue_profile === "QUICK_SERVICE"
    );
  }, [activeTenant]);

  // Active Bills and Selection
  const [sessions, setSessions] = useState<TableSessionInfo[]>([]);
  const [reservationsOpen, setReservationsOpen] = useState(false);
  const [branchTables, setBranchTables] = useState<Array<{ id: string; label: string; capacity: number; branch?: string }>>([]);
  const [billRequests, setBillRequests] = useState<ServiceRequest[]>([]);
  const prevBillReqIdsRef = React.useRef<Set<string> | null>(null);
  const [awaitingPaymentOrders, setAwaitingPaymentOrders] = useState<Order[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [billData, setBillData] = useState<BillCalculation | null>(null);
  const [applyAcCharge, setApplyAcCharge] = useState<boolean>(false);
  const [settling, setSettling] = useState<boolean>(false);

  // Settlement Form (Full Payment Only)
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "UPI" | "CARD" | "ROOM_FOLIO">(
    "CASH"
  );
  const [amountTendered, setAmountTendered] = useState<string>("");
  const [discountPaise] = useState<number>(0);
  const [notes] = useState<string>("");
  const [couponInput, setCouponInput] = useState<string>("");
  const [couponLookupBusy, setCouponLookupBusy] = useState<boolean>(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    offer_text: string;
    discount_percent: number;
    customer_name: string;
    customer_phone: string;
  } | null>(null);

  // Printable Receipt Modal
  const [receiptModalOpen, setReceiptModalOpen] = useState<boolean>(false);
  const [settledInvoice, setSettledInvoice] = useState<BillInvoice | null>(null);
  const [receiptIssuePhone, setReceiptIssuePhone] = useState<string>("");
  const [receiptIssueBusy, setReceiptIssueBusy] = useState<boolean>(false);
  const [receiptIssuedCoupon, setReceiptIssuedCoupon] = useState<{
    code: string;
    offer_text: string;
    expires_at: string;
  } | null>(null);
  const [waPhone, setWaPhone] = useState<string>("");
  const [waSending, setWaSending] = useState<boolean>(false);
  const [waResult, setWaResult] = useState<{ ok: boolean; msg: string } | null>(null);

  // Stage B: Split Bill & Move/Merge Tables state
  const [splitModalOpen, setSplitModalOpen] = useState<boolean>(false);
  const [splitMode, setSplitMode] = useState<"EQUAL" | "ITEMS">("EQUAL");
  const [splitShares, setSplitShares] = useState<number>(2);
  const [nativeUpiQrOpen, setNativeUpiQrOpen] = useState<boolean>(false);
  const [nativeUpiUri, setNativeUpiUri] = useState<string>("");
  const [nativeRequireUpiRef, setNativeRequireUpiRef] = useState<boolean>(true);
  const [desktopUpiQrImg, setDesktopUpiQrImg] = useState<string>("");
  const [desktopUpiId, setDesktopUpiId] = useState<string>("");
  const [nativeRefreshing, setNativeRefreshing] = useState<boolean>(false);
  const [selectedItemIndices, setSelectedItemIndices] = useState<number[]>([]);
  const [mergeTargetSessionId, setMergeTargetSessionId] = useState<string>("");
  const [opsNotice, setOpsNotice] = useState<string | null>(null);
  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);

  // Stage D3: Guest Phone Lookup & Loyalty Points state
  const [guestSearchPhone, setGuestSearchPhone] = useState<string>("");
  const [matchedGuest, setMatchedGuest] = useState<{
    id: string;
    name: string;
    phone: string;
    consent_given: boolean;
    dietary_preference: string;
    allergies: string;
    loyalty_points: number;
  } | null>(null);
  const [redeemLoyaltyPoints, setRedeemLoyaltyPoints] = useState<number>(0);

  const handleLookupGuest = async () => {
    if (!guestSearchPhone.trim()) return;
    try {
      const res = await apiClient.get<any>("/customers/", {
        params: { search: guestSearchPhone.trim() },
      });
      const list = unwrapList<any>(res.data);
      if (list.length > 0) {
        setMatchedGuest(list[0]);
        setRedeemLoyaltyPoints(0);
        setOpsNotice(`Linked guest ${list[0].name} (${list[0].loyalty_points || 0} loyalty pts).`);
      } else {
        setMatchedGuest(null);
        setErrorMessage("No guest profile found matching that phone or name.");
      }
    } catch {
      setErrorMessage("Could not search guest directory.");
    }
  };

  // Error / Success
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [heldSessions, setHeldSessions] = useState<HeldBillingSession[]>(() =>
    listHeldBillingSessions(activeTenant?.tenant_id)
  );
  const [heldPosCarts, setHeldPosCarts] = useState<HeldPosCart[]>(() =>
    listHeldPosCarts(activeTenant?.tenant_id)
  );
  const [billQueueFilter, setBillQueueFilter] = useState<"ALL" | "ACTIVE" | "HELD">("ALL");
  const [holdBillModalOpen, setHoldBillModalOpen] = useState<boolean>(false);
  const [holdReasonInput, setHoldReasonInput] = useState<string>("");

  useEffect(() => {
    const syncHeld = () => {
      setHeldSessions(listHeldBillingSessions(activeTenant?.tenant_id));
      setHeldPosCarts(listHeldPosCarts(activeTenant?.tenant_id));
    };
    syncHeld();
    window.addEventListener(HELD_BILLS_UPDATED_EVENT, syncHeld);
    return () => window.removeEventListener(HELD_BILLS_UPDATED_EVENT, syncHeld);
  }, [activeTenant?.tenant_id]);

  const heldSessionMap = React.useMemo(
    () => new Map(heldSessions.map((h) => [h.sessionId, h])),
    [heldSessions]
  );
  const activeSessionsCount = React.useMemo(
    () => sessions.filter((s) => !heldSessionMap.has(s.id)).length,
    [sessions, heldSessionMap]
  );
  const heldSessionsCount = React.useMemo(
    () => sessions.filter((s) => heldSessionMap.has(s.id)).length,
    [sessions, heldSessionMap]
  );
  const filteredSessions = React.useMemo(() => {
    if (billQueueFilter === "HELD") {
      return sessions.filter((s) => heldSessionMap.has(s.id));
    }
    if (billQueueFilter === "ACTIVE") {
      return sessions.filter((s) => !heldSessionMap.has(s.id));
    }
    return sessions;
  }, [sessions, heldSessionMap, billQueueFilter]);
  const selectedHeldEntry = selectedSessionId ? heldSessionMap.get(selectedSessionId) : undefined;

  const fetchSessions = async () => {
    if (!activeTenant) return;
    try {
      const branchQuery = activeBranchId ? { branch_id: activeBranchId } : undefined;
      const [sessRes, ordersRes, reqRes] = await Promise.all([
        apiClient.get<ListResponse<TableSessionInfo> | TableSessionInfo[]>("/table-sessions/", {
          params: branchQuery,
        }),
        ordersApi
          .getOrders({ ...(branchQuery || {}) })
          .catch(() => ({ data: [] })),
        ordersApi
          .getServiceRequests("PENDING", activeBranchId || undefined)
          .catch(() => ({ data: [] })),
      ]);
      const openSessions = unwrapList<TableSessionInfo>(sessRes.data).filter(
        (s) =>
          s.status === "OPEN" &&
          !s.is_settled &&
          (!usesTables || (Boolean(s.table) && s.table_label !== "N/A"))
      );
      const allBranchOrders = unwrapList<Order>(ordersRes.data);
      const openCounterOrAwaiting = allBranchOrders.filter(
        (o) =>
          o.status !== "CANCELLED" &&
          o.status !== "BILLED" &&
          o.payment_status !== "PAID" &&
          o.status === "AWAITING_PAYMENT"
      );
      if (usesTables) {
        apiClient
          .get<ListResponse<{ id: string; label: string; capacity: number; branch?: string }> | Array<{ id: string; label: string; capacity: number; branch?: string }>>("/tables/", {
            params: activeBranchId ? { branch_id: activeBranchId } : {},
          })
          .then((r) => setBranchTables(unwrapList(r.data)))
          .catch(() => {});
      }
      const pendingBillReqs = unwrapList<ServiceRequest>(reqRes.data).filter(
        (r) => r.request_type === "BILL"
      );
      const nextReqIds = new Set(pendingBillReqs.map((r) => r.id));
      if (prevBillReqIdsRef.current !== null) {
        const newest = pendingBillReqs.find((r) => !prevBillReqIdsRef.current!.has(r.id));
        if (newest) {
          playWaiterCallAlert(
            newest.table_label ? `Bill requested for Table ${newest.table_label}` : undefined
          );
        }
      }
      prevBillReqIdsRef.current = nextReqIds;
      setBillRequests(pendingBillReqs);
      setSessions(openSessions);
      setAwaitingPaymentOrders(openCounterOrAwaiting);

      const targetId =
        searchParams.get("session_id") || (openSessions.length > 0 ? openSessions[0].id : null);
      if (targetId) {
        setSelectedSessionId(targetId);
        loadSessionBill(targetId);
      }
    } catch {
      setErrorMessage(
        usesTables ? "Failed to load active tables." : "Failed to load counter queue."
      );
    }
  };

  const loadSessionBill = async (sessionId: string, acChargeOverride?: boolean) => {
    try {
      const useAc = acChargeOverride !== undefined ? acChargeOverride : applyAcCharge;
      const res = await ordersApi.getSessionBill(sessionId, false, useAc);
      setBillData(res.data);
      const wholeRupees = Math.trunc(res.data.total_paise / 100);
      setAmountTendered(String(wholeRupees));
    } catch {
      setErrorMessage("Could not load bill details.");
    }
  };

  useEffect(() => {
    fetchSessions();
    let tick = 0;
    const interval = setInterval(() => {
      tick += 1;
      if (!isLiveSyncConnected() || tick % 3 === 0) {
        void fetchSessions();
      }
    }, 4000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTenant?.tenant_id, activeBranchId]);

  useLiveSync(() => {
    void fetchSessions();
    if (selectedSessionId) {
      void loadSessionBill(selectedSessionId);
    }
  });

  const handleSelectSession = (sId: string) => {
    setSelectedOrderId(null);
    setSelectedSessionId(sId);
    setSelectedSeat(null);
    setApplyAcCharge(false);
    loadSessionBill(sId, false);
  };

  const handleSelectAwaitingOrder = (ord: Order) => {
    setSelectedSessionId(null);
    setSelectedOrderId(ord.id);
    setSelectedSeat(null);
    setApplyAcCharge(false);
    setAmountTendered("");
    const items = (ord.items || []).map((it: any) => ({
      id: it.id,
      item_name: it.item_name || "Item",
      variant_name: it.variant_name || "",
      quantity: it.quantity || 1,
      unit_price_paise: it.unit_price_paise || 0,
      subtotal_paise: it.subtotal_paise || (it.unit_price_paise || 0) * (it.quantity || 1),
      course: it.course || "MAIN",
      seat_number: it.seat_number ?? null,
    }));
    const subtotalPaise = items.reduce((s, it) => s + (it.subtotal_paise || 0), 0) || ord.total_paise || 0;
    const totalPaise = ord.total_paise || subtotalPaise;
    const taxPaise = Math.max(0, totalPaise - subtotalPaise);
    const tokenLabel = ord.daily_token || ord.token_number;
    const parcelLabel = tokenLabel ? `Parcel • Token #${tokenLabel}` : `Parcel • ${ord.order_number}`;
    setBillData({
      session_id: ord.id,
      session_code: ord.order_number,
      table_label: parcelLabel,
      guest_phone: (ord as any).guest_phone || "",
      subtotal_paise: subtotalPaise,
      tax_paise: taxPaise,
      service_charge_paise: 0,
      total_paise: totalPaise,
      items,
      seat_subtotals: [],
    } as unknown as BillCalculation);
  };

  const handleToggleAcCharge = () => {
    if (!selectedSessionId) return;
    const next = !applyAcCharge;
    setApplyAcCharge(next);
    void loadSessionBill(selectedSessionId, next);
  };

  const loyaltyDiscountPaise =
    matchedGuest && matchedGuest.consent_given
      ? Math.min(redeemLoyaltyPoints, matchedGuest.loyalty_points || 0) * 100
      : 0;
  const couponDiscountPaise = appliedCoupon
    ? Math.round(((billData?.subtotal_paise || 0) * (appliedCoupon.discount_percent || 0)) / 100)
    : 0;
  const totalDiscountPaise = discountPaise + loyaltyDiscountPaise + couponDiscountPaise;
  const acChargePaise = applyAcCharge
    ? (billData?.ac_charge_paise ?? billData?.default_ac_charge_paise ?? 0)
    : 0;
  const defaultAcChargePaise = billData?.default_ac_charge_paise ?? 0;
  const activeSeatSubtotal =
    selectedSeat !== null
      ? (billData?.seat_subtotals || []).find((s) => s.seat_number === selectedSeat)
      : undefined;
  const effectiveSubtotalPaise = activeSeatSubtotal
    ? activeSeatSubtotal.subtotal_paise
    : billData?.subtotal_paise || 0;
  const discountedBasePaise = Math.max(
    0,
    effectiveSubtotalPaise - totalDiscountPaise + acChargePaise
  );
  const grandTotalPaise =
    !activeSeatSubtotal && totalDiscountPaise === 0 && billData?.total_paise !== undefined
      ? billData.total_paise
      : discountedBasePaise;
  const tenderedPaise = parseRupees(amountTendered) || grandTotalPaise;
  const changeDuePaise = Math.max(0, tenderedPaise - grandTotalPaise);

  const handleLookupAndApplyCoupon = async (params: { code?: string; phone?: string }) => {
    setCouponLookupBusy(true);
    setCouponError(null);
    try {
      const res = await apiClient.get<{
        found: boolean;
        coupon: {
          code: string;
          offer_text: string;
          discount_percent: number;
          customer_name: string;
          customer_phone: string;
        } | null;
      }>("/customers/lookup-coupon/", { params });
      if (res.data?.found && res.data.coupon) {
        setAppliedCoupon(res.data.coupon);
      } else {
        setAppliedCoupon(null);
        setCouponError("No active next-visit coupon found for this code or phone.");
      }
    } catch {
      setCouponError("Could not verify coupon right now.");
    } finally {
      setCouponLookupBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const syncUpiQr = async () => {
      if (paymentMethod !== "UPI" || !billData || (!selectedOrderId && !selectedSessionId)) {
        setDesktopUpiQrImg("");
        setDesktopUpiId("");
        return;
      }
      try {
        let endpoint = "";
        if (selectedOrderId) {
          endpoint = `/orders/${selectedOrderId}/upi-qr/`;
        } else if (selectedSessionId) {
          endpoint = `/table-sessions/${selectedSessionId}/upi-qr/${
            selectedSeat !== null ? `?seat=${selectedSeat}` : ""
          }`;
        }
        if (!endpoint) return;
        const res = await apiClient.get<{
          upi_enabled?: boolean;
          upi_uri?: string;
          upi_vpa?: string;
          upi_id?: string;
          amount_paise?: number;
          label?: string;
        }>(endpoint);
        if (cancelled) return;
        const uri = res.data?.upi_uri || "";
        const vpa = res.data?.upi_vpa || res.data?.upi_id || "";
        setDesktopUpiId(vpa);
        if (uri) {
          const dataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
          if (!cancelled) setDesktopUpiQrImg(dataUrl);
          const msg = {
            status: "pending",
            venueName: activeTenant?.tenant_name || "ServeMyFood",
            label:
              res.data?.label ||
              (selectedOrderId ? billData.table_label : `Table ${billData.table_label}`),
            amountPaise: res.data?.amount_paise || grandTotalPaise,
            upiUri: uri,
            upiId: vpa,
          };
          try {
            localStorage.setItem("smf_customer_qr_last", JSON.stringify(msg));
            const ch = new BroadcastChannel("smf_customer_qr");
            ch.postMessage(msg);
            ch.close();
          } catch {
            // ignore BroadcastChannel/storage errors
          }
        } else {
          setDesktopUpiQrImg("");
        }
      } catch {
        if (!cancelled) {
          setDesktopUpiQrImg("");
          setDesktopUpiId("");
        }
      }
    };
    void syncUpiQr();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentMethod, selectedOrderId, selectedSessionId, billData?.table_label, grandTotalPaise]);

  const handleSettle = async () => {
    if ((!selectedSessionId && !selectedOrderId) || !billData) return;
    setSettling(true);
    setErrorMessage(null);
    try {
      const seatGroup =
        selectedSeat !== null
          ? (billData.seat_subtotals || []).find((s) => s.seat_number === selectedSeat)
          : undefined;
      const singleOrderId =
        selectedOrderId ||
        (seatGroup && seatGroup.order_ids && seatGroup.order_ids.length === 1
          ? seatGroup.order_ids[0]
          : null);

      const res = singleOrderId
        ? await apiClient.post<BillInvoice>(`/orders/billing/order/${singleOrderId}/settle/`, {
            payment_method: paymentMethod,
            amount_tendered_paise: tenderedPaise || seatGroup?.subtotal_paise || grandTotalPaise,
            discount_paise: discountPaise + couponDiscountPaise,
            apply_ac_charge: applyAcCharge,
            customer_id: matchedGuest?.id || null,
            customer_phone: billData.guest_phone || matchedGuest?.phone || "",
            notes: appliedCoupon ? `Next-Visit Coupon: ${appliedCoupon.code}` : notes || "",
          })
        : await ordersApi.settleBill(selectedSessionId!, {
            payment_method: paymentMethod,
            amount_tendered_paise: tenderedPaise || grandTotalPaise,
            discount_paise: discountPaise + couponDiscountPaise,
            customer_id: matchedGuest?.id || null,
            redeem_loyalty_points:
              matchedGuest && matchedGuest.consent_given ? redeemLoyaltyPoints : 0,
            apply_ac_charge: applyAcCharge,
            notes: appliedCoupon ? `Next-Visit Coupon: ${appliedCoupon.code}` : notes || "",
          });

      if (appliedCoupon) {
        await apiClient
          .post("/customers/redeem-coupon/", { code: appliedCoupon.code })
          .catch(() => null);
        setAppliedCoupon(null);
        setCouponInput("");
      }

      const autoGuestPhone = (
        seatGroup?.guest_phone ||
        billData.guest_phone ||
        matchedGuest?.phone ||
        ""
      ).trim();
      setSettledInvoice(res.data);
      setReceiptIssuedCoupon(null);
      setReceiptIssuePhone(autoGuestPhone);
      setWaPhone(autoGuestPhone);
      setWaResult(null);
      setReceiptModalOpen(true);
      const matchingReqs = billRequests.filter(
        (r) =>
          (billData.table_label && r.table_label === billData.table_label) || r.status === "PENDING"
      );
      await Promise.all(
        matchingReqs
          .filter((r) => billData.table_label && r.table_label === billData.table_label)
          .map((r) => ordersApi.resolveServiceRequest(r.id).catch(() => null))
      );
      if (paymentMethod === "UPI") {
        try {
          const paidMsg = { status: "paid", amountPaise: grandTotalPaise };
          localStorage.setItem("smf_customer_qr_last", JSON.stringify(paidMsg));
          const ch = new BroadcastChannel("smf_customer_qr");
          ch.postMessage(paidMsg);
          ch.close();
        } catch {
          // ignore BroadcastChannel/storage errors
        }
      }
      if (selectedSessionId) {
        resumeBillingSession(activeTenant?.tenant_id, selectedSessionId);
      }
      setSelectedSessionId(null);
      setSelectedOrderId(null);
      setSelectedSeat(null);
      setBillData(null);
      await fetchSessions();
      triggerLiveSync({ type: "table.updated" });
    } catch (err: unknown) {
      const axiosErr = err as {
        response?: { data?: { error?: { message?: string }; message?: string; detail?: string } };
        message?: string;
      };
      setErrorMessage(
        axiosErr?.response?.data?.error?.message ||
          axiosErr?.response?.data?.message ||
          axiosErr?.response?.data?.detail ||
          axiosErr?.message ||
          "Failed to settle bill."
      );
    } finally {
      setSettling(false);
    }
  };

  const nativeApp = isNativeApp();

  if (nativeApp) {
    return (
      <div className="space-y-4 pb-24" data-testid="native-billing-page">
        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 text-rose-900 p-3 text-xs font-bold flex items-center justify-between"
          >
            <span>{errorMessage}</span>
            <button type="button" onClick={() => setErrorMessage(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {settledInvoice ? (
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 text-center">
            <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              DEMO RECEIPT - NOT A TAX INVOICE
            </p>
            <h2 className="text-[22px] font-extrabold text-foreground">
              Paid {formatRupees(settledInvoice.total_paise)}
            </h2>
            <p className="text-xs font-mono text-muted-foreground">
              {settledInvoice.invoice_number} · {settledInvoice.payment_method}
            </p>
            <div className="space-y-2 text-left pt-1">
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  placeholder="Guest WhatsApp mobile (10 digits)"
                  className="flex-1 h-10 rounded-xl border border-input bg-background px-3 text-xs"
                />
                <Button
                  type="button"
                  disabled={waSending || !waPhone.trim()}
                  onClick={async () => {
                    setWaSending(true);
                    setWaResult(null);
                    try {
                      await apiClient.post(`/orders/invoices/${settledInvoice.id}/send-whatsapp/`, {
                        phone: waPhone.trim(),
                      });
                      setWaResult({ ok: true, msg: "Bill sent via WhatsApp!" });
                    } catch (err: any) {
                      setWaResult({
                        ok: false,
                        msg:
                          err?.response?.data?.error?.message ||
                          err?.response?.data?.message ||
                          "Failed to send WhatsApp bill.",
                      });
                    } finally {
                      setWaSending(false);
                    }
                  }}
                  className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5 px-3"
                >
                  <MessageCircle className="h-4 w-4" />
                  {waSending ? "Sending..." : "WhatsApp"}
                </Button>
              </div>
              {waResult && (
                <p
                  className={`text-xs font-semibold ${
                    waResult.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
                  }`}
                >
                  {waResult.msg}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => window.print()}
                className="flex-1 min-h-[52px] rounded-xl font-bold text-sm gap-1.5"
              >
                <Printer className="h-4 w-4" />
                Print
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  const text = `DEMO RECEIPT - NOT A TAX INVOICE\n${activeTenant?.tenant_name || "ServeMyFood"}\nInvoice: ${settledInvoice.invoice_number}\nPaid: ${formatRupees(settledInvoice.total_paise)} (${settledInvoice.payment_method})\nThank you for dining with us!`;
                  try {
                    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
                      await navigator.share({ title: "Receipt", text });
                    } else if (typeof navigator !== "undefined" && navigator.clipboard) {
                      await navigator.clipboard.writeText(text);
                    }
                  } catch {
                    // User dismissed share sheet
                  }
                }}
                className="flex-1 min-h-[52px] rounded-xl font-bold text-sm gap-1.5"
              >
                <Share2 className="h-4 w-4" />
                Share
              </Button>
              <Button
                type="button"
                onClick={() => setSettledInvoice(null)}
                className="flex-1 min-h-[52px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-sm"
              >
                Done
              </Button>
            </div>
          </div>
        ) : selectedSessionId && billData ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedSessionId(null);
                  setBillData(null);
                }}
                className="min-h-[44px] px-2 text-sm font-bold text-foreground underline"
              >
                ← All bills
              </button>
              <span className="text-base font-extrabold text-foreground">
                {billData.table_label || "Bill"}
              </span>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 space-y-2.5">
              {(billData.items || []).map((it, idx) => (
                <div key={idx} className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-foreground">
                    {it.quantity}× {it.item_name}
                  </span>
                  <span className="font-bold tabular-nums">{formatRupees(it.subtotal_paise)}</span>
                </div>
              ))}
              <div className="border-t border-border pt-2.5 space-y-1 text-xs">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatRupees(billData.subtotal_paise)}</span>
                </div>
                {defaultAcChargePaise > 0 && (
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={handleToggleAcCharge}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                        applyAcCharge
                          ? "border-[#FF6A00] bg-[#FF6A00]/15 text-[#FF6A00]"
                          : "border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      <span>{applyAcCharge ? "✓ AC Charge ON" : "+ Add AC Charge"}</span>
                      <span>
                        (
                        {billData.ac_charge_type === "PERCENT"
                          ? `${Number(billData.ac_charge_value || 0)}%`
                          : formatRupees(defaultAcChargePaise)}
                        )
                      </span>
                    </button>
                    {acChargePaise > 0 && (
                      <span className="font-bold tabular-nums text-[#FF6A00]">
                        +{formatRupees(acChargePaise)}
                      </span>
                    )}
                  </div>
                )}
                <div className="pt-1 flex items-center justify-between">
                  <span className="text-base font-extrabold text-foreground">Total</span>
                  <span className="text-xl font-extrabold tabular-nums text-foreground">
                    {formatRupees(grandTotalPaise)}
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-muted-foreground pt-1">
                  DEMO RECEIPT - NOT A TAX INVOICE
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                if (!selectedSessionId) return;
                try {
                  const res = await ordersApi.getTableSessionUpiQr(selectedSessionId);
                  setNativeUpiUri(res.data.upi_uri);
                  setNativeRequireUpiRef(res.data.require_upi_reference);
                  try {
                    const ch = new BroadcastChannel("smf_customer_qr");
                    ch.postMessage({
                      status: "pending",
                      venueName: activeTenant?.tenant_name || "ServeMyFood",
                      label: billData?.table_label ? `Table ${billData.table_label}` : "Bill Payment",
                      amountPaise: res.data.amount_paise || grandTotalPaise,
                      upiUri: res.data.upi_uri,
                      upiId: res.data.upi_id,
                    });
                    ch.close();
                  } catch {}
                } catch {
                  setNativeUpiUri("");
                  setNativeRequireUpiRef(true);
                }
                setNativeUpiQrOpen(true);
              }}
              className="w-full min-h-[48px] rounded-xl font-bold text-sm gap-2 border-dashed"
            >
              <QrCode className="h-4 w-4 text-[#FF6A00]" />
              Show UPI QR ({formatRupees(grandTotalPaise)})
            </Button>

            <div className="rounded-2xl border border-border bg-card p-4 space-y-2">
              <label className="text-xs font-bold text-muted-foreground">
                Cash received (optional, ₹)
              </label>
              <Input
                type="number"
                value={amountTendered}
                onChange={(e) => setAmountTendered(e.target.value)}
                className="h-12 rounded-xl text-base font-bold"
              />
              {changeDuePaise > 0 && (
                <p className="text-xs font-bold text-emerald-700 tabular-nums">
                  Change due: {formatRupees(changeDuePaise)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              {(["CASH", "UPI", "CARD"] as const).map((method) => (
                <Button
                  key={method}
                  type="button"
                  disabled={settling}
                  onClick={async () => {
                    setPaymentMethod(method);
                    setSettling(true);
                    setErrorMessage(null);
                    try {
                      const res = await ordersApi.settleBill(selectedSessionId, {
                        payment_method: method,
                        amount_tendered_paise:
                          method === "CASH" ? tenderedPaise || grandTotalPaise : grandTotalPaise,
                        discount_paise: 0,
                        customer_id: null,
                        redeem_loyalty_points: 0,
                        apply_ac_charge: applyAcCharge,
                        notes: "",
                      });
                      setSettledInvoice(res.data);
                      setSelectedSessionId(null);
                      setBillData(null);
                      await fetchSessions();
                      triggerLiveSync({ type: "table.updated" });
                    } catch {
                      setErrorMessage("Could not settle bill.");
                    } finally {
                      setSettling(false);
                    }
                  }}
                  className="min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base"
                >
                  {method === "CASH" ? "Cash" : method === "UPI" ? "UPI" : "Card"}
                </Button>
              ))}
            </div>

            <UpiQrSheet
              open={nativeUpiQrOpen}
              onClose={() => setNativeUpiQrOpen(false)}
              venueName={activeTenant?.tenant_name || "ServeMyFood"}
              label={billData.table_label || "Bill"}
              amountPaise={grandTotalPaise}
              upiUri={nativeUpiUri}
              requireReference={nativeRequireUpiRef}
              busy={settling}
              onConfirmPaid={async (paymentReference) => {
                setPaymentMethod("UPI");
                setSettling(true);
                setErrorMessage(null);
                try {
                  const res = await ordersApi.settleBill(selectedSessionId, {
                    payment_method: "UPI",
                    payment_reference: paymentReference,
                    amount_tendered_paise: grandTotalPaise,
                    discount_paise: 0,
                    customer_id: null,
                    redeem_loyalty_points: 0,
                    apply_ac_charge: applyAcCharge,
                    notes: "",
                  });
                  setNativeUpiQrOpen(false);
                  try {
                    const ch = new BroadcastChannel("smf_customer_qr");
                    ch.postMessage({ status: "paid", amountPaise: grandTotalPaise });
                    ch.close();
                  } catch {}
                  setSettledInvoice(res.data);
                  setSelectedSessionId(null);
                  setBillData(null);
                  await fetchSessions();
                  triggerLiveSync({ type: "table.updated" });
                } catch {
                  setErrorMessage("Could not settle UPI bill.");
                } finally {
                  setSettling(false);
                }
              }}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-[20px] font-extrabold text-foreground">
                Billing · {sessions.length + awaitingPaymentOrders.length}
              </h1>
              <button
                type="button"
                aria-label="Refresh bills"
                onClick={async () => {
                  setNativeRefreshing(true);
                  try {
                    await fetchSessions();
                  } finally {
                    setNativeRefreshing(false);
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-bold border border-border bg-card text-foreground"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${nativeRefreshing ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
            {sessions.length === 0 && awaitingPaymentOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                No unpaid bills right now.
              </div>
            ) : (
              <div className="space-y-2.5">
                {sessions.map((sess) => (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => {
                      setSelectedSessionId(sess.id);
                      void loadSessionBill(sess.id);
                    }}
                    className="w-full min-h-[64px] rounded-2xl border border-border bg-card px-4 py-3.5 flex items-center justify-between gap-3 text-left shadow-xs"
                  >
                    <div>
                      <p className="text-lg font-extrabold text-foreground">
                        {sess.table_label || sess.session_code}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {sess.party_size || 2} guests · Open
                      </p>
                    </div>
                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
                  </button>
                ))}
                {awaitingPaymentOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-2xl border border-border bg-card p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-extrabold">
                        Token #{ord.daily_token || ord.token_number || ord.order_number}
                      </span>
                      <span className="text-base font-extrabold tabular-nums">
                        {formatRupees(ord.total_paise ?? 0)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(["CASH", "UPI", "CARD"] as const).map((method) => (
                        <Button
                          key={method}
                          type="button"
                          disabled={settling}
                          onClick={async () => {
                            setSettling(true);
                            try {
                              const res = await ordersApi.settleOrder(ord.id, {
                                payment_method: method,
                                amount_tendered_paise: ord.total_paise ?? 0,
                              });
                              if (res?.data) {
                                setSettledInvoice(res.data);
                                setReceiptModalOpen(true);
                              }
                              await fetchSessions();
                              triggerLiveSync({ type: "table.updated" });
                            } finally {
                              setSettling(false);
                            }
                          }}
                          className="min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-sm"
                        >
                          {method === "CASH" ? "Cash" : method === "UPI" ? "UPI" : "Card"}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-6 w-full">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="text-2xl font-black font-heading text-foreground tracking-tight flex items-center gap-2">
            <Receipt className="h-6 w-6 text-[#FF6A00]" />
            Billing & Settlement
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {usesTables
              ? "Table checkout, bill settlement, and thermal receipts."
              : "Counter checkout, bill settlement, and thermal receipts."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => navigate("/orders/floor")}
          >
            {usesTables ? "Floor POS" : "Counter Orders"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => navigate("/billing/closeout")}
          >
            Shift Close-Out
          </Button>
        </div>
      </div>

      {errorMessage && (
        <div className="p-3 text-xs bg-destructive/10 text-destructive border border-destructive/20 rounded-lg font-semibold flex items-center justify-between">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Grid: 2 Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Open Bills Queue (5 cols) */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              {usesTables
                ? `Active Tables & Parcel (${sessions.length + awaitingPaymentOrders.length})`
                : `Open Counter Bills (${sessions.length + awaitingPaymentOrders.length})`}
            </span>
            <div className="flex items-center gap-1">
              {usesTables && (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-[36px] text-xs gap-1.5"
                  onClick={() => setReservationsOpen(true)}
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  Reservations
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="min-h-[36px] text-xs gap-1.5"
                onClick={() =>
                  window.open("/customer-qr", "smf_customer_qr_win", "width=460,height=680")
                }
              >
                <QrCode className="w-3.5 h-3.5" />
                Customer Display
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-[36px] text-xs"
                onClick={fetchSessions}
              >
                Refresh
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setBillQueueFilter("ALL")}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                billQueueFilter === "ALL"
                  ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              All ({sessions.length + awaitingPaymentOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setBillQueueFilter("ACTIVE")}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                billQueueFilter === "ACTIVE"
                  ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              Active ({activeSessionsCount + awaitingPaymentOrders.length})
            </button>
            <button
              type="button"
              data-testid="billing-filter-held"
              onClick={() => setBillQueueFilter("HELD")}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors inline-flex items-center gap-1 ${
                billQueueFilter === "HELD"
                  ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              <PauseCircle className="h-3.5 w-3.5" />
              On Hold ({heldSessionsCount})
            </button>
          </div>

          {heldPosCarts.length > 0 && (
            <div className="p-2.5 rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/20 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold">
                <Clock className="h-4 w-4 text-[#FF6A00] shrink-0" />
                <span>{heldPosCarts.length} held bill(s) parked in POS</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate("/pos")}
                className="h-7 text-xs font-bold border-amber-400"
              >
                Open in POS
              </Button>
            </div>
          )}

          <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
            {filteredSessions.length === 0 &&
            (billQueueFilter === "HELD" || awaitingPaymentOrders.length === 0) ? (
              <div className="p-8 text-center border border-dashed border-border rounded-xl bg-card/40 text-muted-foreground">
                <Users className="h-8 w-8 mx-auto mb-2 text-muted-foreground/40" />
                <p className="text-xs font-semibold">
                  {billQueueFilter === "HELD"
                    ? "No bills currently on hold."
                    : usesTables
                      ? "No open tables or parcel bills awaiting billing."
                      : "No open counter bills."}
                </p>
                <p className="text-xs text-muted-foreground/80 mt-1">
                  {billQueueFilter === "HELD"
                    ? "Select an open bill and click Hold Bill to park it here."
                    : usesTables
                      ? "Seat guests, place orders, or scan Parcel QR to generate bills."
                      : "Place orders in Counter Orders to settle bills here."}
                </p>
              </div>
            ) : (
              <>
                {billQueueFilter !== "HELD" &&
                  awaitingPaymentOrders.map((ord) => {
                    const isSelected = ord.id === selectedOrderId;
                    const tokenNum = ord.daily_token || ord.token_number;
                    return (
                      <div
                        key={ord.id}
                        onClick={() => handleSelectAwaitingOrder(ord)}
                        className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                          isSelected
                            ? "border-[#FF6A00] bg-[#FF6A00]/5 ring-1 ring-[#FF6A00]"
                            : "border-amber-300 bg-amber-50/30 dark:bg-amber-950/15 hover:border-amber-400"
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-sm text-foreground">
                              {tokenNum ? `Parcel • Token #${tokenNum}` : `Parcel • ${ord.order_number}`}
                            </span>
                            {ord.source === "QR" && (
                              <Badge className="bg-[#FF6A00] text-[#0B1F3B] text-[10px] py-0 px-1.5 font-extrabold">
                                QR
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-amber-400 text-amber-800 dark:text-amber-300 font-bold">
                              Awaiting Payment
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {ord.order_number} • {(ord.items || []).length} item(s) •{" "}
                            <span className="font-bold text-foreground">
                              {formatRupees(ord.total_paise || 0)}
                            </span>
                          </p>
                        </div>
                        <ChevronRight
                          className={`h-4 w-4 ${
                            isSelected
                              ? "text-[#C2410C] dark:text-[#FF6A00]"
                              : "text-muted-foreground/40"
                          }`}
                        />
                      </div>
                    );
                  })}
                {filteredSessions.map((sess) => {
                const isSelected = sess.id === selectedSessionId;
                const heldEntry = heldSessionMap.get(sess.id);
                return (
                  <div
                    key={sess.id}
                    onClick={() => handleSelectSession(sess.id)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? "border-[#FF6A00] bg-[#FF6A00]/5 ring-1 ring-[#FF6A00]"
                        : "border-border bg-card hover:border-border/80"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-foreground">
                          {usesTables && sess.table_label
                            ? `Table ${sess.table_label}`
                            : usesTables && typeof sess.table === "object" && sess.table?.label
                              ? `Table ${sess.table.label}`
                              : "Direct Counter"}
                        </span>
                        <Badge variant="outline" className="text-xs py-0 px-1.5 font-mono">
                          {sess.session_code}
                        </Badge>
                        {heldEntry && (
                          <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[10px] py-0 px-1.5 font-bold">
                            ON HOLD
                          </Badge>
                        )}
                        {sess.table_label &&
                          billRequests.some((r) => r.table_label === sess.table_label) && (
                            <Badge className="bg-[#FF6A00] text-[#0B1F3B] text-xs py-0 px-1.5 font-bold">
                              Bill Requested
                            </Badge>
                          )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Party of {sess.party_size || 2} • {sess.orders_count || 0} order(s)
                        {heldEntry?.reason ? ` • Hold: ${heldEntry.reason}` : ""}
                      </p>
                    </div>
                    <ChevronRight
                      className={`h-4 w-4 ${
                        isSelected
                          ? "text-[#C2410C] dark:text-[#FF6A00]"
                          : "text-muted-foreground/40"
                      }`}
                    />
                  </div>
                );
              })}
              </>
            )}
          </div>
        </div>

        {/* Right Column: Authoritative Bill Breakdown & Tender (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          {!billData ? (
            <div className="h-full min-h-[350px] flex flex-col items-center justify-center p-8 border border-dashed border-border rounded-2xl bg-card/20 text-muted-foreground text-center">
              <Receipt className="h-10 w-10 text-muted-foreground/30 mb-3" />
              <p className="text-sm font-semibold">
                {usesTables
                  ? "Select an active table to begin checkout."
                  : "Select an open order to begin checkout."}
              </p>
              <p className="text-xs text-muted-foreground/80 mt-1 max-w-sm">
                Totals and line items are calculated accurately on the server.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Bill Card */}
              <div className="rounded-xl border border-border bg-card p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-border">
                  <div>
                    <span className="text-xs uppercase font-bold text-muted-foreground">
                      Order Bill
                    </span>
                    <h2 className="text-lg font-black font-heading text-foreground">
                      {selectedOrderId
                        ? billData.table_label
                        : usesTables && billData.table_label !== "N/A"
                          ? `Table ${billData.table_label}`
                          : "Counter Checkout"}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {selectedSessionId && (
                      <Button
                        type="button"
                        variant={selectedHeldEntry ? "default" : "outline"}
                        size="sm"
                        data-testid="billing-hold-bill-btn"
                      onClick={() => {
                        if (!selectedSessionId || !billData) return;
                        if (selectedHeldEntry) {
                          resumeBillingSession(activeTenant?.tenant_id, selectedSessionId);
                          setOpsNotice("Bill resumed for settlement.");
                        } else {
                          setHoldReasonInput("");
                          setHoldBillModalOpen(true);
                        }
                      }}
                      className={`h-7 text-xs gap-1 ${
                        selectedHeldEntry
                          ? "bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold"
                          : ""
                      }`}
                    >
                      {selectedHeldEntry ? (
                        <>
                          <PlayCircle className="h-3.5 w-3.5" /> Resume Bill
                        </>
                      ) : (
                        <>
                          <PauseCircle className="h-3.5 w-3.5 text-[#FF6A00]" /> Hold Bill
                        </>
                      )}
                    </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedItemIndices([]);
                        setSplitModalOpen(true);
                      }}
                      className="h-7 text-xs gap-1"
                    >
                      <Split className="h-3.5 w-3.5 text-[#FF6A00]" /> Split / Merge
                    </Button>
                    <div className="flex items-center gap-1.5 text-xs text-emerald-600 bg-emerald-500/10 px-2 py-1 rounded-md font-bold">
                      <ShieldCheck className="h-3.5 w-3.5" /> Server Calculated
                    </div>
                  </div>
                </div>

                {opsNotice && (
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                    {opsNotice}
                  </div>
                )}

                {billData.seat_subtotals && billData.seat_subtotals.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Separated Guest Bills
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedSeat(null)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                          selectedSeat === null
                            ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                            : "bg-background text-foreground border-border hover:bg-muted"
                        }`}
                      >
                        All Table ({formatRupees(billData.subtotal_paise)})
                      </button>
                      {billData.seat_subtotals.map((s) => (
                        <button
                          key={String(s.seat_number)}
                          type="button"
                          onClick={() => setSelectedSeat(s.seat_number)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                            selectedSeat === s.seat_number
                              ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                              : "bg-background text-foreground border-border hover:bg-muted"
                          }`}
                        >
                          {s.label} ({formatRupees(s.subtotal_paise)})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Itemized Order Lines */}
                <div className="space-y-2 max-h-52 overflow-y-auto pr-2">
                  {(billData?.items || [])
                    .filter((it) => selectedSeat === null || it.seat_number === selectedSeat)
                    .map((it, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-none"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#0B1F3B] dark:text-[#FF6A00]">
                            {it.quantity}×
                          </span>
                          <span className="semibold text-foreground">{it.item_name}</span>
                          {(it.guest_label || it.seat_number) && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-bold">
                              {it.guest_label || `Customer ${it.seat_number}`}
                            </Badge>
                          )}
                        </div>
                        <span className="font-extrabold font-mono text-foreground">
                          {formatRupees(it.subtotal_paise)}
                        </span>
                      </div>
                    ))}
                </div>

                {/* Financial Summary */}
                <div className="pt-3 border-t border-border space-y-1.5 text-xs">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Subtotal:</span>
                    <span className="font-mono">{formatRupees(billData.subtotal_paise)}</span>
                  </div>
                  {totalDiscountPaise > 0 && (
                    <div className="flex justify-between text-emerald-600 font-bold">
                      <span>
                        Discount
                        {loyaltyDiscountPaise > 0
                          ? ` (includes ${redeemLoyaltyPoints} loyalty pts)`
                          : ""}
                        :
                      </span>
                      <span className="font-mono">-{formatRupees(totalDiscountPaise)}</span>
                    </div>
                  )}
                  {defaultAcChargePaise > 0 && (
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={handleToggleAcCharge}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                          applyAcCharge
                            ? "border-[#FF6A00] bg-[#FF6A00]/15 text-[#FF6A00]"
                            : "border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        <span>{applyAcCharge ? "✓ AC Charge ON" : "+ Add AC Charge"}</span>
                        <span>
                          (
                          {billData.ac_charge_type === "PERCENT"
                            ? `${Number(billData.ac_charge_value || 0)}%`
                            : formatRupees(defaultAcChargePaise)}
                          )
                        </span>
                      </button>
                      {acChargePaise > 0 && (
                        <span className="font-mono font-bold text-[#FF6A00]">
                          +{formatRupees(acChargePaise)}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="flex justify-between text-base font-extrabold text-foreground pt-2 border-t border-border">
                    <span>Grand Total:</span>
                    <span className="font-mono text-xl text-foreground">
                      {formatRupees(grandTotalPaise)}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-muted-foreground">
                    DEMO RECEIPT - NOT A TAX INVOICE
                  </p>
                </div>
              </div>

              {/* Stage D3: Guest Phone Lookup & Loyalty Points Redemption */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-muted-foreground">
                    Guest Loyalty &amp; Phone Lookup
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Earn 1 pt / ₹100 • Redeem 1 pt = ₹1
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="text"
                    aria-label="Enter guest phone or name"
                    data-testid="billing-guest-phone-input"
                    placeholder="Enter guest phone or name..."
                    value={guestSearchPhone}
                    onChange={(e) => setGuestSearchPhone(e.target.value)}
                    className="h-10 text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="billing-guest-lookup-btn"
                    onClick={() => void handleLookupGuest()}
                    className="h-9 text-xs font-bold shrink-0"
                  >
                    Lookup Guest
                  </Button>
                </div>
                {matchedGuest && (
                  <div
                    data-testid="billing-matched-guest-card"
                    className="p-3 rounded-lg border border-border bg-muted/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-foreground">
                        {matchedGuest.name} ({matchedGuest.phone})
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Available Balance: <strong>{matchedGuest.loyalty_points || 0} pts</strong>
                        {matchedGuest.allergies ? ` • Allergic: ${matchedGuest.allergies}` : ""}
                      </div>
                    </div>
                    {matchedGuest.consent_given && (matchedGuest.loyalty_points || 0) > 0 && (
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor="redeem-pts-input"
                          className="text-[11px] font-semibold text-muted-foreground"
                        >
                          Redeem Pts:
                        </label>
                        <input
                          id="redeem-pts-input"
                          data-testid="billing-redeem-points-input"
                          type="number"
                          min={0}
                          max={matchedGuest.loyalty_points || 0}
                          value={redeemLoyaltyPoints}
                          onChange={(e) =>
                            setRedeemLoyaltyPoints(
                              Math.max(
                                0,
                                Math.min(
                                  matchedGuest.loyalty_points || 0,
                                  Number(e.target.value) || 0
                                )
                              )
                            )
                          }
                          className="w-20 px-2 py-1 rounded border border-input bg-background font-mono text-right font-bold"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Next-Visit Coupon Code or Phone Lookup */}
                <div className="pt-2 border-t border-border/60 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                    <span>Next-Visit Coupon (Code or Mobile)</span>
                    {appliedCoupon && (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedCoupon(null);
                          setCouponInput("");
                        }}
                        className="text-red-600 hover:underline text-[11px]"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {appliedCoupon ? (
                    <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold">{appliedCoupon.code}</span> ·{" "}
                        {appliedCoupon.offer_text} ({appliedCoupon.customer_name})
                      </div>
                      <span className="font-bold text-emerald-700 shrink-0">
                        -{formatRupees(couponDiscountPaise)}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="SMF-7K2Q or 9876543210"
                        className="flex-1 h-8 rounded-lg border border-input bg-background px-2.5 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={couponLookupBusy || !couponInput.trim()}
                        onClick={() => {
                          const raw = couponInput.trim();
                          const isPhone = /^\+?[0-9\s-]{10,}$/.test(raw);
                          void handleLookupAndApplyCoupon(
                            isPhone ? { phone: raw } : { code: raw.toUpperCase() }
                          );
                        }}
                        className="h-8 text-xs font-semibold"
                      >
                        {couponLookupBusy ? "Checking..." : "Apply"}
                      </Button>
                    </div>
                  )}
                  {couponError && <p className="text-[11px] text-red-600">{couponError}</p>}
                </div>

                <StampCardClaimBox />
              </div>

              {/* Settlement Form */}
              <div className="rounded-xl border border-border bg-card p-5 space-y-4">
                <span className="text-xs font-bold text-muted-foreground uppercase">
                  Payment Method
                </span>

                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "CASH" as const, label: "Cash", icon: Banknote },
                    { id: "UPI" as const, label: "UPI QR", icon: QrCode },
                    { id: "CARD" as const, label: "Card", icon: CreditCard },
                  ].map((m) => {
                    const Icon = m.icon;
                    const isSelected = paymentMethod === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id)}
                        className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border text-xs font-bold transition-all ${
                          isSelected
                            ? "border-[#FF6A00] bg-[#FF6A00]/10 text-foreground ring-1 ring-[#FF6A00]"
                            : "border-border bg-card text-muted-foreground hover:border-border/80"
                        }`}
                      >
                        <Icon
                          className={`h-5 w-5 ${isSelected ? "text-[#FF6A00]" : "text-muted-foreground"}`}
                        />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* UPI QR Preview Box */}
                {paymentMethod === "UPI" && (
                  <div className="p-3.5 rounded-lg border border-border bg-muted/20 flex flex-col items-center text-center gap-2">
                    {desktopUpiQrImg ? (
                      <>
                        <img
                          src={desktopUpiQrImg}
                          alt="UPI Payment QR"
                          className="w-40 h-40 rounded-xl bg-white p-1.5 border border-border"
                        />
                        {desktopUpiId && (
                          <span className="text-xs font-mono font-semibold text-muted-foreground">
                            {desktopUpiId}
                          </span>
                        )}
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          Synced to Customer Display • {formatRupees(grandTotalPaise)}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Enable Business UPI ID in Branch Settings to show exact-amount QR.
                      </span>
                    )}
                  </div>
                )}

                {/* Cash Tender Calculation */}
                {paymentMethod === "CASH" && (
                  <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-muted-foreground">
                        Amount Tendered (₹):
                      </span>
                      <div className="w-36">
                        <Input
                          type="number"
                          aria-label="Amount tendered in rupees"
                          value={amountTendered}
                          onChange={(e) => setAmountTendered(e.target.value)}
                          className="h-8 font-mono text-right text-sm font-bold"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between font-bold pt-1 border-t border-border">
                      <span className="text-muted-foreground">Change Due to Guest:</span>
                      <span className="font-mono text-sm text-emerald-600 font-extrabold">
                        {formatRupees(changeDuePaise)}
                      </span>
                    </div>
                  </div>
                )}

                {/* Settle Action Button */}
                <Button
                  className="w-full min-h-[50px] text-base font-extrabold bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] gap-2 shadow-sm"
                  disabled={settling}
                  onClick={handleSettle}
                >
                  <Receipt className="h-5 w-5" />
                  {settling
                    ? "Settling..."
                    : `Settle & Print Receipt (${formatRupees(grandTotalPaise)})`}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Printable 80mm Thermal Receipt Modal */}
      <Dialog open={receiptModalOpen} onOpenChange={setReceiptModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Receipt {settledInvoice?.invoice_number}</DialogTitle>
          </DialogHeader>
          <div className="p-4 bg-white text-black font-mono text-xs rounded-lg border border-border/80 space-y-2 select-all shadow-inner print:shadow-none">
            <div className="text-center pb-2 border-b border-dashed border-gray-400 space-y-0.5">
              {settledInvoice?.logo_url && (
                <img
                  src={resolveMediaUrl(settledInvoice.logo_url)}
                  alt="Restaurant logo"
                  className="h-12 w-auto mx-auto object-contain mb-1"
                />
              )}
              <h2 className="font-black text-sm uppercase">
                {settledInvoice?.legal_name || activeTenant?.tenant_name || "ServeMyFood"}
              </h2>
              {settledInvoice?.branch_name && (
                <p className="text-[11px] text-gray-700">{settledInvoice.branch_name}</p>
              )}
              {settledInvoice?.registered_address && (
                <p className="text-[10px] text-gray-600">{settledInvoice.registered_address}</p>
              )}
              {settledInvoice?.branch_phone && (
                <p className="text-[10px] text-gray-600">Ph: {settledInvoice.branch_phone}</p>
              )}
              {settledInvoice?.gstin && (
                <p className="text-[11px] text-gray-700 font-semibold">
                  GSTIN: {settledInvoice.gstin}
                </p>
              )}
              <p className="text-xs text-gray-700 font-bold">
                {settledInvoice?.gstin && (settledInvoice?.tax_paise || 0) > 0
                  ? "TAX INVOICE"
                  : "BILL OF SUPPLY"}
              </p>
              <p className="text-xs text-gray-600">Bill #: {settledInvoice?.invoice_number}</p>
              <p className="text-xs text-gray-600">
                {settledInvoice?.table_label && settledInvoice.table_label !== "Counter"
                  ? `Table: ${settledInvoice.table_label}`
                  : settledInvoice?.token_number
                    ? `Token: #${settledInvoice.token_number}`
                    : "Counter Order"}{" "}
                • {new Date().toLocaleTimeString()}
              </p>
              {settledInvoice?.cashier_name && (
                <p className="text-[11px] text-gray-600">Cashier: {settledInvoice.cashier_name}</p>
              )}
            </div>

            <div className="py-2 border-b border-dashed border-gray-400 space-y-1">
              {(
                billData?.items ||
                settledInvoice?.items ||
                settledInvoice?.snapshot_lines ||
                []
              ).map((it: any, i: number) => (
                <div key={i} className="flex justify-between text-xs">
                  <span>
                    {it.quantity}x {it.item_name}
                  </span>
                  <span>
                    {formatRupees(it.subtotal_paise || it.unit_price_paise * it.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <ReceiptTaxBreakdown
              subtotalPaise={settledInvoice?.subtotal_paise || 0}
              discountPaise={settledInvoice?.discount_paise || 0}
              acChargePaise={settledInvoice?.ac_charge_paise || 0}
              taxablePaise={settledInvoice?.taxable_paise || 0}
              cgstPaise={settledInvoice?.cgst_paise || 0}
              sgstPaise={settledInvoice?.sgst_paise || 0}
              taxPaise={settledInvoice?.tax_paise || 0}
              taxRatePercent={settledInvoice?.tax_rate_percent || 0}
              taxMode={settledInvoice?.tax_mode || "INCLUSIVE"}
              totalPaise={settledInvoice?.total_paise || 0}
            />
            <div className="flex justify-between text-xs text-gray-600 pt-1">
              <span>
                Payment: {settledInvoice?.payment_method} (
                {settledInvoice?.is_settled ? "PAID" : "UNPAID"})
                {settledInvoice?.payment_reference
                  ? ` | Ref: ${settledInvoice.payment_reference}`
                  : ""}
              </span>
              <span>
                {formatRupees(
                  settledInvoice?.amount_tendered_paise || settledInvoice?.total_paise || 0
                )}
              </span>
            </div>

            {((settledInvoice?.loyalty_points_earned || 0) > 0 ||
              (settledInvoice?.loyalty_points_balance || 0) > 0 ||
              (settledInvoice?.stamp_count || 0) > 0) && (
              <div className="pt-1 border-t border-dashed border-gray-300 text-[11px] text-gray-700 space-y-0.5">
                {((settledInvoice?.loyalty_points_earned || 0) > 0 ||
                  (settledInvoice?.loyalty_points_balance || 0) > 0) && (
                  <div className="flex justify-between">
                    <span>
                      Loyalty Earned: +{settledInvoice?.loyalty_points_earned || 0} pts
                    </span>
                    <span>Balance: {settledInvoice?.loyalty_points_balance || 0} pts</span>
                  </div>
                )}
                {(settledInvoice?.stamp_count || 0) > 0 && (
                  <div className="flex justify-between">
                    <span>Stamp Card:</span>
                    <span>
                      {settledInvoice?.stamp_count} / {settledInvoice?.stamp_target || 5} stamps
                    </span>
                  </div>
                )}
              </div>
            )}

            <ReviewQrFooter
              reviewQrUrl={settledInvoice?.review_qr_url}
              reviewQrLabel={settledInvoice?.review_qr_label}
              receiptFooterText={settledInvoice?.receipt_footer_text}
            />

            {receiptIssuedCoupon && (
              <div className="mt-2 pt-2 border-t border-dashed border-gray-400 text-center space-y-0.5">
                <p className="text-[10px] font-bold uppercase text-gray-700">
                  Next-Visit Reward Coupon
                </p>
                <p className="text-sm font-black tracking-widest text-black">
                  {receiptIssuedCoupon.code}
                </p>
                <p className="text-[10px] text-gray-700">{receiptIssuedCoupon.offer_text}</p>
                <p className="text-[9px] text-gray-600">
                  Valid 14 days · Show at counter on next visit
                </p>
              </div>
            )}
          </div>

          {!receiptIssuedCoupon && (
            <div className="print:hidden flex items-center gap-2 pt-1">
              <input
                type="tel"
                value={receiptIssuePhone}
                onChange={(e) => setReceiptIssuePhone(e.target.value)}
                placeholder="Guest mobile for next-visit coupon (optional)"
                className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={receiptIssueBusy || !receiptIssuePhone.trim()}
                onClick={async () => {
                  setReceiptIssueBusy(true);
                  try {
                    const res = await apiClient.post<{
                      code: string;
                      offer_text: string;
                      expires_at: string;
                    }>("/customers/issue-coupon/", {
                      phone: receiptIssuePhone.trim(),
                      name: matchedGuest?.name || "",
                    });
                    setReceiptIssuedCoupon(res.data);
                    setReceiptIssuePhone("");
                  } catch {
                    setErrorMessage("Enter a valid 10-digit mobile number to issue coupon.");
                  } finally {
                    setReceiptIssueBusy(false);
                  }
                }}
                className="h-9 text-xs font-bold border-[#FF6A00]/60 text-[#0B1F3B] dark:text-foreground"
              >
                {receiptIssueBusy ? "Issuing..." : "Issue Coupon"}
              </Button>
            </div>
          )}

          {settledInvoice && (
            <div className="print:hidden space-y-1.5 pt-1">
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  placeholder="Guest WhatsApp mobile (10 digits)"
                  className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={waSending || !waPhone.trim()}
                  onClick={async () => {
                    setWaSending(true);
                    setWaResult(null);
                    try {
                      await apiClient.post(`/orders/invoices/${settledInvoice.id}/send-whatsapp/`, {
                        phone: waPhone.trim(),
                      });
                      setWaResult({ ok: true, msg: "Bill sent via WhatsApp!" });
                    } catch (err: any) {
                      setWaResult({
                        ok: false,
                        msg:
                          err?.response?.data?.error?.message ||
                          err?.response?.data?.message ||
                          "Failed to send WhatsApp bill.",
                      });
                    } finally {
                      setWaSending(false);
                    }
                  }}
                  className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  {waSending ? "Sending..." : "Send WhatsApp"}
                </Button>
              </div>
              {waResult && (
                <p
                  className={`text-xs font-semibold ${
                    waResult.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
                  }`}
                >
                  {waResult.msg}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="flex sm:justify-between items-center">
            <Button variant="outline" onClick={() => setReceiptModalOpen(false)}>
              Done
            </Button>
            <Button
              className="bg-[#0A192F] text-white gap-2 font-bold"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" /> Print 80mm Receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Stage B: Split Bill (Equal N Shares / By Items) & Merge / Move Items Dialog */}
      <Dialog open={splitModalOpen} onOpenChange={setSplitModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold flex items-center gap-2">
              <Split className="h-4 w-4 text-[#C2410C] dark:text-[#FF6A00]" />
              {usesTables ? "Split Bill & Table Merge — " : "Split Bill — "}
              {usesTables && billData?.table_label && billData.table_label !== "N/A"
                ? `Table ${billData.table_label}`
                : "Counter Order"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            {/* Mode Tabs */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-muted rounded-lg">
              <button
                type="button"
                onClick={() => setSplitMode("EQUAL")}
                className={`py-1.5 rounded-md font-bold transition-colors ${
                  splitMode === "EQUAL"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground"
                }`}
              >
                Equal N Shares
              </button>
              <button
                type="button"
                onClick={() => setSplitMode("ITEMS")}
                className={`py-1.5 rounded-md font-bold transition-colors ${
                  splitMode === "ITEMS"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground"
                }`}
              >
                Split / Move by Items
              </button>
            </div>

            {splitMode === "EQUAL" ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-foreground">
                    Number of Diners / Shares (2–20):
                  </label>
                  <Input
                    type="number"
                    min={2}
                    max={20}
                    value={splitShares}
                    onChange={(e) =>
                      setSplitShares(Math.max(2, Math.min(20, parseInt(e.target.value || "2", 10))))
                    }
                    className="w-24 h-8 font-mono font-bold text-right"
                  />
                </div>
                <div className="p-3 rounded-lg border border-border bg-muted/30 space-y-1.5 max-h-48 overflow-y-auto">
                  {computeEqualSplitShares(grandTotalPaise, splitShares).map((sh) => (
                    <div
                      key={sh.share_index}
                      className="flex items-center justify-between py-1 border-b border-border/50 last:border-none"
                    >
                      <span className="font-semibold text-foreground">{sh.label}</span>
                      <span className="font-mono font-extrabold text-[#FF6A00]">
                        {sh.formatted}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Rounding remainder is assigned to Share 1 so shares sum to{" "}
                  <strong className="text-foreground">{formatRupees(grandTotalPaise)}</strong>{" "}
                  accurately.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-[11px] font-semibold text-muted-foreground">
                  Select dishes to split into Sub-Bill A or move to another open table:
                </div>
                <div className="max-h-44 overflow-y-auto border border-border rounded-lg divide-y divide-border">
                  {(billData?.items || []).map((it, idx) => {
                    const checked = selectedItemIndices.includes(idx);
                    return (
                      <label
                        key={idx}
                        className="flex items-center justify-between p-2.5 cursor-pointer hover:bg-muted/30"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedItemIndices((prev) => [...prev, idx]);
                              } else {
                                setSelectedItemIndices((prev) => prev.filter((i) => i !== idx));
                              }
                            }}
                            className="accent-[#FF6A00]"
                          />
                          <span className="font-semibold">
                            {it.quantity}× {it.item_name}
                          </span>
                        </div>
                        <span className="font-mono font-bold">
                          {formatRupees(it.subtotal_paise)}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {(() => {
                  const selectedPaise = (billData?.items || [])
                    .filter((_, idx) => selectedItemIndices.includes(idx))
                    .reduce((s, it) => s + it.subtotal_paise, 0);
                  const remainingPaise = Math.max(0, grandTotalPaise - selectedPaise);
                  return (
                    <div className="p-3 rounded-lg bg-muted/30 border border-border space-y-1">
                      <div className="flex justify-between font-bold">
                        <span>Split Bill A (Selected):</span>
                        <span className="font-mono text-[#0B1F3B] dark:text-[#FF6A00]">
                          {formatRupees(selectedPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Split Bill B (Remaining):</span>
                        <span className="font-mono">{formatRupees(remainingPaise)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Move Items or Merge into Another Open Order (Dine-in tables only) */}
            {usesTables && sessions.filter((s) => s.id !== selectedSessionId).length > 0 && (
              <div className="pt-3 border-t border-border space-y-2">
                <div className="font-bold text-foreground flex items-center gap-1.5">
                  <ArrowRightLeft className="h-3.5 w-3.5 text-[#C2410C] dark:text-[#FF6A00]" />
                  Combine or Move to Another Open Table
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Target Open Table"
                    value={mergeTargetSessionId}
                    onChange={(e) => setMergeTargetSessionId(e.target.value)}
                    className="flex-1 h-9 px-2.5 text-xs rounded-md border border-input bg-background"
                  >
                    <option value="">Select target open table...</option>
                    {sessions
                      .filter((s) => s.id !== selectedSessionId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.table_label
                            ? `Table ${s.table_label}`
                            : typeof s.table === "object" && s.table?.label
                              ? `Table ${s.table.label}`
                              : s.session_code}
                        </option>
                      ))}
                  </select>
                  {splitMode === "ITEMS" && selectedItemIndices.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!mergeTargetSessionId}
                      onClick={async () => {
                        if (!selectedSessionId || !mergeTargetSessionId) return;
                        const ids = (billData?.items || [])
                          .filter((_, idx) => selectedItemIndices.includes(idx))
                          .map((it) => it.id)
                          .filter(Boolean) as string[];
                        if (ids.length === 0) return;
                        await ordersApi.moveSessionItems(selectedSessionId, {
                          target_session_id: mergeTargetSessionId,
                          item_ids: ids,
                        });
                        setOpsNotice(`Moved ${ids.length} item(s) to target table.`);
                        setSplitModalOpen(false);
                        await fetchSessions();
                        triggerLiveSync({ type: "table.updated" });
                      }}
                      className="h-9 text-xs font-bold"
                    >
                      Move Selected Items
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={!mergeTargetSessionId}
                    onClick={async () => {
                      if (!selectedSessionId || !mergeTargetSessionId) return;
                      await ordersApi.mergeTableSessions(selectedSessionId, {
                        target_session_id: mergeTargetSessionId,
                      });
                      setOpsNotice("Tables merged successfully.");
                      setSplitModalOpen(false);
                      setSelectedSessionId(mergeTargetSessionId);
                      await fetchSessions();
                      triggerLiveSync({ type: "table.updated" });
                    }}
                    className="h-9 bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] text-xs font-bold"
                  >
                    Merge Full Table
                  </Button>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSplitModalOpen(false)} className="text-xs">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hold Open Bill Dialog */}
      <Dialog open={holdBillModalOpen} onOpenChange={setHoldBillModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hold Bill</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <p className="text-muted-foreground">
              Mark{" "}
              <strong className="text-foreground">
                {usesTables && billData?.table_label && billData.table_label !== "N/A"
                  ? `Table ${billData.table_label}`
                  : "Counter Checkout"}
              </strong>{" "}
              ({formatRupees(grandTotalPaise)}) as{" "}
              <strong className="text-foreground">ON HOLD</strong> while settling other guests.
            </p>
            <div>
              <label className="font-semibold block mb-1" htmlFor="billing-hold-reason-input">
                Reason / note (optional)
              </label>
              <Input
                id="billing-hold-reason-input"
                data-testid="billing-hold-reason-input"
                value={holdReasonInput}
                maxLength={80}
                placeholder="e.g. Guest stepped out for cash / UPI retry"
                onChange={(e) => setHoldReasonInput(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setHoldBillModalOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              data-testid="billing-confirm-hold-btn"
              onClick={() => {
                if (!selectedSessionId || !billData || !activeTenant?.tenant_id) return;
                const label =
                  usesTables && billData.table_label && billData.table_label !== "N/A"
                    ? `Table ${billData.table_label}`
                    : "Direct Counter";
                holdBillingSession(activeTenant.tenant_id, {
                  sessionId: selectedSessionId,
                  label,
                  reason: holdReasonInput.trim(),
                  totalPaise: grandTotalPaise,
                  heldAt: new Date().toISOString(),
                });
                setHoldBillModalOpen(false);
                setHoldReasonInput("");
                setOpsNotice(`${label} bill placed on hold.`);
              }}
              className="bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] text-xs font-bold"
            >
              Put Bill on Hold
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReservationsModal
        open={reservationsOpen}
        onOpenChange={setReservationsOpen}
        tables={branchTables}
        defaultBranchId={activeBranchId || undefined}
        onTableStatusChanged={fetchSessions}
      />
    </div>
  );
};
