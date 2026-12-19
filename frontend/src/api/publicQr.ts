import axios from "axios";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || "/api/v1";

// Dedicated public client that never reads or writes auth tokens from storage
const publicHttp = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

export type FoodType = "VEG" | "NON_VEG" | "EGG" | string;
export type QROrderingMode = "DISABLED" | "BROWSE_ONLY" | "ORDER_WITH_APPROVAL" | "ORDER_DIRECT";
export type PaymentTiming = "PAY_FIRST" | "PAY_LATER";

export interface PublicMenuVariant {
  id: string;
  name: string;
  name_ta: string;
  price_paise: number;
  is_default: boolean;
}

export interface PublicMenuOption {
  id: string;
  name: string;
  name_ta: string;
  price_delta_paise: number;
  is_default: boolean;
}

export interface PublicMenuOptionGroup {
  id: string;
  name: string;
  name_ta: string;
  min_select: number;
  max_select: number;
  options: PublicMenuOption[];
}

export interface PublicComboItem {
  id: string;
  item_id: string;
  item_name: string;
  quantity: number;
  price_paise: number;
  food_type: FoodType;
  image_card: string;
  image_thumb: string;
}

export interface PublicMenuItem {
  id: string;
  name: string;
  name_ta: string;
  description: string;
  description_ta: string;
  price_paise: number;
  food_type: FoodType;
  is_bestseller: boolean;
  is_festival_offer?: boolean;
  festival_offer_label?: string;
  festival_offer_discount_percent?: number;
  festival_offer_valid_from?: string | null;
  festival_offer_valid_until?: string | null;
  festival_original_price_paise?: number;
  is_combo?: boolean;
  combo_compare_price_paise?: number;
  combo_valid_days?: string[];
  combo_valid_until?: string | null;
  combo_items?: PublicComboItem[];
  ingredients_note?: string;
  allergen_note?: string;
  image_card: string;
  image_thumb: string;
  is_available: boolean;
  variants: PublicMenuVariant[];
  option_groups: PublicMenuOptionGroup[];
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  name_ta: string;
  meal_time?: string;
  is_featured_meal_time?: boolean;
  offer_active?: boolean;
  offer_label?: string;
  offer_discount_percent?: number;
  offer_valid_from?: string | null;
  offer_valid_until?: string | null;
  items: PublicMenuItem[];
}

export interface PublicQRMenuResponse {
  display_name: string;
  logo_url: string;
  brand_primary_color: string;
  business_type?: string;
  current_meal_time?: string;
  happy_hour?: {
    active: boolean;
    label: string;
    discount_percent: number;
  };
  branch_name: string;
  area_name: string;
  target_type: "TABLE" | "COUNTER" | "ROOM" | string;
  target_label: string;
  ordering_mode: QROrderingMode;
  qr_ordering_paused?: boolean;
  payment_timing: PaymentTiming;
  session_policy: "CUSTOMER_CAN_OPEN" | "STAFF_ONLY" | string;
  active_session_open: boolean;
  allows_service_requests?: boolean;
  allows_takeaway?: boolean;
  categories: PublicMenuCategory[];
}

export interface PublicOrderCreateItem {
  menu_item_id: string;
  variant_id?: string | null;
  option_ids?: string[];
  quantity: number;
  notes?: string;
}

export interface PublicOrderCreatePayload {
  items: PublicOrderCreateItem[];
  notes?: string;
  guest_label?: string;
  guest_phone?: string;
  session_token?: string;
  dining_preference?: "DINE_IN" | "TAKEAWAY";
}

export interface PublicOrderCreateResponse {
  order_number: string;
  token_number: number | null;
  status: string;
  payment_status: string;
  customer_message_key: string;
  tracking_token: string;
  tracking_url: string;
}

export interface PublicOrderTrackerItem {
  item_name: string;
  variant_name: string;
  options: Array<{ name: string; price_delta_paise: number }>;
  quantity: number;
  notes: string;
  unit_price_paise: number;
  subtotal_paise: number;
}

