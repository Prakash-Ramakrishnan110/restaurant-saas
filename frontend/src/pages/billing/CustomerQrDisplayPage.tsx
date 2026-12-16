import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { CheckCircle2, QrCode } from "lucide-react";

interface CustomerQrPayload {
  status: "idle" | "pending" | "paid";
  venueName?: string;
  label?: string;
  amountPaise?: number;
  upiUri?: string;
  upiId?: string;
}

export const CustomerQrDisplayPage: React.FC = () => {
  const [payload, setPayload] = useState<CustomerQrPayload>({ status: "idle" });
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("smf_customer_qr_last");
      if (saved) {
        const parsed = JSON.parse(saved) as CustomerQrPayload;
        if (parsed && typeof parsed === "object" && parsed.status) {
          setPayload(parsed);
        }
      }
    } catch {
      // ignore storage read error
    }
    const channel = new BroadcastChannel("smf_customer_qr");
    channel.onmessage = (ev) => {
      if (ev.data && typeof ev.data === "object") {
        setPayload(ev.data as CustomerQrPayload);
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "smf_customer_qr_last" && ev.newValue) {
        try {
          setPayload(JSON.parse(ev.newValue) as CustomerQrPayload);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      channel.close();
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    if (payload.status === "pending" && payload.upiUri) {
      QRCode.toDataURL(payload.upiUri, { width: 320, margin: 2 })
        .then(setQrDataUrl)
        .catch(() => setQrDataUrl(""));
    } else {
      setQrDataUrl("");
    }
  }, [payload.status, payload.upiUri]);

  if (payload.status === "paid") {
    return (
      <div className="min-h-screen bg-[#0F9D58] text-white flex flex-col items-center justify-center p-6 text-center">
        <CheckCircle2 className="w-20 h-20 mb-4" />
        <h1 className="text-3xl font-extrabold">Payment Received</h1>
        <p className="text-lg mt-2 opacity-90">
          ₹{(((payload.amountPaise || 0) / 100)).toFixed(2)} • Thank you for dining with us!
        </p>
      </div>
    );
  }

  if (payload.status === "pending" && qrDataUrl) {
    return (
      <div className="min-h-screen bg-[#0B1F3A] text-white flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-3xl bg-white text-[#0B1F3A] shadow-2xl overflow-hidden text-center">
          <div className="bg-[#FF6A00] text-[#0B1F3A] py-3 px-4 font-extrabold text-lg">
            {payload.venueName || "ServeMyFood"} • BharatUPI
          </div>
          <div className="p-6 space-y-4">
            <div className="text-sm font-semibold text-slate-500">{payload.label}</div>
            <div className="text-4xl font-black tabular-nums">
              ₹{(((payload.amountPaise || 0) / 100)).toFixed(2)}
            </div>
            <div className="inline-block p-3 rounded-2xl border-2 border-slate-200 bg-white">
              <img src={qrDataUrl} alt="UPI QR Code" className="w-60 h-60 mx-auto" />
            </div>
            <div className="text-xs font-semibold text-slate-600">
              Scan using GPay, PhonePe, Paytm, or BHIM
            </div>
            {payload.upiId && (
              <div className="text-xs font-mono text-slate-500">{payload.upiId}</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B1F3A] text-white flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-[#FF6A00] text-[#0B1F3A] flex items-center justify-center mb-4">
        <QrCode className="w-9 h-9" />
      </div>
      <h1 className="text-2xl font-extrabold">ServeMyFood Pay Display</h1>
      <p className="text-sm text-slate-300 mt-2 max-w-xs">
        Ready for next customer. Select UPI QR on the cashier screen to display payment QR here.
      </p>
    </div>
  );
};

export default CustomerQrDisplayPage;
