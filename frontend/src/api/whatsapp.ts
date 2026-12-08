import { apiClient } from "./client";

export interface BranchWhatsAppConfig {
  id: string;
  branch_id: string;
  branch_name: string;
  code: string;
  is_enabled: boolean;
  wa_me_link: string;
  auto_accept: boolean;
  auto_accept_cap_paise: number;
  accept_reminder_minutes: number;
  min_order_paise: number;
  first_order_cash_cap_paise: number;
  max_open_orders_per_customer: number;
  max_orders_per_day: number;
  allow_cod: boolean;
  delivery_enabled: boolean;
  takeaway_enabled: boolean;
  delivery_fee_paise: number;
  delivery_radius_km: string;
  branch_lat: string | null;
  branch_lng: string | null;
  allowed_delivery_areas: string[];
  monthly_message_cap: number;
  monthly_messages_sent: number;
  send_confirmed_msg: boolean;
  send_out_for_delivery_msg: boolean;
  send_ready_for_pickup_msg: boolean;
  send_delivered_receipt_msg: boolean;
  send_rejected_msg: boolean;
  retention_days: number;
}

export interface WhatsAppCustomerSummary {
  id: string;
  display_name: string;
  phone_hash_short: string;
  is_blocked: boolean;
  blocked_reason: string;
  opted_out: boolean;
  is_anonymized: boolean;
  orders_count: number;
}

export interface WhatsAppMenuItemOption {
  id: string;
  name: string;
  name_ta: string;
  price_delta_paise: number;
  is_default: boolean;
}

export interface WhatsAppMenuOptionGroup {
  id: string;
  name: string;
  name_ta: string;
  min_select: number;
  max_select: number;
  options: WhatsAppMenuItemOption[];
}

export interface WhatsAppMenuVariant {
  id: string;
  name: string;
  name_ta: string;
  price_paise: number;
  is_default: boolean;
}

export interface WhatsAppMenuItem {
  id: string;
  name: string;
  name_ta: string;
  description: string;
  description_ta: string;
  food_type: "VEG" | "NON_VEG" | "EGG" | string;
  base_price_paise: number;
  effective_price_paise: number;
  image_card: string;
  image_thumb: string;
  variants: WhatsAppMenuVariant[];
  option_groups: WhatsAppMenuOptionGroup[];
}

export interface WhatsAppMenuCategory {
  id: string;
  name: string;
  name_ta: string;
  items: WhatsAppMenuItem[];
}

export interface PublicWhatsAppSessionMenu {
  display_name: string;
  logo_url: string;
  branch_id: string;
  branch_name: string;
  branch_code: string;
  expires_at: string;
  delivery_enabled: boolean;
  takeaway_enabled: boolean;
  allow_cod: boolean;
  delivery_fee_paise: number;
  min_order_paise: number;
  first_order_cash_cap_paise: number;
  delivery_radius_km: string;
  allowed_delivery_areas: string[];
  branch_upi_id: string;
  require_upi_reference: boolean;
  categories: WhatsAppMenuCategory[];
}

export interface PublicWhatsAppOrderCreatePayload {
  branch_id?: string;
  order_workflow: "DELIVERY" | "TAKEAWAY";
  payment_method: "CASH" | "UPI";
  guest_label?: string;
  notes?: string;
  delivery_address?: string;
  delivery_landmark?: string;
  delivery_area?: string;
  delivery_lat?: string | null;
  delivery_lng?: string | null;
  idempotency_key?: string;
  items: Array<{
    menu_item_id: string;
    variant_id?: string | null;
    option_ids?: string[];
    quantity: number;
    special_instructions?: string;
  }>;
}

export interface PublicWhatsAppOrderCreateResponse {
  order_id: string;
  order_number: string;
  tracking_token: string;
  tracking_url: string;
  status: string;
  order_workflow: "DELIVERY" | "TAKEAWAY";
  payment_status: "UNPAID" | "PAID";
  delivery_fee_paise: number;
  total_paise: number;
  upi_qr_uri: string;
}

