import React, { useCallback, useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  IndianRupee,
  PackageCheck,
} from "lucide-react";
import { apiClient } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { formatRupees } from "../../utils/currency";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";

interface DeliveryOrderItem {
  id: string;
  item_name: string;
  quantity: number;
  subtotal_paise: number;
}

interface DeliveryOrder {
  id: string;
  order_number: string;
  source?: string;
  status: string;
  payment_status: string;
  guest_label: string;
  guest_phone: string;
  delivery_status: string;
  delivery_address: string;
  delivery_landmark: string;
  delivery_otp: string;
  delivery_code_attempts?: number;
  delivery_code_locked?: boolean;
  assigned_rider_name: string | null;
  cod_collected_paise: number;
  total_paise: number;
  placed_at: string;
  delivered_at: string | null;
  items: DeliveryOrderItem[];
}

interface DeliveryQueueResponse {
  active: DeliveryOrder[];
  completed_today: DeliveryOrder[];
  summary: {
    delivered_count: number;
    cod_collected_paise: number;
  };
}

export const DeliveryAppPage: React.FC = () => {
  const { activeRole } = useAuth();
  const canOverrideCode = activeRole === "OWNER" || activeRole === "BRANCH_MANAGER";
  const [data, setData] = useState<DeliveryQueueResponse>({
    active: [],
    completed_today: [],
    summary: { delivered_count: 0, cod_collected_paise: 0 },
  });
  const [tab, setTab] = useState<"ACTIVE" | "COMPLETED">("ACTIVE");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [overrideInputs, setOverrideInputs] = useState<Record<string, string>>({});
  const [codInputs, setCodInputs] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<DeliveryQueueResponse>("/orders/delivery-queue/");
      setData(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || "Failed to load deliveries.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleStartDelivery = async (order: DeliveryOrder) => {
    setBusyId(order.id);
    setError(null);
    setNotice(null);
    try {
      await apiClient.post(`/orders/${order.id}/start-delivery/`);
      setNotice(`Order ${order.order_number} marked Out for Delivery!`);
      await loadQueue();
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || "Could not start delivery.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCompleteDelivery = async (order: DeliveryOrder) => {
    setBusyId(order.id);
    setError(null);
    setNotice(null);
    try {
      const rawCod = codInputs[order.id];
      const defaultCodPaise = order.payment_status === "PAID" ? 0 : order.total_paise;
      const codPaise =
        rawCod !== undefined && rawCod.trim() !== ""
          ? Math.round(Number(rawCod) * 100)
          : defaultCodPaise;

      const suppliedCode = (otpInputs[order.id] || "").trim();
      const suppliedOverride = (overrideInputs[order.id] || "").trim();
      await apiClient.post(`/orders/${order.id}/complete-delivery/`, {
        code: suppliedCode,
        otp: suppliedCode,
        ...(suppliedOverride ? { override_reason: suppliedOverride } : {}),
        cod_collected_paise: Number.isNaN(codPaise) ? 0 : Math.max(0, codPaise),
      });
      setNotice(`Order ${order.order_number} delivered!`);
      await loadQueue();
    } catch (err: unknown) {
      const apiErr = err as {
        response?: {
          data?: {
            code?: string[];
            otp?: string[];
            override_reason?: string[];
            error?: { message?: string };
          };
        };
      };
      setError(
        apiErr?.response?.data?.code?.[0] ||
          apiErr?.response?.data?.otp?.[0] ||
          apiErr?.response?.data?.override_reason?.[0] ||
          apiErr?.response?.data?.error?.message ||
          "Could not complete delivery."
      );
      await loadQueue();
    } finally {
      setBusyId(null);
    }
  };

  const list = tab === "ACTIVE" ? data.active : data.completed_today;

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#FFF3E0] text-[#FF6A00] flex items-center justify-center">
            <Bike className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#0B1F3B] dark:text-foreground">
              Delivery Partner App
            </h1>
            <p className="text-xs text-muted-foreground">
              Pickup orders, navigate, and mark deliveries complete
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadQueue()}
          className="min-h-[40px]"
        >
          <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-card p-3.5 flex items-center gap-3">
          <PackageCheck className="w-8 h-8 text-emerald-600 shrink-0" />
          <div>
            <p className="text-xs text-muted-foreground">Delivered Today</p>
            <p className="text-xl font-bold">{data.summary.delivered_count}</p>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5 flex items-center gap-3">
          <IndianRupee className="w-8 h-8 text-[#FF6A00] shrink-0" />
          <div>
            <p className="text-xs text-muted-foreground">COD Cash Collected</p>
            <p className="text-xl font-bold">{formatRupees(data.summary.cod_collected_paise)}</p>
          </div>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="flex gap-2 border-b border-border pb-2">
        <Button
          variant={tab === "ACTIVE" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("ACTIVE")}
          className={tab === "ACTIVE" ? "bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B]" : ""}
        >
          Active ({data.active.length})
        </Button>
        <Button
          variant={tab === "COMPLETED" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("COMPLETED")}
          className={tab === "COMPLETED" ? "bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B]" : ""}
        >
          Completed Today ({data.completed_today.length})
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div key={n} className="h-36 rounded-xl bg-muted/60 animate-pulse" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground rounded-xl border border-dashed">
          {tab === "ACTIVE"
            ? "No active delivery orders right now."
            : "No completed deliveries yet today."}
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((ord) => {
            const isOut = ord.delivery_status === "OUT_FOR_DELIVERY";
            const isDone = ord.delivery_status === "DELIVERED";
            const isPaid = ord.payment_status === "PAID";
            const mapQuery = encodeURIComponent(
              [ord.delivery_address, ord.delivery_landmark].filter(Boolean).join(", ")
            );

            return (
              <div
                key={ord.id}
                className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-base">#{ord.order_number}</span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        {ord.delivery_status.replace(/_/g, " ")}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          isPaid
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-orange-100 text-orange-800"
                        }`}
                      >
                        {isPaid ? "PAID" : `Collect ${formatRupees(ord.total_paise)} (COD)`}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {ord.guest_label || "Guest"}
                      {ord.assigned_rider_name ? ` • Rider: ${ord.assigned_rider_name}` : ""}
                    </p>
                  </div>
                  <span className="font-bold text-base">{formatRupees(ord.total_paise)}</span>
                </div>

                {ord.delivery_address && (
                  <div className="text-xs bg-muted/40 rounded-lg p-2.5 flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-[#FF6A00] shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="font-medium text-foreground">{ord.delivery_address}</p>
                      {ord.delivery_landmark && (
                        <p className="text-muted-foreground">Landmark: {ord.delivery_landmark}</p>
                      )}
                    </div>
                  </div>
                )}

                <div className="text-xs text-muted-foreground">
                  {ord.items.map((it) => `${it.quantity}× ${it.item_name}`).join(", ")}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {ord.guest_phone && (
                    <a
                      href={`tel:${ord.guest_phone}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold hover:bg-muted"
                    >
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                      Call
                    </a>
                  )}
                  {mapQuery && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold hover:bg-muted"
                    >
                      <Navigation className="w-3.5 h-3.5 text-blue-600" />
                      Navigate
                    </a>
                  )}

                  {!isDone && !isOut && (
                    <Button
                      size="sm"
                      disabled={busyId === ord.id}
                      onClick={() => void handleStartDelivery(ord)}
                      className="ml-auto bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-semibold min-h-[38px]"
                    >
                      <Bike className="w-4 h-4 mr-1.5" />
                      {busyId === ord.id ? "Starting..." : "Start Delivery"}
                    </Button>
                  )}

                  {!isDone && isOut && (
                    <div className="w-full flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
                      {(ord.delivery_otp || ord.source === "WHATSAPP") &&
                        !ord.delivery_code_locked && (
                          <Input
                            type="text"
                            maxLength={6}
                            placeholder={ord.source === "WHATSAPP" ? "4-digit Code" : "4-digit OTP"}
                            data-testid={`delivery-code-input-${ord.order_number}`}
                            value={otpInputs[ord.id] ?? ""}
                            onChange={(e) =>
                              setOtpInputs((prev) => ({ ...prev, [ord.id]: e.target.value }))
                            }
                            className="h-9 w-28 text-xs font-mono"
                          />
                        )}
                      {ord.delivery_code_locked && (
                        <span className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">
                          Locked after 5 wrong attempts (manager override required)
                        </span>
                      )}
                      {canOverrideCode && ord.source === "WHATSAPP" && (
                        <Input
                          type="text"
                          maxLength={120}
                          placeholder="Override reason (manager)"
                          value={overrideInputs[ord.id] ?? ""}
                          onChange={(e) =>
                            setOverrideInputs((prev) => ({ ...prev, [ord.id]: e.target.value }))
                          }
                          className="h-9 w-44 text-xs"
                        />
                      )}
                      {!isPaid && (
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          placeholder={`COD ₹${(ord.total_paise / 100).toFixed(0)}`}
                          value={codInputs[ord.id] ?? ""}
                          onChange={(e) =>
                            setCodInputs((prev) => ({ ...prev, [ord.id]: e.target.value }))
                          }
                          className="h-9 w-28 text-xs"
                        />
                      )}
                      <Button
                        size="sm"
                        data-testid={`mark-delivered-btn-${ord.order_number}`}
                        disabled={busyId === ord.id}
                        onClick={() => void handleCompleteDelivery(ord)}
                        className="ml-auto bg-emerald-600 hover:bg-emerald-700 text-white font-semibold min-h-[38px]"
                      >
                        <CheckCircle2 className="w-4 h-4 mr-1.5" />
                        {busyId === ord.id ? "Saving..." : "Mark Delivered"}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
