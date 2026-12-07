# WhatsApp Ordering Phase 3 — Precondition Audit

- **Timestamp:** `2026-12-07 19:45:41 +05:30`
- **Branch / Commit:** `main` @ `00e9e2d92af71d1562832b52e113b27e0d018713` (`v1.8.0-sound-147-g00e9e2d`)
- **Working Tree:** `Modified (code/untracked files outside docs/evidence)` (`D docs/product-release-poster.html`, `D files/preview-sheet.png`, `?? .env`, `?? backend/fusion_saas`, `?? backend/fusion_saas_test`, `?? frontend/video/`)
- **Overall Result (`docs/evidence/SUMMARY.txt`):** **FAIL** (`7` PASS, `12` FAIL)

Because the precondition requires **every gate PASS on a clean code tree** before starting Phase 3 (`v1.13.0-whatsapp-entry`), work is **STOPPED** here.

---

## Gate Summary (from `docs/evidence/SUMMARY.txt`)

| # | Gate | Status | Evidence File | Key Failure / Observation from Raw Log |
| ---: | :--- | :---: | :--- | :--- |
| 1 | Backend Pytest Suite with Coverage | **FAIL** | `docs/evidence/backend-pytest.txt` | Collection error in `apps/orders/tests/test_whatsapp_pdf.py`: `ModuleNotFoundError: No module named 'reportlab'` in `uv` environment (`collected 638 items / 1 error`, exit code `2`). |
| 2 | Backend Coverage Gate Check | **FAIL** | `docs/evidence/backend-coverage-gate.txt` | `0.0%` coverage across checked modules (`TOTAL COVERAGE could not be parsed`) because Gate 1 aborted during collection. |
| 3 | Backend Ruff Linting | **FAIL** | `docs/evidence/backend-ruff.txt` | `Found 4 errors.` (including `I001` import sorting in `apps/accounts/urls.py`, `apps/orders/urls.py`). |
| 4 | Backend Ruff Format Verification | **FAIL** | `docs/evidence/backend-ruff-format.txt` | `18 files would be reformatted, 187 files already formatted`. |
| 5 | Backend Mypy Type Checking | **FAIL** | `docs/evidence/backend-mypy.txt` | `Found 31 errors in 7 files (checked 283 source files)`. |
| 6 | Backend Migrations Drift Check | **PASS** | `docs/evidence/backend-migrations.txt` | Passed. |
| 7 | Backend Pip Dependency Consistency | **PASS** | `docs/evidence/backend-pip-check.txt` | Passed. |
| 8 | Backend Pip Security Audit | **FAIL** | `docs/evidence/backend-pip-audit.txt` | `Found 30 known vulnerabilities in 1 package` (`filelock 4.2.9`). |
| 9 | OpenAPI Schema Validation & Drift Check | **PASS** | `docs/evidence/openapi-drift.txt` | Passed. |
| 10 | Frontend ESLint Linting | **PASS** | `docs/evidence/frontend-lint.txt` | Passed. |
| 11 | Frontend Prettier Format Verification | **FAIL** | `docs/evidence/frontend-format.txt` | `Code style issues found in 21 files. Run Prettier with --write to fix.` |
| 12 | Frontend TypeScript Typecheck | **PASS** | `docs/evidence/frontend-typecheck.txt` | Passed. |
| 13 | Frontend Production Build | **PASS** | `docs/evidence/frontend-build.txt` | Passed. |
| 14 | Frontend Vitest Unit Suite | **FAIL** | `docs/evidence/frontend-vitest.txt` | `Tests 6 failed \| 174 passed (180)` (`contrast.test.tsx` ×2, `navigation-sync.test.ts`, `no-any-in-pages.test.ts`, `prompt3c-management.test.tsx`, `venue-chair-seating.test.tsx`). |
| 15 | Frontend API Types Drift Verification | **PASS** | `docs/evidence/api-types-drift.txt` | Passed. |
| 16 | Playwright Browser E2E Test Suite | **FAIL** | `docs/evidence/e2e-report.txt` | `95 passed, 53 failed, 0 skipped, 0 flaky` (`21.5m`). |
| 17 | Tax Claim & GST Term Scan | **PASS** | `docs/evidence/tax-scan.txt` | Passed. |
| 18 | Image Processing & Safety Pytest | **FAIL** | `docs/evidence/image-safety-check.txt` | Setup errors connecting to PostgreSQL (`fusion_postgres` / Docker Desktop was not running). |
| 19 | Waiter Availability Isolation Pytest | **FAIL** | `docs/evidence/waiter-isolation-check.txt` | `25 errors` during setup connecting to PostgreSQL (`127.0.0.1:5435`). |

---

## Blockers to Resolve Before Re-running Precondition

1. **Start Docker / PostgreSQL (`127.0.0.1:5435`)** and sync `uv` dependencies (`uv sync` so `reportlab` is installed in the `uv` venv).
2. **Clean the working tree** (resolve/restore deleted `docs/product-release-poster.html`, `files/preview-sheet.png` and untracked artifacts).
3. **Fix the 12 failing gates**:
   - Backend: `ruff check .` (4 errors), `ruff format --check .` (18 files), `mypy .` (31 errors), `pip-audit` (`filelock`), and re-run `pytest` + coverage once PostgreSQL & `reportlab` are ready.
   - Frontend: `prettier` (21 files), 6 failing Vitest tests (`contrast`, `navigation-sync`, `no-any-in-pages`, `prompt3c-management`, `venue-chair-seating`), and 53 failing Playwright E2E tests (backend was not reachable / PostgreSQL down).
