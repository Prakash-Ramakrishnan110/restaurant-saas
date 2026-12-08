# ADR 0029: WhatsApp Ordering Phase 3 — Official Cloud API Entry, Session Privacy & Delivery Code Security

- **Status:** Accepted
- **Date:** 2026-12-08

## Context
Phase 1 and Phase 2 introduced WhatsApp notification hooks (`OrderSource.WHATSAPP`, `OrderWorkflow.DELIVERY`), manual UPI confirmation guardrails (ADR 0028), and delivery tracking. Phase 3 adds a full customer-facing WhatsApp entry channel over the official Meta WhatsApp Cloud API so guests can start ordering from a branch link or QR code (`wa.me/<display number>?text=ORDER%20<code>`), receive a temporary interactive web-menu session link, track their order, and receive strictly bounded status notifications — without exposing PII, secrets, tax logic, or fake payment claims.

## Decision

1. **Single Platform Meta WABA Architecture & Zero Secrets in Git:**
   - The SaaS platform operates one shared WhatsApp Business Account (WABA) and reads credentials exclusively from environment variables: `WA_PHONE_NUMBER_ID`, `WA_DISPLAY_NUMBER`, `WA_ACCESS_TOKEN`, `WA_APP_SECRET`, `WA_VERIFY_TOKEN` (minimum 32 random chars, generated via `manage.py generate_wa_verify_token`), and `WA_FIELD_ENCRYPTION_KEY`.
   - Zero secrets or phone numbers are committed to git or fixture files. Test suites and seed scripts use `FakeWhatsAppClient` (`WA_CLIENT_BACKEND=fake`).
   - Outbound calls use a pluggable `WhatsAppClient` interface (`FakeWhatsAppClient` in tests/dev/seeds, `MetaWhatsAppClient` over Meta Cloud API v22.0 in production) with exponential backoff on HTTP `429`/5xx and fail-fast handling on permanent `4xx`.

2. **Branch Public Short Code & Privacy-Preserving Resolution:**
   - Every branch participating in WhatsApp ordering receives a unique 3–12 character alphanumeric public `code` (e.g., `SPICE01`, configurable per branch via `BranchWhatsAppConfig`).
   - Public entry URL/QR uses `https://wa.me/<WA_DISPLAY_NUMBER>?text=ORDER%20<code>`.
   - An incoming `"ORDER <code>"` message resolves ONLY to that active branch and returns its 2-hour menu link.
   - An unknown code, inactive branch, or bare `"Hi"` receives a generic polite prompt asking for the restaurant's order code. The bot **never** lists or enumerates tenant restaurants.

3. **PII Encryption at Rest, Keyed Lookup & Redaction:**
   - Customer phone numbers (`CustomerProfile.phone_encrypted`) and saved delivery addresses are encrypted at rest with Fernet (`cryptography`).
   - Fast exact lookup uses a salted/keyed `HMAC-SHA256` digest (`phone_hmac`).
   - Phone numbers, street addresses, and customer names **never** appear in URLs, application logs, `AuditLog` payloads, `MessageLog` rows, Prometheus/metric tags, or API error messages.
   - URL links are strictly opaque (`128-bit` CSPRNG tokens via `secrets.token_urlsafe(16)`): `/w/<token>` for menu ordering (2-hour server expiry, bound strictly to `(tenant, branch, customer_profile)`) and `/w/o/<tracking_token>` for tracking and post-payment receipts.

4. **Strict Order Workflows, Server Pricing & Manual UPI/Cash Payment:**
   - WhatsApp sessions permit only `DELIVERY` and `TAKEAWAY` order workflows.
   - Item prices, discounts, and delivery fees are always computed server-side in whole paise. Client-sent prices or totals are ignored.
   - Payment methods are limited to `CASH` (COD / Counter) and manual-confirmation `UPI` (server-built UPI QR + bank reference under ADR 0028). No online payment gateway is integrated.
   - Zero tax rates, tax names, or tax lines are stored, computed, or displayed; all receipts carry `DEMO RECEIPT - NOT A TAX INVOICE`.

