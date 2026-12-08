import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import "../../i18n";
import { CheckCircle2, Clock, Globe, Lock, Receipt, RefreshCw, Truck } from "lucide-react";
import QRCode from "qrcode";
import {
  PublicWhatsAppReceiptResponse,
  PublicWhatsAppTrackResponse,
  whatsappApi,
} from "../../api/whatsapp";
import { formatRupees } from "../../utils/currency";
import { Button } from "../../components/ui/button";

export const WhatsAppTrackerPage: React.FC = () => {
  const { trackingToken = "" } = useParams<{ trackingToken: string }>();
  const { t, i18n } = useTranslation();

  const [track, setTrack] = useState<PublicWhatsAppTrackResponse | null>(null);
  const [receipt, setReceipt] = useState<PublicWhatsAppReceiptResponse | null>(null);
  const [upiQrImg, setUpiQrImg] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await whatsappApi.getPublicOrderTrack(trackingToken);
      setTrack(res.data);
      if (res.data.upi_qr_uri) {
        const dataUrl = await QRCode.toDataURL(res.data.upi_qr_uri, { width: 180 });
        setUpiQrImg(dataUrl);
      } else {
        setUpiQrImg("");
      }
      if (res.data.show_bill) {
        try {
          const rec = await whatsappApi.getPublicOrderReceipt(trackingToken);
          setReceipt(rec.data);
        } catch {
          setReceipt(null);
        }
      } else {
        setReceipt(null);
      }
      setErrorMsg(null);
    } catch {
      setErrorMsg("Order not found.");
    } finally {
      setLoading(false);
    }
  }, [trackingToken]);

  useEffect(() => {
    void loadStatus();
    const timer = window.setInterval(() => void loadStatus(), 8000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  const lang = (i18n.language || "en").startsWith("ta") ? "ta" : "en";

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (errorMsg || !track) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <div className="max-w-md w-full rounded-2xl border bg-card p-6 text-center text-sm text-destructive">
          {errorMsg || "Unavailable"}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-10">
      <header className="bg-[#0B1F3B] text-white px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="font-bold text-base">{track.display_name}</h1>
          <p className="text-xs text-slate-300">
            {track.branch_name} • #{track.order_number}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadStatus()}
            className="text-xs bg-white/10 border-white/20 text-white hover:bg-white/20"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void i18n.changeLanguage(lang === "en" ? "ta" : "en")}
            className="text-xs bg-white/10 border-white/20 text-white hover:bg-white/20"
          >
            <Globe className="w-3.5 h-3.5 mr-1" />
            {lang === "en" ? "தமிழ்" : "English"}
          </Button>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        <section className="rounded-xl border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-bold text-muted-foreground">
              {t("whatsapp.trackerTitle")}
            </span>
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-900">
              {track.status.replace(/_/g, " ")}
            </span>
          </div>

          {track.status === "CANCELLED" && track.rejected_reason && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
              <p className="font-bold">{t("whatsapp.rejectedLabel")}</p>
              <p>{track.rejected_reason}</p>
            </div>
          )}

          {track.order_workflow === "DELIVERY" && track.delivery_status !== "NONE" && (
            <div className="p-3 rounded-lg bg-muted/40 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#0B1F3B]" />
                <span>
                  {t("whatsapp.deliveryStatusLabel")}:{" "}
                  <strong>{track.delivery_status.replace(/_/g, " ")}</strong>
                </span>
              </div>
              {track.rider_first_name && (
                <span>
                  {t("whatsapp.riderLabel")}: <strong>{track.rider_first_name}</strong>
                </span>
              )}
            </div>
          )}

          <div className="divide-y text-xs">
            {track.items.map((it, idx) => (
              <div key={idx} className="py-2 flex items-center justify-between">
                <span>
                  {it.quantity}× {it.item_name}
                  {it.variant_name ? ` (${it.variant_name})` : ""}
                </span>
                <span className="font-semibold">{formatRupees(it.subtotal_paise)}</span>
              </div>
            ))}
            {track.delivery_fee_paise > 0 && (
              <div className="py-2 flex items-center justify-between text-muted-foreground">
                <span>{t("whatsapp.deliveryFee")}</span>
                <span>{formatRupees(track.delivery_fee_paise)}</span>
              </div>
            )}
            <div className="pt-2 flex items-center justify-between text-sm font-bold">
              <span>Total</span>
              <span>{formatRupees(track.total_paise)}</span>
            </div>
          </div>
        </section>

        {!track.show_bill && upiQrImg && (
          <section className="rounded-xl border bg-card p-4 text-center space-y-2">
            <img
              src={upiQrImg}
              alt="UPI QR"
              className="mx-auto w-40 h-40 rounded border p-1 bg-white"
            />
            <p className="text-xs text-muted-foreground">{t("whatsapp.upiPayPrompt")}</p>
          </section>
        )}

        {!track.show_bill ? (
          <section
            data-testid="wa-receipt-locked"
            className="rounded-xl border border-dashed bg-muted/20 p-4 flex items-center gap-3 text-xs text-muted-foreground"
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>{t("whatsapp.receiptLocked")}</span>
          </section>
        ) : (
          receipt && (
            <section
              data-testid="wa-demo-receipt"
              className="rounded-xl border bg-card p-4 space-y-3"
            >
              <div className="flex items-center justify-between border-b pb-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  {t("whatsapp.paidLabel")}
                </span>
                <span className="text-[11px] font-mono text-muted-foreground">
                  {receipt.invoice_number}
                </span>
              </div>
              <div className="text-center text-xs font-extrabold tracking-wider bg-slate-100 py-1.5 rounded text-slate-900">
                {receipt.demo_notice}
              </div>
              <div className="space-y-1 text-xs">
                {receipt.items.map((it, i) => (
                  <div key={i} className="flex justify-between">
                    <span>
                      {it.quantity}× {it.item_name}
                    </span>
                    <span>{formatRupees(it.subtotal_paise)}</span>
                  </div>
                ))}
                {receipt.delivery_fee_paise > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("whatsapp.deliveryFee")}</span>
                    <span>{formatRupees(receipt.delivery_fee_paise)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm border-t pt-2">
                  <span className="flex items-center gap-1">
                    <Receipt className="w-4 h-4" /> Total
                  </span>
                  <span>{formatRupees(receipt.total_paise)}</span>
                </div>
              </div>
            </section>
          )
        )}

        <p className="text-center text-[11px] text-muted-foreground flex items-center justify-center gap-1">
          <Clock className="w-3 h-3" /> Updates refresh automatically
        </p>
      </main>
    </div>
  );
};
export default WhatsAppTrackerPage;
