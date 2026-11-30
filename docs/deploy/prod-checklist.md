# Production Safety Checklist (`servemyfood.up.railway.app`)

Run `.\scripts\deploy\preflight.ps1` before every production release. Output is saved to `docs/evidence/deploy-preflight.txt`.

## Mandatory Controls
1. **DEBUG Off:** `DJANGO_SETTINGS_MODULE=config.settings.prod`, `DEBUG=False`, 404/500 pages never expose stack traces or settings.
2. **Secret Key Hardened:** `SECRET_KEY` is a unique, high-entropy 50+ char value (never `django-insecure-*`).
3. **No Demo Seed / No Demo Accounts:** `seed` / `seed_demo` must never be run on production. Verify zero users with demo-looking emails (`demo@`, `example.com`, `test@`, `servemyfood.local`, `owner@cafe...`).
4. **HTTPS Only:** `SECURE_SSL_REDIRECT=True`, HSTS enabled (`Strict-Transport-Security`), no cleartext HTTP API access.
5. **Exact CORS & CSRF Origins:** `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` list exact production domains (no `*` wildcard).
6. **Secure Cookies:** `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`, `HttpOnly` refresh cookies on web.
7. **Rate Limits Enabled:** DRF throttling active on auth, public QR ordering, and service requests.
8. **PII-Free Logs:** Application logs and WebSocket events contain only IDs and table/order labels — never customer names, phones, emails, passwords, tokens, or prep notes.
9. **Automated Backups Configured:** Daily PostgreSQL backup verified with periodic restore drill (`scripts/backup_db.sh` / `scripts/restore_drill.sh`).
10. **Strong Admin Password:** Platform admin and tenant owner accounts use unique 16+ character passwords (rotated if ever used in testing).
