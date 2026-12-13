# Precondition Check Failed

**Date:** 2026-12-13  
**Branch:** `feature/waiter-app-2.0`

## Failing Gates / Preconditions
1. **`docs/evidence/SUMMARY.txt` missing:** The file `docs/evidence/SUMMARY.txt` does not exist on the current commit, so there is no verified record showing every gate `PASS`.
2. **Untracked file in working tree:** `git status` reports an untracked file (`start.bat`), so the code tree is not clean.

## Action Required
- Run `scripts/verify_all.ps1` on a clean code tree to generate `docs/evidence/SUMMARY.txt` with all gates `PASS` before proceeding with Stage 0 / Stage 1.
