# ADR 0027: Server-Authoritative Split Payments

- **Status:** Accepted
- **Date:** 2026-11-29
- **Supersedes:** Full-payment-only assumption in earlier billing plans

## Context
Restaurants with shared 4-seat tables frequently seat two distinct customer parties at the same table (e.g., `Customer 1` and `Customer 2`) or split one table bill equally `N` ways. Client-side arithmetic (`reduce`, floating-point percentages, or `computeEqualSplitShares` in the browser) risks rounding drift, overpayment, and audit discrepancies.

## Decision
All split-bill totals and split-payment records MUST be server-authoritative in whole integer paise:
1. **Per-Seat Subtotals (`GET /api/v1/table-sessions/{id}/bill/?by=seat`):** Server returns `seat_subtotals` (whole paise per seat `1..4` and `null` for shared table items). The sum of `seat_subtotals` MUST equal `subtotal_paise` exactly. The client never sums item arrays for billing.
2. **Payment Records (`BillPayment`):**
   - Split by customer creates one payment record per seat against the table bill.
   - Equal split divides the total into `N` payments in whole paise (`total // N`), placing the integer remainder (`total % N`) on the first payment so `sum(payments) == total_paise` exactly.
   - Each payment record stores: `method` (`CASH`, `UPI`, `CARD`), `amount_paise` (positive integer), `reference`, `recorded_by`, and a unique `idempotency_key`.
   - Overpayment (`sum(payments) + amount > total_paise`) is rejected with `400`/`409`.
   - The table bill transitions to `PAID` only when `sum(payments) == total_paise`.
   - Exactly **one invoice number** is issued per table bill.
   - Void and reissue voids the invoice and marks all recorded payments as `REFUND_DUE`.
3. **RBAC:** `WAITER` cannot pay or split bills (`403`). `CASHIER`, `BRANCH_MANAGER`, and `OWNER` can settle and split.
4. **Interim UI Rule:** Until multi-payment `BillPayment` persistence is implemented on the backend, the mobile client-side Split Bill UI is **hidden** and tracked in `docs/product/backlog.md`. Per-seat read-only subtotals (`?by=seat`) remain active from the server.