5. **Order Approval & Auto-Accept Rules:**
   - Incoming WhatsApp orders default to `PENDING_APPROVAL` and appear in Live Orders under "Needs approval" until staff accepts or rejects with a short reason.
   - A branch may opt into `auto_accept` (default `False`), which promotes a new order directly to `PLACED` (or `AWAITING_PAYMENT` when pay-first) **only** when the customer has at least 2 previously `COMPLETED` orders at that branch and the order total is strictly below `auto_accept_cap_paise`.
   - Unapproved orders older than `accept_reminder_minutes` (default `5`) trigger a Celery reminder alert to branch managers (`branch.whatsapp_pending_reminder`).

6. **Per-Branch Abuse Controls, Delivery Fence & Rate Limits:**
   - Configurable per-branch controls: `min_order_paise`, `first_order_cash_cap_paise`, `max_open_orders_per_customer` (default `3`), `max_orders_per_day` (default `5`), `allow_cod` toggle, `delivery_radius_km` + `(branch_lat, branch_lng)` (Haversine distance computed in `apps/messaging/geo.py`, isolated from `apps/orders/*.py`), optional `allowed_delivery_areas` list, and per-customer blocklist (`BlockedCustomer` by `phone_hmac`).
   - Endpoints enforce IP and per-customer throttles (`20/min` webhook/order rate protection outside explicit test overrides).

7. **Outbound Message Budget, Monthly Cap & 24-Hour Window Rule:**
   - Strict outbound budget: `<= 3` messages per `DELIVERY` order (`Confirmed`, `Out for delivery` with rider first name and 4-digit delivery code, `Delivered` with receipt link sent **only** after payment) and `<= 2` messages per `TAKEAWAY` order (`Confirmed`, `Ready for pickup`), plus `+1` if rejected or cancelled with reason. No PDF attachments, no separate OTP SMS/message, and no "Order Ready" message on delivery orders.
   - Every outbound event has a branch toggle and enforces a branch monthly cap (default `1000`); exceeding the cap halts outbound sends and logs an owner alert without exposing customer PII.
   - Non-template messages check the 24-hour customer service window; expired windows mark the `MessageLog` entry `SKIPPED_WINDOW` instead of sending unapproved freeform text (leaving tracking pages functional).

8. **4-Digit Delivery Verification Code (HMAC + 5-Try Lock + Audited Override):**
   - For WhatsApp `DELIVERY` orders moving to `OUT_FOR_DELIVERY`, the server generates a random 4-digit delivery code, stores only its `HMAC-SHA256` digest (`delivery_code_hmac`) on `Order`, and delivers the plaintext 4 digits solely to the customer in the single `"Out for delivery"` WhatsApp message. Staff UI/serializers never receive the plaintext code.
   - 5 incorrect guesses on `complete-delivery` lock code verification (`delivery_code_locked = True`).
   - Only `OWNER` or `BRANCH_MANAGER` may complete a locked (or code-missing) delivery by supplying an explicit `override_reason`, which writes a sanitized `AuditLog` entry.

9. **Webhook Signature Verification, Bounded Body & Idempotency:**
   - `GET /whatsapp/webhook/` compares `hub.verify_token` using `hmac.compare_digest`.
   - `POST /whatsapp/webhook/` enforces a `1 MB` payload cap, validates `X-Hub-Signature-256` against the exact raw request bytes via constant-time `hmac.compare_digest` (returning `403` with no diagnostic detail on missing/invalid signatures), persists inbound events with a unique constraint on `wa_message_id` for exactly-once processing, queues async Celery processing, and returns `200 OK`.
   - Unsupported media/sticker/audio messages return at most 1 polite text guidance reply within the 24h window. Status callbacks (`sent`, `delivered`, `read`, `failed`) update `MessageLog`.

10. **Opt-Out (`STOP` / `நிறுத்து`) & Retention:**
    - Sending `STOP` or `நிறுத்து` sets `CustomerProfile.opted_out = True` immediately and halts status messages while keeping `/w/o/<tracking_token>` usable. Sending `START` restores status updates.
    - A scheduled retention task anonymizes encrypted customer phone and delivery address after `retention_days` (default `90`) from order completion while preserving financial `BillInvoice` records. Owners also have a manual `"Remove this customer's data"` action that anonymizes PII and logs an audited non-PII event.
