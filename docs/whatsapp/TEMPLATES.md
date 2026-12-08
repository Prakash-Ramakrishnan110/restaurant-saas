# Meta WhatsApp Message Templates

This document specifies the approved Meta Cloud API message templates used by ServeMyFood WhatsApp Ordering Phase 3, alongside interactive/session-window replies and language variants (`en_US` / `en`, and optional `ta` where registered).

## Outbound Utility Templates (Platform WABA)

| Purpose | Template Env / Default Name | Category | Status (Meta Manager) | Placeholders | Message Budget Event |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Order Confirmed | `servemyfood_order_received` (or `order_confirmed`) | Utility | Active - Quality Pending/High | `{{1}}` Guest label, `{{2}}` Order `#`, `{{3}}` Branch name, `{{4}}` Tracking URL `/w/o/<token>` | `ORDER_CONFIRMED` (Delivery #1 / Takeaway #1) |
| Out for Delivery | `servemyfood_out_for_delivery` (or `delivery_update`) | Utility | Active | `{{1}}` Guest label, `{{2}}` Order `#`, `{{3}}` Rider first name, `{{4}}` 4-digit delivery code | `OUT_FOR_DELIVERY` (Delivery #2) |
| Ready for Pickup | `order_pickup` (or `servemyfood_order_ready`) | Utility | Active | `{{1}}` Guest label, `{{2}}` Order `#`, `{{3}}` Branch name | `READY_FOR_PICKUP` (Takeaway #2; never sent for Delivery) |
| Delivered + Receipt Link | `servemyfood_bill_receipt` | Utility | Active | `{{1}}` Guest label, `{{2}}` Order `#`, `{{3}}` Branch name, `{{4}}` Paid total (INR), `{{5}}` Receipt URL `/w/o/<token>` | `DELIVERED_RECEIPT` (Delivery #3; sent **only** after `payment_status == PAID`) |
| Order Rejected / Cancelled | `servemyfood_order_rejected` (fallback session reply if inside 24h window) | Utility | Utility / 24h Window | `{{1}}` Order `#`, `{{2}}` Rejection/cancel reason, `{{3}}` Branch name | `ORDER_REJECTED` (+1 terminal notice) |

## Freeform Session Replies (Inside Active 24-Hour Customer Service Window)

Because the customer initiated contact (`ORDER <code>`, `Hi`, `STOP`, `START`, or unsupported media), replies sent immediately in response are within the active 24-hour customer service window and **do not require a Marketing template**:

1. **Menu Entry (`ORDER <code>` -> known active branch):**
   - `"Welcome to <Branch Name>! Tap to browse the menu and place your Delivery or Takeaway order (valid for 2 hours): <APP_URL>/w/<session_token>\nReply STOP anytime to pause updates."`
2. **Unknown Code / Bare `"Hi"` / Inactive Branch:**
   - `"Please use the restaurant's order link or send ORDER <CODE> from their poster or QR stand to start ordering."` *(Never lists other restaurants.)*
3. **Unsupported Message Type (audio, sticker, video, document):**
   - `"Sorry, we can only read text messages here. Send ORDER <CODE> or open your menu link to place an order."` *(Sent at most once per inbound message.)*
4. **Opt-Out (`STOP` / `நிறுத்து`):**
   - `"Order status updates paused on WhatsApp. Your live tracking link still works. Reply START anytime to resume."`
5. **Opt-In (`START`):**
   - `"WhatsApp order status updates resumed."`

## Hard Constraints

- Zero Marketing templates are triggered during the transactional order lifecycle.
- Zero PDF files are generated or attached to WhatsApp messages; receipts are hosted cleanly at `/w/o/<tracking_token>` and locked until payment is confirmed (`403` beforehand).
- When `FakeWhatsAppClient` is active (`WA_CLIENT_BACKEND=fake`), all template and session messages are recorded into `MessageLog` and the in-memory `FakeWhatsAppClient.outbox` with zero network requests.
