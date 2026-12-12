export function timeAgo(iso?: string | null): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

export function clockTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function orderAgeMinutes(order: { placed_at?: string; created_at?: string }): number {
  const iso = order.placed_at || order.created_at;
  if (!iso) return 0;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 60000));
}

export function isToday(iso?: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "New", cls: "bg-sky-100 text-sky-700" },
  PLACED: { label: "New", cls: "bg-sky-100 text-sky-700" },
  NEW: { label: "New", cls: "bg-sky-100 text-sky-700" },
  PREPARING: { label: "Preparing", cls: "bg-amber-100 text-amber-700" },
  READY: { label: "Ready", cls: "bg-emerald-100 text-emerald-700" },
  SERVED: { label: "Served", cls: "bg-slate-200 text-slate-600" },
  COMPLETED: { label: "Done", cls: "bg-slate-200 text-slate-600" },
  BILLED: { label: "Billed", cls: "bg-slate-200 text-slate-600" },
  CANCELLED: { label: "Cancelled", cls: "bg-rose-100 text-rose-700" },
  PENDING_APPROVAL: { label: "Approval", cls: "bg-violet-100 text-violet-700" },
  AWAITING_PAYMENT: { label: "Payment", cls: "bg-violet-100 text-violet-700" },
};

export function orderStatusMeta(status?: string): { label: string; cls: string } {
  return STATUS_META[String(status || "").toUpperCase()] || {
    label: status || "—",
    cls: "bg-slate-200 text-slate-600",
  };
}

export function tableStatusMeta(status?: string): {
  label: string;
  dot: string;
  chip: string;
} {
  switch (String(status || "").toUpperCase()) {
    case "AVAILABLE":
    case "FREE":
      return { label: "Available", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "OCCUPIED":
    case "BUSY":
      return { label: "Occupied", dot: "bg-orange-500", chip: "bg-orange-50 text-orange-700 border-orange-200" };
    case "RESERVED":
      return { label: "Reserved", dot: "bg-blue-500", chip: "bg-blue-50 text-blue-700 border-blue-200" };
    case "CLEANING":
    case "DIRTY":
      return { label: "Cleaning", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-700 border-amber-200" };
    case "BLOCKED":
      return { label: "Blocked", dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700 border-rose-200" };
    default:
      return { label: status || "Unknown", dot: "bg-slate-400", chip: "bg-slate-100 text-slate-600 border-slate-200" };
  }
}
