export interface KotPrintableTicket {
  order_number?: string;
  table_label?: string | null;
  token_number?: number | null;
  guest_count?: number;
  notes?: string;
  created_at?: string;
  items?: Array<{
    item_name: string;
    quantity: number;
    variant_name?: string;
    combo_components?: string[];
    notes?: string;
  }>;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function printKotTicket(ticket: KotPrintableTicket): void {
  const win = window.open("", "_blank", "width=360,height=560");
  if (!win) return;

  const target = ticket.table_label
    ? `TABLE: ${escapeHtml(ticket.table_label)}`
    : ticket.token_number != null
      ? `TOKEN #${ticket.token_number}`
      : "TAKEAWAY / COUNTER";

  const timeStr = ticket.created_at
    ? new Date(ticket.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const itemsHtml = (ticket.items || [])
    .map(
      (it) => `
      <div class="row">
        <span class="qty">${it.quantity}x</span>
        <div class="name">
          <div>${escapeHtml(it.item_name)}${it.variant_name ? ` (${escapeHtml(it.variant_name)})` : ""}</div>
          ${
            it.combo_components && it.combo_components.length > 0
              ? `<div class="note">Includes: ${escapeHtml(it.combo_components.join(" + "))}</div>`
              : ""
          }
          ${it.notes ? `<div class="note">* ${escapeHtml(it.notes)}</div>` : ""}
        </div>
      </div>`
    )
    .join("");

  win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>KOT ${escapeHtml(ticket.order_number || "")}</title>
  <style>
    @page { margin: 4mm; }
    body { font-family: monospace; width: 72mm; margin: 0 auto; color: #000; font-size: 13px; }
    .center { text-align: center; }
    .title { font-size: 16px; font-weight: 900; letter-spacing: 0.5px; }
    .target { font-size: 18px; font-weight: 900; margin: 4px 0; border: 2px solid #000; padding: 4px; }
    .meta { font-size: 11px; margin-bottom: 6px; border-bottom: 1px dashed #000; padding-bottom: 6px; }
    .row { display: flex; gap: 8px; padding: 5px 0; border-bottom: 1px dotted #999; font-size: 15px; font-weight: 700; }
    .qty { min-width: 28px; font-weight: 900; }
    .note { font-size: 12px; font-weight: 600; margin-top: 2px; }
    .order-note { margin-top: 8px; padding: 6px; border: 1px dashed #000; font-weight: 700; font-size: 12px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="title">KITCHEN ORDER TICKET</div>
    <div class="target">${target}</div>
    <div class="meta">Order: ${escapeHtml(ticket.order_number || "-")} &bull; ${timeStr}</div>
  </div>
  ${itemsHtml}
  ${ticket.notes ? `<div class="order-note">NOTE: ${escapeHtml(ticket.notes)}</div>` : ""}
  <script>
    window.onload = function() { window.print(); setTimeout(function() { window.close(); }, 300); };
  </script>
</body>
</html>`);
  win.document.close();
}
