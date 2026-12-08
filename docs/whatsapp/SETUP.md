# WhatsApp Cloud API Setup Guide (Meta WABA -> ServeMyFood)

This guide explains how operators configure the **single shared Meta WhatsApp Business Account (WABA)** for ServeMyFood in staging or production without storing secrets in the repository.

## 1. Required Environment Variables

Set these variables exclusively in your secret manager, `.env` (gitignored), or deployment platform (Railway / Render / Kubernetes Secrets):

| Variable | Description | Example / Validation |
| :--- | :--- | :--- |
| `WA_CLIENT_BACKEND` | Outbound transport implementation | `meta` in production; `fake` in tests, seeds, and local dev |
| `WA_PHONE_NUMBER_ID` | Meta Graph API Phone Number ID | Numeric string from Meta WhatsApp Manager |
| `WA_DISPLAY_NUMBER` | E.164 display number without `+` (used in `wa.me/` links) | Digits only; **never** committed to source control |
| `WA_ACCESS_TOKEN` | Permanent System User token with `whatsapp_business_messaging` | Stored only in deployment secrets |
| `WA_APP_SECRET` | Meta App Dashboard App Secret for `X-Hub-Signature-256` HMAC validation | Required for `POST /whatsapp/webhook/` when enforcing Meta signatures |
| `WA_VERIFY_TOKEN` | Random webhook challenge secret (`>= 32` characters) | Generate with `python manage.py generate_wa_verify_token` |
| `WA_FIELD_ENCRYPTION_KEY` | URL-safe base64 32-byte Fernet key for customer phone/address encryption | Falls back to deterministic SHA-256 derivation in local dev/test; set explicitly in production |

### Generating `WA_VERIFY_TOKEN`

Run inside `backend/`:

```powershell
uv run python manage.py generate_wa_verify_token
```

This prints a single cryptographically random 48+ character token once. Copy it directly into both your deployment `WA_VERIFY_TOKEN` env var and Meta App Dashboard -> WhatsApp -> Configuration -> Webhook Verify Token.

## 2. Meta App & Webhook Configuration

1. In **Meta for Developers -> Your App -> WhatsApp -> Configuration**:
   - **Callback URL:** `https://<your-api-domain>/whatsapp/webhook/`
   - **Verify Token:** value generated for `WA_VERIFY_TOKEN`
2. Click **Verify and save** (`GET /whatsapp/webhook/?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...` performs a constant-time check).
3. Subscribe to webhook fields:
   - `messages` (delivers customer messages and message delivery status updates `sent` / `delivered` / `read` / `failed`).
4. Ensure your reverse proxy limits request size consistently (`<= 1 MB` enforced directly inside the webhook view as well).

## 3. Onboarding a Restaurant Branch

1. As `OWNER` or `BRANCH_MANAGER`, open **Settings -> WhatsApp Ordering** (`/settings/whatsapp`).
2. Assign a unique 3–12 alphanumeric **Branch Code** (e.g., `SPICE01`).
3. Toggle **Enable WhatsApp Ordering**, configure delivery radius / allowed areas, store GPS coordinates (`branch_lat`, `branch_lng`), abuse limits, and monthly message cap.
4. Print the `wa.me/<WA_DISPLAY_NUMBER>?text=ORDER%20<CODE>` standee / QR poster directly from **QR & Standees**.

## 4. Production Preflight & Health Monitoring

Platform Admins monitor live health at `/admin/whatsapp-health` (`GET /api/v1/whatsapp/admin/health/`), which reports:
- Whether required Meta environment variables are present (boolean flags only, never token values),
- 24h outbound delivery counts, failures, and `SKIPPED_WINDOW` counts,
- Webhook last-received timestamp (strictly PII-free).
