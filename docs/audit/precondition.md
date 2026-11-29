# Precondition Check — Staff Mobile Screens Program

**Checked At:** 2026-11-29 08:08 +05:30  
**Verdict:** **FAIL (STOPPED per Common Rule 1)**

## Findings

1. **`docs/evidence/SUMMARY.txt` is stale:**
   - Recorded commit: `ed9fe66d7586aa43957a3a0a1e708007b027cd6f` (`2026-11-26 17:48:37 +05:30`, tag `v1.8.0-sound-6-ged9fe66`)
   - Current `HEAD` is newer (`fd01e70`), so `SUMMARY.txt` does not reflect the current commit.
2. **Working tree is not clean:**
   - Modified:
     - `docs/evidence/mobile/debug-apk-info.txt`
     - `frontend/src/components/layout/AppShell.tsx`
     - `frontend/src/components/layout/MobileBottomNav.tsx`
     - `frontend/src/components/native/NativeShellGuards.tsx`
     - `frontend/src/pages/auth/LoginPage.tsx`
     - `frontend/src/pages/orders/FloorPOSPage.tsx`
     - `frontend/src/pages/orders/LiveOrdersPage.tsx`
     - `frontend/src/pages/orders/ReadyToServePage.tsx`
     - `frontend/src/tests/mobile-waiter-shell.test.tsx`
   - Untracked:
     - `frontend/src/native/notifications.ts`

## Required Next Action Before Stage 0
1. Commit (or stash) the current working tree changes.
2. Run `scripts/verify_all.ps1` on the clean tree so `docs/evidence/SUMMARY.txt` records `PASS` on the current `HEAD` commit (or explicitly waive Common Rule 1).