export interface OrderStampProgram {
  tenant_name: string;
  tenant_slug: string;
  logo_url: string;
  entitled: boolean;
  is_enabled: boolean;
  title: string;
  total_stamps: number;
  reward_1_at: number;
  reward_1_title: string;
  reward_2_at: number;
  reward_2_title: string;
  google_review_url: string;
  instagram_url: string;
  pass_tagline: string;
}

export interface OrderStampCard {
  id: string;
  card_code: string;
  customer_name: string;
  customer_phone: string;
  stamps_count: number;
  total_stamps: number;
  total_visits: number;
  reward_1_at: number;
  reward_1_title: string;
  reward_1_claimed: boolean;
  reward_2_at: number;
  reward_2_title: string;
  reward_2_claimed: boolean;
}

export interface NextVisitCouponData {
  code: string;
  offer_text: string;
  status: "ACTIVE" | "REDEEMED" | "EXPIRED";
  expires_at: string;
}

export interface PublicOrderTrackerResponse {
  display_name?: string;
  logo_url?: string;
  branch_name?: string;
  google_review_url?: string;
  instagram_url?: string;
  youtube_url?: string;
  facebook_url?: string;
  order_number: string;
  order_workflow?: string;
  status: string;
  status_key: string;
  payment_status: string;
  payment_timing: PaymentTiming;
  target_label: string;
  token_number: number | null;
  pickup_code?: string | null;
  rejected_reason: string;
  show_bill?: boolean;
  total_paise: number;
  estimated_wait_minutes?: number;
  next_visit_offer_enabled?: boolean;
  next_visit_offer_text?: string;
  next_visit_coupon?: NextVisitCouponData | null;
  loyalty_stamp_program?: OrderStampProgram | null;
  loyalty_stamp_card?: OrderStampCard | null;
  placed_at: string | null;
  ready_at: string | null;
  served_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  items: PublicOrderTrackerItem[];
}

export interface PublicOrderReceiptItem {
  item_name: string;
  variant_name: string;
  options: Array<{ name: string; price_delta_paise: number }>;
  quantity: number;
  unit_price_paise: number;
  subtotal_paise: number;
}

export interface PublicOrderReceiptResponse {
  is_tax_invoice?: boolean;
  demo_notice: string;
  display_name?: string;
  legal_name?: string;
  gstin?: string;
  registered_address?: string;
  logo_url?: string;
  branch_name?: string;
  order_number: string;
  invoice_number?: string;
  target_label: string;
  token_number: number | null;
  payment_status: string;
  payment_method?: string;
  settled_at: string | null;
  subtotal_paise: number;
  discount_paise: number;
  tax_mode?: "INCLUSIVE" | "EXCLUSIVE" | string;
  tax_rate_percent?: string | number;
  taxable_paise?: number;
  cgst_paise?: number;
  sgst_paise?: number;
  tax_paise?: number;
  total_paise: number;
  estimated_wait_minutes?: number;
  items: PublicOrderReceiptItem[];
}

export interface PublicTokenTVTokenItem {
  token_number: number;
  order_number: string;
  status: string;
  call_count: number;
  last_called_at: string | null;
  ready_at: string | null;
}

export interface PublicTokenTVMenuItem {
  id: string;
  name: string;
  name_ta?: string;
  category_name?: string;
  price_paise: number;
  image_url?: string;
  food_type?: string;
  is_popular?: boolean;
}

export interface PublicTokenTVResponse {
  display_name: string;
  branch_name: string;
  logo_url: string;
  brand_primary_color: string;
  qr_token: string;
  server_time: string;
  now_calling: PublicTokenTVTokenItem | null;
  ready_tokens: PublicTokenTVTokenItem[];
  preparing_tokens: PublicTokenTVTokenItem[];
  estimated_wait_minutes?: number;
  menu_showcase?: PublicTokenTVMenuItem[];
}

