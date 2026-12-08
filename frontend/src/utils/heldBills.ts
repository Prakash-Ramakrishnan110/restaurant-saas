export interface HeldPosCartItem {
  menu_item_id: string;
  name: string;
  unit_price_paise: number;
  quantity: number;
  course: "STARTER" | "MAIN" | "DESSERT" | "BEVERAGE";
  notes?: string;
  seat_number?: number | null;
}

export interface HeldPosCart {
  id: string;
  label: string;
  note: string;
  tableId: string | null;
  tableLabel: string | null;
  items: HeldPosCartItem[];
  totalPaise: number;
  heldAt: string;
}

export interface HeldBillingSession {
  sessionId: string;
  label: string;
  reason: string;
  totalPaise: number;
  heldAt: string;
}

export const HELD_BILLS_UPDATED_EVENT = "smf-held-bills-updated";

function posStorageKey(tenantId: string): string {
  return `smf:held-pos-carts:${tenantId}`;
}

function billingStorageKey(tenantId: string): string {
  return `smf:held-billing:${tenantId}`;
}

function readJsonArray<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonArray<T>(key: string, rows: T[]): void {
  if (typeof window === "undefined") return;
  try {
    if (rows.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(rows));
    }
    window.dispatchEvent(new Event(HELD_BILLS_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function listHeldPosCarts(tenantId: string | undefined | null): HeldPosCart[] {
  if (!tenantId) return [];
  return readJsonArray<HeldPosCart>(posStorageKey(tenantId));
}

export function saveHeldPosCart(
  tenantId: string | undefined | null,
  cart: HeldPosCart
): HeldPosCart[] {
  if (!tenantId) return [];
  const existing = listHeldPosCarts(tenantId).filter((c) => c.id !== cart.id);
  const next = [cart, ...existing];
  writeJsonArray(posStorageKey(tenantId), next);
  return next;
}

export function removeHeldPosCart(
  tenantId: string | undefined | null,
  cartId: string
): HeldPosCart[] {
  if (!tenantId) return [];
  const next = listHeldPosCarts(tenantId).filter((c) => c.id !== cartId);
  writeJsonArray(posStorageKey(tenantId), next);
  return next;
}

export function listHeldBillingSessions(tenantId: string | undefined | null): HeldBillingSession[] {
  if (!tenantId) return [];
  return readJsonArray<HeldBillingSession>(billingStorageKey(tenantId));
}

export function holdBillingSession(
  tenantId: string | undefined | null,
  entry: HeldBillingSession
): HeldBillingSession[] {
  if (!tenantId) return [];
  const existing = listHeldBillingSessions(tenantId).filter((s) => s.sessionId !== entry.sessionId);
  const next = [entry, ...existing];
  writeJsonArray(billingStorageKey(tenantId), next);
  return next;
}

export function resumeBillingSession(
  tenantId: string | undefined | null,
  sessionId: string
): HeldBillingSession[] {
  if (!tenantId) return [];
  const next = listHeldBillingSessions(tenantId).filter((s) => s.sessionId !== sessionId);
  writeJsonArray(billingStorageKey(tenantId), next);
  return next;
}
