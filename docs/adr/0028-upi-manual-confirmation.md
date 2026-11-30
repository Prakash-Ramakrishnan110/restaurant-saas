# ADR 0028: Server-Built UPI QR & Manual Confirmation Controls

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
Manual UPI collection in restaurants carries two operational risks:
1. Client-constructed UPI strings can leak customer PII or use wrong/placeholder UPI IDs or miscalculated amounts.
2. Marking UPI bills as paid based on a guest's word or screenshot without verifying bank settlement causes revenue leakage.

## Decision
1. **Branch UPI Configuration:** `Branch` stores `upi_id` (validated regex `^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$`, max 60 chars, no spaces) and `require_upi_reference` (boolean, default `True`). Only `OWNER` may edit these fields, and every change writes an audit log entry.
2. **Server-Built UPI URI (`GET /api/v1/table-sessions/{id}/upi-qr/`):**
   - The server builds `upi://pay?pa=<branch.upi_id>&pn=<branch.name>&am=<rupees>&cu=INR&tn=<session_code_or_table>` using server-calculated whole-paise amounts.
   - Customer names, phone numbers, and preparation notes are **never** included in the UPI URI.
   - Accessible to `WAITER` (read-only), `CASHIER`, `BRANCH_MANAGER`, and `OWNER`.
3. **Manual Confirmation Guardrails:**
   - `Mark UPI Paid` is permitted only for `CASHIER`, `BRANCH_MANAGER`, and `OWNER`.
   - When `require_upi_reference` is enabled (default), settling a UPI bill requires a `payment_reference` of at least 4 characters (last 4+ digits/chars of the bank transaction ID).
   - Every UPI settlement writes an audit row (`upi_manual_confirmed`) and displays the warning: `"Confirm only after you see the money in your bank app."`
4. **Daily Reconciliation Report & Manager Alert:**
   - `GET /api/v1/orders/billing/upi-manual-report/` returns `"UPI confirmed by hand"` rows (`time`, `cashier`, `amount_paise`, `reference`) with authoritative totals and an alert flag if any cashier confirms more than 10 UPI payments in 1 hour without references.
   - CSV export (`?format=csv`) neutralises formula injection by prefixing cells starting with `=`, `+`, `-`, or `@` with a leading single quote (`'`).
