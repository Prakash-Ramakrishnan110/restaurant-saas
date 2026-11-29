export type NotificationEventKey =
  | "order_ready"
  | "token_ready"
  | "new_order"
  | "order_needs_approval"
  | "need_water"
  | "need_bill"
  | "late_ticket"
  | "multi_new_orders";

export interface NotificationCopyEntry {
  en: { title: string; body: string };
  ta: { title: string; body: string };
}

/**
 * Privacy-safe bilingual alert copy catalog.
 * Rules:
 * - Only fixed phrases + safe target label (e.g. "T4", "Table 4", "Token 12") or count.
 * - NEVER include guest names, kitchen notes, prices, or dish names.
 * - Counter venues must use token_ready (never the word "table").
 */
export function buildNotificationCopy(
  key: NotificationEventKey,
  params: { label?: string; count?: number; isCounter?: boolean } = {}
): NotificationCopyEntry {
  const rawLabel = (params.label || (params.isCounter ? "Token" : "T1")).trim();
  const safeLabel = params.isCounter ? rawLabel.replace(/table/gi, "Token") : rawLabel;
  const count = Math.max(1, Math.trunc(params.count || 1));

  switch (key) {
    case "order_ready":
      return {
        en: { title: `${safeLabel} ready`, body: "Tap to open Ready to serve" },
        ta: { title: `${safeLabel} தயார்`, body: "தயார் திரையைத் திறக்க தட்டவும்" },
      };
    case "token_ready":
      return {
        en: { title: `${safeLabel} ready`, body: "Tap to open Ready for pickup" },
        ta: { title: `${safeLabel} தயார்`, body: "பெறுதல் திரையைத் திறக்க தட்டவும்" },
      };
    case "new_order":
      return {
        en: { title: `New order ${safeLabel}`, body: "Tap to open Orders" },
        ta: { title: `புதிய ஆர்டர் ${safeLabel}`, body: "ஆர்டர் திரையைத் திறக்க தட்டவும்" },
      };
    case "order_needs_approval":
      return {
        en: { title: `Order needs approval ${safeLabel}`, body: "Tap to open Requests" },
        ta: { title: `அனுமதி தேவை ${safeLabel}`, body: "அழைப்பு திரையைத் திறக்க தட்டவும்" },
      };
    case "need_water":
      return {
        en: { title: `${safeLabel} needs water`, body: "Tap to open Requests" },
        ta: { title: `${safeLabel} தண்ணீர் தேவை`, body: "அழைப்பு திரையைத் திறக்க தட்டவும்" },
      };
    case "need_bill":
      return {
        en: { title: `${safeLabel} wants the bill`, body: "Tap to open Requests" },
        ta: { title: `${safeLabel} பில் கேட்கிறார்`, body: "அழைப்பு திரையைத் திறக்க தட்டவும்" },
      };
    case "late_ticket":
      return {
        en: { title: `Late ticket ${safeLabel}`, body: "Tap to open Kitchen" },
        ta: { title: `தாமதமான டிக்கெட் ${safeLabel}`, body: "சமையல் திரையைத் திறக்க தட்டவும்" },
      };
    case "multi_new_orders":
      return {
        en: { title: `${count} new orders`, body: "Tap to open Orders" },
        ta: { title: `${count} புதிய ஆர்டர்கள்`, body: "ஆர்டர் திரையைத் திறக்க தட்டவும்" },
      };
  }
}
