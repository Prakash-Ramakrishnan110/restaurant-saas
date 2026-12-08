# WhatsApp Cloud API Cost Guardrails & Message Budget

ServeMyFood Phase 3 enforces strict technical caps to keep Meta conversation & template fees predictable per restaurant branch.

## 1. Per-Order Outbound Message Budget

| Order Workflow | Allowed Lifecycle Messages | Maximum Count |
| :--- | :--- | :--- |
| **Delivery (`DELIVERY`)** | 1. Order Confirmed (with tracking link)<br>2. Out for Delivery (with rider first name & 4-digit delivery code)<br>3. Delivered Receipt Link (sent **only** after `payment_status == PAID`) | **<= 3 messages** (+1 if Rejected/Cancelled) |
| **Takeaway (`TAKEAWAY`)** | 1. Order Confirmed (with tracking link)<br>2. Ready for Pickup | **<= 2 messages** (+1 if Rejected/Cancelled) |

### Built-In Cost Savers
- **Customer-Initiated Service Window:** Replies to `ORDER <code>`, unknown code prompts, `STOP`/`START`, and unsupported-media guidance happen inside the 24-hour customer service window, which Meta prices under free/service-window rules instead of Business-Initiated Utility charges.
- **No Unnecessary Messages:**
  - `DELIVERY` orders **never** trigger `"Ready for pickup"`.
  - No separate OTP notification message is sent (the 4-digit delivery code is embedded in `"Out for delivery"`).
  - No heavy PDF attachments are uploaded via the Meta Media API during automated WhatsApp order lifecycles; receipts load fast from `/w/o/<tracking_token>`.
- **24-Hour Window Enforcement:** Non-template session follow-ups after 24 hours are automatically suppressed with `MessageLog.status = SKIPPED_WINDOW` instead of failing or triggering unapproved Marketing fallbacks.

## 2. Per-Branch Controls & Monthly Cap

Each `BranchWhatsAppConfig` exposes:
- `monthly_message_cap` (default: `1000` outbound messages per calendar month)
- `send_confirmed_msg`, `send_out_for_delivery_msg`, `send_ready_for_pickup_msg`, `send_delivered_receipt_msg`, `send_rejected_msg` per-event switches
- When monthly outbound usage reaches `monthly_message_cap`:
  1. New automated outbound sends pause immediately for that branch (`SKIPPED_CAP`).
  2. An owner alert event (`whatsapp_monthly_cap_reached`) is recorded (PII-free).
  3. Live web tracking (`/w/o/<tracking_token>`) and staff Live Orders continue working uninterrupted.
