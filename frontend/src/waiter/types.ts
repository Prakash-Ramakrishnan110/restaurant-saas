import type { Order, OrderItemPayload, ServiceRequest } from "../api/orders";

export interface WaiterTable {
  id: string;
  label: string;
  area_name?: string;
  section_name?: string;
  capacity?: number;
  status: string;
  shape?: string;
  guest_count?: number | null;
  occupied_since?: string | null;
  ready_orders_count?: number;
  active_session_code?: string | null;
}

export interface WaiterVariant {
  id: string;
  name: string;
  name_ta?: string;
  price_paise: number;
  is_default?: boolean;
  sort_order?: number;
}

export interface WaiterOption {
  id: string;
  name: string;
  name_ta?: string;
  price_delta_paise: number;
  is_default?: boolean;
  is_active?: boolean;
  sort_order?: number;
}

export interface WaiterOptionGroup {
  id: string;
  name: string;
  name_ta?: string;
  min_select: number;
  max_select: number;
  is_active?: boolean;
  options: WaiterOption[];
}

export interface WaiterMenuItem {
  id: string;
  name: string;
  name_ta?: string;
  description?: string;
  description_ta?: string;
  category_name?: string;
  base_price_paise: number;
  food_type?: string;
  is_active: boolean;
  is_available?: boolean;
  is_combo?: boolean;
  is_bestseller?: boolean;
  prep_time_minutes?: number;
  prep_minutes?: number;
  image_thumb?: string;
  image_card?: string;
  variants?: WaiterVariant[];
  option_groups?: WaiterOptionGroup[];
  combo_items?: Array<{
    id: string;
    item_id: string;
    item_name: string;
    quantity: number;
    price_paise: number;
    food_type?: string;
    image_card?: string;
    image_thumb?: string;
  }>;
}

export interface WaiterSession {
  id: string;
  table?: string | { id: string } | null;
  guest_count?: number;
  session_code?: string;
  opened_at?: string;
  status: string;
}

export interface CartSelection {
  variant?: WaiterVariant | null;
  options: WaiterOption[];
  note: string;
  spice: string;
}

export interface CartEntry {
  key: string;
  item: WaiterMenuItem;
  seat: number;
  qty: number;
  variant: WaiterVariant | null;
  options: WaiterOption[];
  note: string;
  spice: string;
  unitPricePaise: number;
}

export type WaiterTab = "home" | "tables" | "orders" | "requests" | "more";
export type OrdersSubTab = "new" | "live" | "ready";
export type RequestSubTab = "PENDING" | "ACKNOWLEDGED" | "RESOLVED";

export interface Screen {
  id: string;
  type: "main" | "secondary";
  tab?: WaiterTab;
  title: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
  onBack?: () => void;
}

export type { Order, OrderItemPayload, ServiceRequest };
