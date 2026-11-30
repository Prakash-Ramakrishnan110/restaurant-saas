import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { QrCode, CheckCircle2, AlertTriangle } from "lucide-react";
import { BottomSheet } from "./PhoneSheets";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatRupees } from "../../utils/currency";

interface UpiQrSheetProps {
  open: boolean;
  onClose: () => void;
  venueName: string;
  label: string;
  amountPaise: number;
  upiUri?: string;
  requireReference?: boolean;
  readOnlyNotice?: string;
  onConfirmPaid?: (paymentReference: string) => void;
  busy?: boolean;
}

export const UpiQrSheet: React.FC<UpiQrSheetProps> = ({
  open,
  onClose,
  venueName,
  label,
  amountPaise,
  upiUri,
  requireReference = true,
  readOnlyNotice,
  onConfirmPaid,
  busy = false,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [paymentRef, setPaymentRef] = useState<string>("");

  useEffect(() => {
    if (!open) {
      setPaymentRef("");
      return;
    }
    if (!upiUri) {
      setQrDataUrl("");
      return;
    }
    void QRCode.toDataURL(upiUri, { width: 240, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(""));
  }, [open, upiUri]);

  const refValid = !requireReference || paymentRef.trim().length >= 4;

  return (
    <BottomSheet open={open} onClose={onClose} title={`UPI QR · ${label}`}>
      <div className="space-y-4 text-center">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">{venueName || "Restaurant"}</p>
          <p className="text-3xl font-extrabold text-foreground tabular-nums mt-0.5">
            {formatRupees(amountPaise)}
          </p>
          <p className="text-[11px] font-semibold text-muted-foreground">
            DEMO RECEIPT - NOT A TAX INVOICE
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
            <div className="text-center space-y-2 px-2">
              <QrCode className="h-12 w-12 text-muted-foreground mx-auto" />
              <p className="text-xs text-muted-foreground">
                Branch UPI ID not configured. Ask the owner to set it in Branch Settings.
              </p>
            </div>
          )}
        </div>

        {onConfirmPaid ? (
          <div className="space-y-2.5 text-left">
            <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>Confirm only after you see the money in your bank app.</span>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold text-muted-foreground">
                Bank transaction reference {requireReference ? "(min 4 chars)" : "(optional)"}
              </label>
              <Input
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="Last 4+ digits of UTR / bank ref"
                maxLength={64}
                className="h-11 rounded-xl text-sm font-mono"
              />
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground leading-relaxed px-2">
            {readOnlyNotice ||
              "Confirm only after you see the money in your bank app. Cashier confirms Paid at counter."}
          </p>
        )}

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
              disabled={busy || !refValid}
              onClick={() => onConfirmPaid(paymentRef.trim())}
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