export const publicQrApi = {
  getMenu: (token: string, lang?: string) =>
    publicHttp.get<PublicQRMenuResponse>(`/public/qr/${encodeURIComponent(token)}/menu/`, {
      params: lang ? { lang } : undefined,
    }),

  openSession: (token: string, guestCount = 1) =>
    publicHttp.post<{ session_token: string; session_code: string }>(
      `/public/qr/${encodeURIComponent(token)}/session/`,
      { guest_count: guestCount }
    ),

  createOrder: (token: string, payload: PublicOrderCreatePayload, idempotencyKey: string) =>
    publicHttp.post<PublicOrderCreateResponse>(
      `/public/qr/${encodeURIComponent(token)}/orders/`,
      payload,
      {
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
      }
    ),

  trackOrder: (trackingToken: string) =>
    publicHttp.get<PublicOrderTrackerResponse>(
      `/public/orders/${encodeURIComponent(trackingToken)}/`
    ),

  getReceipt: (trackingToken: string) =>
    publicHttp.get<PublicOrderReceiptResponse>(
      `/public/orders/${encodeURIComponent(trackingToken)}/receipt/`
    ),

  claimCoupon: (
    trackingToken: string,
    payload: { phone: string; name?: string; birthday?: string; consent: boolean }
  ) =>
    publicHttp.post<NextVisitCouponData>(
      `/public/orders/${encodeURIComponent(trackingToken)}/claim-coupon/`,
      payload
    ),

  claimOrderStamp: (trackingToken: string, payload: { phone: string; name?: string }) =>
    publicHttp.post<{
      program: OrderStampProgram;
      card: OrderStampCard;
      already_claimed: boolean;
    }>(`/orders/public/loyalty/order/${encodeURIComponent(trackingToken)}/claim/`, payload),

  reorderPreview: (
    token: string,
    items: Array<{
      menu_item_id: string;
      variant_id?: string | null;
      option_ids?: string[];
      quantity: number;
    }>
  ) =>
    publicHttp.post<{
      has_changes: boolean;
      items: Array<{
        menu_item_id: string;
        item_name: string;
        variant_id?: string | null;
        option_ids?: string[];
        quantity: number;
        is_available: boolean;
        price_changed?: boolean;
        reason?: string;
        current_unit_price_paise: number;
      }>;
    }>(`/public/qr/${encodeURIComponent(token)}/reorder-preview/`, { items }),

  submitServiceRequest: (
    token: string,
    requestType: "CALL_WAITER" | "WATER" | "BILL" | "CUTLERY"
  ) =>
    publicHttp.post<{ id: string; request_type: string; status: string }>(
      `/public/qr/${encodeURIComponent(token)}/service-requests/`,
      { request_type: requestType }
    ),

  submitFeedback: (
    trackingToken: string,
    payload: {
      food_rating: number;
      service_rating: number;
      suggestion_type?: "FOOD" | "SERVICE" | "CLEANLINESS" | "PRICE" | "OTHER" | "";
      comment?: string;
    }
  ) =>
    publicHttp.post<{ id: string; food_rating: number; service_rating: number }>(
      `/public/orders/${encodeURIComponent(trackingToken)}/feedback/`,
      payload
    ),

  getTokenTV: (token: string) =>
    publicHttp.get<PublicTokenTVResponse>(`/public/tv/${encodeURIComponent(token)}/`),

  getNews: (lang: "en" | "ta", category: "top" | "sports" | "tech" | "food" = "top") =>
    publicHttp.get<PublicNewsResponse>(
      `/public/news/?lang=${encodeURIComponent(lang)}&category=${encodeURIComponent(category)}`
    ),
};

export interface PublicNewsItem {
  title: string;
  source: string;
  published_at: string;
  url: string;
}

export interface PublicNewsResponse {
  lang: "en" | "ta";
  category: string;
  is_fallback: boolean;
  items: PublicNewsItem[];
}
