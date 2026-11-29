import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { QrCode, CheckCircle2 } from "lucide-react";
import { BottomSheet } from "./PhoneSheets";
import { Button } from "../ui/button";
import { formatRupees } from "../../utils/currency";

interface UpiQrSheetProps {
  open: boolean;
  onClose: () => void;
  venueName: string;
  label: string;
  amountPaise: number;
  upiId?: string;
  readOnlyNotice?: string;
  onConfirmPaid?: () => void;
  busy?: boolean;
}

export const UpiQrSheet: React.FC<UpiQrSheetProps> = ({
  open,
  onClose,
  venueName,
  label,
  amountPaise,
  upiId,
  readOnlyNotice,
  onConfirmPaid,
  busy = false,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    const rupees = (Math.max(0, amountPaise) / 100).toFixed(2);
    const pa = (upiId || "").trim() || "servemyfood@upi";
    const pn = encodeURIComponent((venueName || "ServeMyFood").slice(0, 40));
    const tn = encodeURIComponent(`${label || "Bill"}`.slice(0, 40));
    const upiUri = `upi://pay?pa=${encodeURIComponent(pa)}&pn=${pn}&am=${rupees}&cu=INR&tn=${tn}`;
    void QRCode.toDataURL(upiUri, { width: 240, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(""));
  }, [open, venueName, label, amountPaise, upiId]);

  return (
    <BottomSheet open={open} onClose={onClose} title={`UPI QR · ${label}`}>
      <div className="space-y-4 text-center">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">{venueName || "Restaurant"}</p>
          <p className="text-3xl font-extrabold text-foreground tabular-nums mt-0.5">
            {formatRupees(amountPaise)}
          </p>
        </div>

        <div className="mx-auto w-56 h-56 rounded-2xl border-2 border-[#0B1F3B]/15 bg-white p-3 flex items-center justify-center shadow-xs">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`UPI QR for ${label}`}
              className="w-full h-full object-contain"
            />
          ) : (
            <QrCode className="h-16 w-16 text-muted-foreground" />
          )}
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed px-2">
          {readOnlyNotice ||
            "Ask the guest to scan with Google Pay, PhonePe, or Paytm. Cashier confirms Paid at counter."}
        </p>

        <div className="flex items-center gap-3 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="flex-1 min-h-[52px] rounded-xl font-bold text-sm"
          >
            Close
          </Button>
          {onConfirmPaid && (
            <Button
              type="button"
              disabled={busy}
              onClick={onConfirmPaid}
              className="flex-1 min-h-[52px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-sm gap-1.5"
            >
              <CheckCircle2 className="h-4 w-4" />
              {busy ? "Settling..." : "Mark UPI Paid"}
            </Button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
