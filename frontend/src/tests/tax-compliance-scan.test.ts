import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const RECEIPT_FILES = [
  "pages/public/PublicOrderTrackerPage.tsx",
  "components/billing/ReceiptTaxAndQrBlock.tsx",
  "pages/billing/BillingPage.tsx",
  "pages/billing/InvoicesHistoryPage.tsx",
];

describe("GST Billing Compliance Guardrails", () => {
  it("never hardcodes a static 5% tax rate in receipt components (must come from server)", () => {
    const srcRoot = path.resolve(__dirname, "..");
    const hits: string[] = [];
    for (const rel of RECEIPT_FILES) {
      const full = path.join(srcRoot, rel);
      if (!fs.existsSync(full)) continue;
      const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;
        if (/(?<!\d)(5%|2\.5%)/i.test(line)) {
          hits.push(`${rel}:${idx + 1} ${line.trim()}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });

  it("gates TAX INVOICE & GST lines behind valid gstin + positive tax_paise on all receipt views", () => {
    const srcRoot = path.resolve(__dirname, "..");
    const customerTracker = fs.readFileSync(
      path.join(srcRoot, "pages/public/PublicOrderTrackerPage.tsx"),
      "utf8"
    );
    expect(customerTracker).toContain("receipt.is_tax_invoice && receipt.gstin");
    expect(customerTracker).toContain("DEMO RECEIPT - NOT A TAX INVOICE");
    expect(customerTracker).toContain("TAX INVOICE");
    expect(customerTracker).toContain("GSTIN:");
    expect(customerTracker).toContain("CGST");
    expect(customerTracker).toContain("SGST");

    const taxBlock = fs.readFileSync(
      path.join(srcRoot, "components/billing/ReceiptTaxAndQrBlock.tsx"),
      "utf8"
    );
    expect(taxBlock).toContain("taxPaise > 0");
    expect(taxBlock).toContain("CGST");
    expect(taxBlock).toContain("SGST");
  });
});
