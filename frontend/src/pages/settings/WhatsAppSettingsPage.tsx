import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ban, Check, Copy, ShieldAlert, Trash2 } from "lucide-react";
import { BranchWhatsAppConfig, WhatsAppCustomerSummary, whatsappApi } from "../../api/whatsapp";
import { useAuth } from "../../context/AuthContext";
import { PageHeader } from "../../components/app/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";

export const WhatsAppSettingsPage: React.FC = () => {
  const { t } = useTranslation();
  const { activeRole, activeTenant } = useAuth();
  const isOwner = activeRole === "OWNER";
  const branchId = activeTenant?.branch_ids?.[0];

  const [cfg, setCfg] = useState<BranchWhatsAppConfig | null>(null);
  const [customers, setCustomers] = useState<WhatsAppCustomerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [areasText, setAreasText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfgRes, custRes] = await Promise.all([
        whatsappApi.getBranchConfig(branchId),
        whatsappApi.listCustomers(branchId),
      ]);
      setCfg(cfgRes.data);
      setAreasText((cfgRes.data.allowed_delivery_areas || []).join(", "));
      setCustomers(custRes.data);
    } catch {
      setError("Failed to load WhatsApp settings.");
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!cfg) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const areas = areasText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await whatsappApi.updateBranchConfig(
        {
          code: cfg.code,
          is_enabled: cfg.is_enabled,
          auto_accept: cfg.auto_accept,
          auto_accept_cap_paise: cfg.auto_accept_cap_paise,
          accept_reminder_minutes: cfg.accept_reminder_minutes,
          min_order_paise: cfg.min_order_paise,
          first_order_cash_cap_paise: cfg.first_order_cash_cap_paise,
          max_open_orders_per_customer: cfg.max_open_orders_per_customer,
          max_orders_per_day: cfg.max_orders_per_day,
          allow_cod: cfg.allow_cod,
          delivery_enabled: cfg.delivery_enabled,
          takeaway_enabled: cfg.takeaway_enabled,
          delivery_fee_paise: cfg.delivery_fee_paise,
          delivery_radius_km: cfg.delivery_radius_km,
          branch_lat: cfg.branch_lat,
          branch_lng: cfg.branch_lng,
          allowed_delivery_areas: areas,
          monthly_message_cap: cfg.monthly_message_cap,
          send_confirmed_msg: cfg.send_confirmed_msg,
          send_out_for_delivery_msg: cfg.send_out_for_delivery_msg,
          send_ready_for_pickup_msg: cfg.send_ready_for_pickup_msg,
          send_delivered_receipt_msg: cfg.send_delivered_receipt_msg,
          send_rejected_msg: cfg.send_rejected_msg,
          retention_days: cfg.retention_days,
        },
        cfg.branch_id
      );
      setCfg((prev) => (prev ? { ...prev, ...res.data } : res.data));
      setNotice(t("common.saved"));
    } catch {
      setError(t("common.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBlock = async (cust: WhatsAppCustomerSummary) => {
    await whatsappApi.toggleCustomerBlock(cust.id, !cust.is_blocked);
    await load();
  };

  const handleRemoveData = async (cust: WhatsAppCustomerSummary) => {
    await whatsappApi.removeCustomerData(cust.id);
    setNotice(t("whatsapp.removeDataSuccess"));
    await load();
  };

  if (loading || !cfg) {
    return <div className="p-6 text-sm text-muted-foreground">{t("common.loading")}</div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("whatsapp.settingsTitle")}
        description={t("whatsapp.settingsSubtitle")}
        actions={
          <Button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-bold"
            data-testid="wa-settings-save-btn"
          >
            {saving ? t("common.saving") : t("common.save")}
          </Button>
        }
      />

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{cfg.branch_name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={cfg.is_enabled}
                onChange={(e) => setCfg({ ...cfg, is_enabled: e.target.checked })}
              />
              {t("whatsapp.enableToggle")}
            </label>

            <div>
              <label className="text-xs font-semibold block mb-1">
                {t("whatsapp.branchCodeLabel")}
              </label>
              <Input
                value={cfg.code}
                maxLength={12}
                onChange={(e) => setCfg({ ...cfg, code: e.target.value.toUpperCase() })}
                className="font-mono uppercase"
              />
            </div>

            {cfg.wa_me_link && (
              <div className="p-3 rounded-lg bg-muted/40 border space-y-1.5">
                <p className="text-xs font-bold">{t("whatsapp.orderLinkLabel")}</p>
                <div className="flex items-center gap-2">
                  <code className="text-xs break-all flex-1">{cfg.wa_me_link}</code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(cfg.wa_me_link);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 2000);
                    }}
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={cfg.auto_accept}
                onChange={(e) => setCfg({ ...cfg, auto_accept: e.target.checked })}
              />
              {t("whatsapp.autoAcceptLabel")}
            </label>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Auto-accept cap (Rs)</label>
                <Input
                  type="number"
                  value={Math.round(cfg.auto_accept_cap_paise / 100)}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      auto_accept_cap_paise: Math.max(0, Number(e.target.value) * 100),
                    })
                  }
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Reminder wait (min)</label>
                <Input
                  type="number"
                  value={cfg.accept_reminder_minutes}
                  onChange={(e) =>
                    setCfg({ ...cfg, accept_reminder_minutes: Math.max(1, Number(e.target.value)) })
                  }
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Delivery &amp; Safety Limits</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={cfg.delivery_enabled}
                  onChange={(e) => setCfg({ ...cfg, delivery_enabled: e.target.checked })}
                />
                {t("whatsapp.delivery")}
              </label>
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={cfg.takeaway_enabled}
                  onChange={(e) => setCfg({ ...cfg, takeaway_enabled: e.target.checked })}
                />
                {t("whatsapp.takeaway")}
              </label>
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={cfg.allow_cod}
                  onChange={(e) => setCfg({ ...cfg, allow_cod: e.target.checked })}
                />
                Allow Cash (COD)
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold block mb-1">Delivery Fee (Rs)</label>
                <Input
                  type="number"
                  value={Math.round(cfg.delivery_fee_paise / 100)}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      delivery_fee_paise: Math.max(0, Number(e.target.value) * 100),
                    })
                  }
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Min Order (Rs)</label>
                <Input
                  type="number"
                  value={Math.round(cfg.min_order_paise / 100)}
                  onChange={(e) =>
                    setCfg({ ...cfg, min_order_paise: Math.max(0, Number(e.target.value) * 100) })
                  }
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">1st Order Cash Cap (Rs)</label>
                <Input
                  type="number"
                  value={Math.round(cfg.first_order_cash_cap_paise / 100)}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      first_order_cash_cap_paise: Math.max(0, Number(e.target.value) * 100),
                    })
                  }
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Radius (km)</label>
                <Input
                  value={cfg.delivery_radius_km}
                  onChange={(e) => setCfg({ ...cfg, delivery_radius_km: e.target.value })}
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Max Open Orders</label>
                <Input
                  type="number"
                  value={cfg.max_open_orders_per_customer}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      max_open_orders_per_customer: Math.max(1, Number(e.target.value)),
                    })
                  }
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Max Orders / Day</label>
                <Input
                  type="number"
                  value={cfg.max_orders_per_day}
                  onChange={(e) =>
                    setCfg({ ...cfg, max_orders_per_day: Math.max(1, Number(e.target.value)) })
                  }
                />
              </div>
            </div>

            <div>
              <label className="font-semibold block mb-1">
                Allowed Delivery Areas (comma separated)
              </label>
              <Input
                value={areasText}
                onChange={(e) => setAreasText(e.target.value)}
                placeholder="Indiranagar, Koramangala"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("whatsapp.monthlyCapTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex justify-between font-semibold">
              <span>Sent this month</span>
              <span>
                {cfg.monthly_messages_sent} / {cfg.monthly_message_cap}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold block mb-1">Monthly Message Cap</label>
                <Input
                  type="number"
                  value={cfg.monthly_message_cap}
                  onChange={(e) =>
                    setCfg({ ...cfg, monthly_message_cap: Math.max(1, Number(e.target.value)) })
                  }
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Data Retention (Days)</label>
                <Input
                  type="number"
                  value={cfg.retention_days}
                  onChange={(e) =>
                    setCfg({ ...cfg, retention_days: Math.max(7, Number(e.target.value)) })
                  }
                />
              </div>
            </div>
            <p className="font-bold pt-2">{t("whatsapp.eventSwitchesTitle")}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfg.send_confirmed_msg}
                  onChange={(e) => setCfg({ ...cfg, send_confirmed_msg: e.target.checked })}
                />
                Order Confirmed
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfg.send_out_for_delivery_msg}
                  onChange={(e) => setCfg({ ...cfg, send_out_for_delivery_msg: e.target.checked })}
                />
                Out for Delivery (with code)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfg.send_ready_for_pickup_msg}
                  onChange={(e) => setCfg({ ...cfg, send_ready_for_pickup_msg: e.target.checked })}
                />
                Ready for Pickup
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfg.send_delivered_receipt_msg}
                  onChange={(e) => setCfg({ ...cfg, send_delivered_receipt_msg: e.target.checked })}
                />
                Delivered + Receipt Link
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfg.send_rejected_msg}
                  onChange={(e) => setCfg({ ...cfg, send_rejected_msg: e.target.checked })}
                />
                Rejected / Cancelled Reason
              </label>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              {t("whatsapp.customersTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {customers.length === 0 ? (
              <p className="text-muted-foreground">No WhatsApp customer sessions yet.</p>
            ) : (
              customers.map((c) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-lg border flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold">
                      {c.is_anonymized ? "Removed" : c.display_name} ({c.phone_hash_short})
                    </p>
                    <p className="text-muted-foreground">
                      Orders: {c.orders_count}
                      {c.opted_out ? " • Opted Out" : ""}
                      {c.is_blocked ? " • Blocked" : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleToggleBlock(c)}
                    >
                      <Ban className="w-3.5 h-3.5 mr-1" />
                      {c.is_blocked ? t("whatsapp.unblockBtn") : t("whatsapp.blockBtn")}
                    </Button>
                    {isOwner && !c.is_anonymized && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleRemoveData(c)}
                        className="text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                        {t("whatsapp.removeDataBtn")}
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
export default WhatsAppSettingsPage;
