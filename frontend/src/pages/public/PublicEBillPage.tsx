import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Printer, Star, Receipt } from "lucide-react";
import { formatRupees } from "../../utils/currency";
import { SocialLinksBar } from "../../components/public/SocialLinksBar";

interface EBillPayload {
  id: string;
  invoice_number: string;
  created_at: string | null;
  restaurant_name: string;
  legal_name: string;
  branch_name: string;
  registered_address: string;
  branch_phone: string;
  gstin: string;
  logo_url: string;
  google_review_url: string;
  instagram_url?: string;
  youtube_url?: string;
  facebook_url?: string;
  table_label: string;
  payment_method: string;
  is_settled: boolean;
  subtotal_paise: number;
  discount_paise: number;
  ac_charge_paise: number;
  tax_rate_percent: string;
  cgst_paise: number;
  sgst_paise: number;
  tax_paise: number;
  total_paise: number;
  items: Array<{
    item_name?: string;
    quantity?: number;
    unit_price_paise?: number;
    subtotal_paise?: number;
  }>;
  loyalty_points: number | null;
}

export const PublicEBillPage: React.FC = () => {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const [bill, setBill] = useState<EBillPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!invoiceId) return;
    let active = true;
    const base = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");
    fetch(`${base}/orders/public/ebill/${encodeURIComponent(invoiceId)}/`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Not found");
        return (await res.json()) as EBillPayload;
      })
      .then((data) => {
        if (active) setBill(data);
      })
      .catch(() => {
        if (active) setError("This eBill link is invalid or unavailable.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [invoiceId]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !bill) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <Receipt className="w-12 h-12 text-slate-300 mb-3" />
        <h1 className="text-lg font-bold text-slate-800">eBill Unavailable</h1>
        <p className="text-sm text-slate-500 mt-1">{error}</p>
      </div>
    );
  }

  const isTaxInvoice = Boolean(bill.gstin && bill.tax_paise > 0);

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4 print:bg-white print:p-0">
      <div className="max-w-md mx-auto space-y-4">
        <div className="bg-white rounded-2xl shadow-md border border-slate-200 overflow-hidden print:shadow-none print:border-0">
          {/* Top Brand Header */}
          <div className="bg-[#0B1F3A] text-white px-5 py-4 text-center space-y-1">
            {bill.logo_url && (
              <img
                src={bill.logo_url}
                alt={bill.restaurant_name}
                className="h-12 w-auto mx-auto object-contain rounded-lg bg-white p-1 mb-1"
              />
            )}
            <h1 className="text-lg font-black">{bill.legal_name || bill.restaurant_name}</h1>
            <p className="text-xs text-slate-300">{bill.branch_name}</p>
            {bill.registered_address && (
              <p className="text-[11px] text-slate-300">{bill.registered_address}</p>
            )}
            {bill.gstin && (
              <p className="text-[11px] font-mono text-amber-300">GSTIN: {bill.gstin}</p>
            )}
          </div>

          <div className="p-5 space-y-4 font-mono text-xs text-slate-800">
            {/* Paid Status + Meta */}
            <div className="flex items-center justify-between border-b border-dashed border-slate-300 pb-3">
              <div>
                <div className="font-bold text-sm">{isTaxInvoice ? "TAX INVOICE" : "eBill RECEIPT"}</div>
                <div className="text-slate-500">#{bill.invoice_number}</div>
                <div className="text-slate-500">{bill.table_label}</div>
              </div>
              <div className="text-right">
                {bill.is_settled && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-sans font-bold text-[11px]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    PAID ({bill.payment_method})
                  </span>
                )}
                {bill.created_at && (
                  <div className="text-slate-500 mt-1">
                    {new Date(bill.created_at).toLocaleString()}
                  </div>
                )}
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2 border-b border-dashed border-slate-300 pb-3">
              {bill.items.map((it, idx) => (
                <div key={idx} className="flex justify-between gap-2">
                  <span>
                    {it.quantity || 1}x {it.item_name || "Item"}
                  </span>
                  <span className="font-bold shrink-0">
                    {formatRupees(
                      it.subtotal_paise ?? (it.unit_price_paise || 0) * (it.quantity || 1)
                    )}
                  </span>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatRupees(bill.subtotal_paise)}</span>
              </div>
              {bill.discount_paise > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span>-{formatRupees(bill.discount_paise)}</span>
                </div>
              )}
              {bill.ac_charge_paise > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>AC Charge</span>
                  <span>{formatRupees(bill.ac_charge_paise)}</span>
                </div>
              )}
              {bill.tax_paise > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>GST ({bill.tax_rate_percent}%)</span>
                  <span>{formatRupees(bill.tax_paise)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-black pt-2 border-t border-slate-200 text-[#0B1F3A]">
                <span>TOTAL</span>
                <span>{formatRupees(bill.total_paise)}</span>
              </div>
            </div>

            {bill.loyalty_points !== null && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-sans text-xs font-bold text-center">
                Loyalty Wallet Balance: {bill.loyalty_points} pts
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-2.5 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 h-11 rounded-xl bg-[#0B1F3A] text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow"
          >
            <Printer className="w-4 h-4" />
            Save / Print PDF
          </button>
          {bill.google_review_url && (
            <a
              href={bill.google_review_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 h-11 rounded-xl bg-[#FF6A00] text-[#0B1F3A] font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow"
            >
              <Star className="w-4 h-4" />
              Rate Us on Google
            </a>
          )}
        </div>

        {/* Social Media Links (only shown if owner configured them) */}
        <SocialLinksBar
          instagramUrl={bill.instagram_url}
          youtubeUrl={bill.youtube_url}
          facebookUrl={bill.facebook_url}
        />

        <p className="text-center text-[11px] text-slate-400 print:hidden">
          Powered by ServeMyFood
        </p>
      </div>
    </div>
  );
};

export default PublicEBillPage;
