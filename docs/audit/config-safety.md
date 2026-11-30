# Config & Secret Safety Audit

- **Date:** 2026-11-30
- **Scope:** All tracked files, `.env*` files, `docker-compose.yml`, `backend/config/settings/*`, `mobile/config/environments.json`.

## Findings
1. **No leaked production secrets or private keys** found in any tracked file or local `.env*` file (`.env.example` contains placeholder/local defaults only; zero `.jks`/`.keystore` files tracked).
2. **Local Docker DB default bug fixed (`backend/config/settings/base.py:129-133`):** Previously, when `DB_HOST=postgres` was set without `PGDATABASE`, `_pg_name` defaulted to `"railway"`, causing local Docker `backend` startup failures. Fixed to fall back to `DB_NAME` (`"fusion_saas"`), `DB_USER`, `DB_PASSWORD`, and `DB_PORT`.
3. **Production CORS wildcard fixed (`backend/config/settings/prod.py:16`):** Replaced `CORS_ALLOW_ALL_ORIGINS = True` with `CORS_ALLOW_ALL_ORIGINS = False` and explicit `CORS_ALLOWED_ORIGINS`.
4. **Non-Production DB Startup Guard Added (`backend/config/settings/base.py`):** `enforce_non_prod_db_guard()` refuses to start with `RuntimeError` whenever `ENV` is `local`, `development`, `dev`, or `test` and the database host contains `railway.app`, `rlwy.net`, or any host in `PROD_HOSTS`.
5. **Automated Secret-Scan Test Added (`backend/apps/core/tests/test_config_safety.py`):** Fails the test suite if any tracked file contains a private key header, Google service-account private key JSON, or a non-local `postgres://` URL with embedded credentials.
