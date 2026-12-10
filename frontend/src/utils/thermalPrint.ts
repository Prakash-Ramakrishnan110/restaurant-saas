import { formatRupees } from "./currency";

export type ThermalPaperWidth = "80" | "58";
export type ThermalPrintMode = "BROWSER" | "LOCAL_BRIDGE";
export type ThermalSlipType = "BILL" | "KOT" | "TOKEN" | "Z_REPORT" | "REFUND";

export interface ThermalPrinterConfig {
  printerName: string;
  ipAddress: string;
  port: string;
  paperWidth: ThermalPaperWidth;
  printMode: ThermalPrintMode;
  autoPrintKOT: boolean;
  autoPrintBill: boolean;
  kickDrawer: boolean;
}

export function getThermalPrinterConfig(): ThermalPrinterConfig {
  return {
    printerName: localStorage.getItem("smf_printer_name") || "Counter Thermal 80mm",
    ipAddress: localStorage.getItem("smf_printer_ip") || "127.0.0.1",
    port: localStorage.getItem("smf_printer_port") || "9100",
    paperWidth: (localStorage.getItem("smf_printer_width") as ThermalPaperWidth) || "80",
    printMode: (localStorage.getItem("smf_printer_mode") as ThermalPrintMode) || "BROWSER",
    autoPrintKOT: localStorage.getItem("smf_autoprint_kot") === "true",
    autoPrintBill: localStorage.getItem("smf_autoprint_bill") !== "false",
    kickDrawer: localStorage.getItem("smf_kick_drawer") === "true",
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function printThermalPopup(
  payload: {
    slipType: ThermalSlipType;
    title: string;
    lines: Array<{ left: string; right?: string; bold?: boolean }>;
    footer?: string[];
  },
  paperWidthMm: string
): boolean {
  if (typeof window === "undefined" || typeof window.open !== "function") return false;
  const win = window.open("", "_blank", "width=400,height=640");
  if (!win) return false;

  const widthCss = paperWidthMm === "58" ? "58mm" : "80mm";
  const rowsHtml = payload.lines
    .map((line) => {
      if (line.left === "---") {
        return `<div class="divider"></div>`;
      }
      const cls = line.bold ? "row bold" : "row";
      const right = line.right !== undefined ? `<span>${escapeHtml(line.right)}</span>` : "";
      return `<div class="${cls}"><span>${escapeHtml(line.left)}</span>${right}</div>`;
    })
    .join("");
  const footerHtml = (payload.footer || [])
    .map((f) => `<div class="footer-line">${escapeHtml(f)}</div>`)
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(payload.title)}</title>
  <style>
    @page { size: ${widthCss} auto; margin: 3mm; }
    * { box-sizing: border-box; }
    body {
      width: ${widthCss};
      margin: 0 auto;
      padding: 4mm 3mm;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      line-height: 1.4;
      color: #000;
      background: #fff;
    }
    .title {
      text-align: center;
      font-size: 13px;
      font-weight: 800;
      margin-bottom: 6px;
      text-transform: uppercase;
    }
    .divider {
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin: 2px 0;
    }
    .row.bold {
      font-weight: 800;
      font-size: 12px;
    }
    .footer {
      margin-top: 8px;
      text-align: center;
      font-size: 10px;
    }
    .footer-line { margin: 2px 0; }
  </style>
</head>
<body>
  <div class="title">${escapeHtml(payload.title)}</div>
  <div class="divider"></div>
  ${rowsHtml}
  ${footerHtml ? `<div class="divider"></div><div class="footer">${footerHtml}</div>` : ""}
  <script>
    window.onload = function() {
      window.focus();
      window.print();
      setTimeout(function() { window.close(); }, 300);
    };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
}

export async function dispatchThermalPrint(payload: {
  slipType: ThermalSlipType;
  title: string;
  lines: Array<{ left: string; right?: string; bold?: boolean }>;
  footer?: string[];
  qrUrl?: string;
  qrLabel?: string;
}): Promise<{ method: "LOCAL_BRIDGE" | "BROWSER"; fallbackUsed: boolean }> {
  const cfg = getThermalPrinterConfig();

  if (cfg.printMode === "LOCAL_BRIDGE") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`http://${cfg.ipAddress}:${cfg.port}/print`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          printer: cfg.printerName,
          paper_width_mm: Number(cfg.paperWidth),
          kick_drawer: cfg.kickDrawer && payload.slipType === "BILL",
          ...payload,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return { method: "LOCAL_BRIDGE", fallbackUsed: false };
      }
    } catch {
      clearTimeout(timer);
    }
    if (!printThermalPopup(payload, cfg.paperWidth)) {
      if (typeof window !== "undefined" && typeof window.print === "function") {
        window.print();
      }
    }
    return { method: "BROWSER", fallbackUsed: true };
  }

  if (!printThermalPopup(payload, cfg.paperWidth)) {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
  }
  return { method: "BROWSER", fallbackUsed: false };
}

export function computeEqualSplitShares(
  totalPaise: number,
  shares: number
): Array<{ share_index: number; label: string; amount_paise: number; formatted: string }> {
  const count = Math.max(2, Math.min(20, Math.trunc(shares)));
  const base = Math.floor(totalPaise / count);
  const rem = totalPaise - base * count;
  return Array.from({ length: count }, (_, idx) => {
    const amt = base + (idx === 0 ? rem : 0);
    return {
      share_index: idx + 1,
      label: `Share ${idx + 1} of ${count}`,
      amount_paise: amt,
      formatted: formatRupees(amt),
    };
  });
}
