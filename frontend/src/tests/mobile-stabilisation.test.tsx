import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { getOrderTableLabel } from "../api/orders";
import { UpiQrSheet } from "../components/mobile/UpiQrSheet";
import { isLiveSyncConnected, triggerLiveSync, useLiveSync } from "../realtime/liveSync";
import React from "react";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("S7 Mobile Stabilisation Unit & Compliance Tests", () => {
  it("normalizes table_label and table_number across OrderSerializer formats", () => {
    expect(getOrderTableLabel({ table_label: "ff" })).toBe("ff");
    expect(getOrderTableLabel({ table_label: "Table ff" })).toBe("ff");
    expect(getOrderTableLabel({ table_number: "T4", table_label: "Table T4" })).toBe("T4");
    expect(getOrderTableLabel({ table_label: null, table_number: undefined })).toBeUndefined();
    expect(getOrderTableLabel(null)).toBeUndefined();
  });

  it("enforces UPI manual confirmation warning and 4-char bank reference for Cashier", () => {
    const onConfirm = vi.fn();
    render(
      <UpiQrSheet
        open={true}
        onClose={() => undefined}
        venueName="Spice House"
        label="Table T4"
        amountPaise={12500}
        upiUri="upi://pay?pa=spice@okicici&pn=Spice&am=125.00&cu=INR&tn=T4"
        requireReference={true}
        onConfirmPaid={onConfirm}
      />
    );

    expect(
      screen.getByText(/Confirm only after you see the money in your bank app\./i)
    ).toBeInTheDocument();
    expect(screen.getByText(/DEMO RECEIPT - NOT A TAX INVOICE/i)).toBeInTheDocument();

    const payBtn = screen.getByRole("button", { name: /Mark UPI Paid/i });
    expect(payBtn).toBeDisabled();

    const input = screen.getByPlaceholderText(/Last 4\+ digits/i);
    fireEvent.change(input, { target: { value: "123" } });
    expect(payBtn).toBeDisabled();

    fireEvent.change(input, { target: { value: "9876" } });
    expect(payBtn).not.toBeDisabled();
    fireEvent.click(payBtn);
    expect(onConfirm).toHaveBeenCalledWith("9876");
  });

  it("renders UpiQrSheet read-only for Waiter without Mark UPI Paid button", () => {
    render(
      <UpiQrSheet
        open={true}
        onClose={() => undefined}
        venueName="Spice House"
        label="Table T4"
        amountPaise={12500}
        upiUri="upi://pay?pa=spice@okicici&pn=Spice&am=125.00&cu=INR&tn=T4"
      />
    );
    expect(screen.queryByRole("button", { name: /Mark UPI Paid/i })).not.toBeInTheDocument();
  });

  it("offline fallback: triggers live sync callback on visibility/online when socket is blocked", () => {
    const cb = vi.fn();
    const Probe: React.FC = () => {
      useLiveSync(cb);
      return null;
    };
    render(<Probe />);
    expect(isLiveSyncConnected()).toBe(false);
    window.dispatchEvent(new Event("online"));
    triggerLiveSync({ type: "table.updated" });
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("contains zero one-click demo logins in LoginPage and zero committed Android keystores", () => {
    const loginSrc = fs.readFileSync(
      path.resolve(__dirname, "../pages/auth/LoginPage.tsx"),
      "utf8"
    );
    expect(loginSrc).not.toMatch(/One-Click Demo|demo123|owner@.*demo/i);

    const mobileAndroidDir = path.resolve(__dirname, "../../../mobile/android");
    if (fs.existsSync(mobileAndroidDir)) {
      const entries = fs.readdirSync(mobileAndroidDir);
      const keystores = entries.filter((f) => f.endsWith(".jks") || f.endsWith(".keystore"));
      expect(keystores).toEqual([]);
    }
  });
});