export interface PublicWhatsAppTrackResponse {
  display_name: string;
  logo_url: string;
  branch_name: string;
  order_number: string;
  order_workflow: string;
  status: string;
  delivery_status: string;
  payment_status: "UNPAID" | "PAID";
  rejected_reason: string;
  rider_first_name: string;
  delivery_fee_paise: number;
  total_paise: number;
  show_bill: boolean;
  upi_qr_uri: string;
  placed_at: string | null;
  out_for_delivery_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  items: Array<{
    item_name: string;
    variant_name: string;
    options: Array<{ name: string; price_delta_paise: number }>;
    quantity: number;
    unit_price_paise: number;
    subtotal_paise: number;
  }>;
}

export interface PublicWhatsAppReceiptResponse {
  demo_notice: string;
  display_name: string;
  logo_url: string;
  branch_name: string;
  order_number: string;
  invoice_number: string;
  payment_status: string;
  payment_method: string;
  settled_at: string | null;
  subtotal_paise: number;
  delivery_fee_paise: number;
  discount_paise: number;
  total_paise: number;
  items: Array<{
    item_name: string;
    variant_name: string;
    quantity: number;
    unit_price_paise: number;
    subtotal_paise: number;
  }>;
}

export interface PlatformWhatsAppHealth {
  backend: string;
  env_checks: {
    wa_phone_number_id: boolean;
    wa_display_number: boolean;
    wa_access_token: boolean;
    wa_app_secret: boolean;
    wa_verify_token: boolean;
  };
  webhook_last_received_at: string | null;
  outbound_24h: {
    sent: number;
    delivered: number;
    failed: number;
    skipped_window: number;
    skipped_opt_out: number;
    skipped_cap: number;
  };
  active_branches_count: number;
}

export const whatsappApi = {
  getPublicSessionMenu: (token: string) =>
    apiClient.get<PublicWhatsAppSessionMenu>(`/whatsapp/sessions/${token}/`),

  submitPublicOrder: (token: string, payload: PublicWhatsAppOrderCreatePayload) =>
    apiClient.post<PublicWhatsAppOrderCreateResponse>(
      `/whatsapp/sessions/${token}/order/`,
      payload
    ),

  getPublicOrderTrack: (trackingToken: string) =>
    apiClient.get<PublicWhatsAppTrackResponse>(`/whatsapp/orders/${trackingToken}/`),

  getPublicOrderReceipt: (trackingToken: string) =>
    apiClient.get<PublicWhatsAppReceiptResponse>(`/whatsapp/orders/${trackingToken}/receipt/`),

  getBranchConfig: (branchId?: string) =>
    apiClient.get<BranchWhatsAppConfig>("/whatsapp/config/", {
      params: branchId ? { branch_id: branchId } : undefined,
    }),

  updateBranchConfig: (data: Partial<BranchWhatsAppConfig>, branchId?: string) =>
    apiClient.patch<BranchWhatsAppConfig>("/whatsapp/config/", data, {
      params: branchId ? { branch_id: branchId } : undefined,
    }),

  listCustomers: (branchId?: string) =>
    apiClient.get<WhatsAppCustomerSummary[]>("/whatsapp/customers/", {
      params: branchId ? { branch_id: branchId } : undefined,
    }),

  toggleCustomerBlock: (customerId: string, is_blocked: boolean, blocked_reason = "") =>
    apiClient.post<WhatsAppCustomerSummary>(`/whatsapp/customers/${customerId}/block/`, {
      is_blocked,
      blocked_reason,
    }),

  removeCustomerData: (customerId: string) =>
    apiClient.post<{ status: string; is_anonymized: boolean }>(
      `/whatsapp/customers/${customerId}/remove-data/`
    ),

  getPlatformHealth: () => apiClient.get<PlatformWhatsAppHealth>("/whatsapp/admin/health/"),
};
