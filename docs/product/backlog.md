# Product Backlog — Stabilisation Follow-Ups

## S2: Server-Authoritative Multi-Payment Split Settlement (`ADR-0027`)
The mobile client-side Split Bill UI in `BillingPage.tsx` has been hidden until the following server-authoritative backend components are implemented and tested:
- [ ] `BillPayment` model linked to `BillInvoice` / `TableSession` with fields: `method` (`CASH` | `UPI` | `CARD`), `amount_paise` (integer > 0), `seat_number` (nullable 1..4), `reference`, `recorded_by`, `idempotency_key` (unique per tenant), `status` (`CAPTURED` | `REFUND_DUE`).
- [ ] `POST /api/v1/bills/session/{id}/payments/` endpoint enforcing:
  - No overpayment (`sum(existing) + amount <= total_paise`).
  - Idempotency key deduplication on double-submit and concurrent requests (`select_for_update`).
  - Automatic transition of table bill to `PAID` (single invoice number) only when `sum(payments) == total_paise`.
  - Equal-split server endpoint (`N` whole-paise shares with remainder on payment #1).
- [ ] Void & reissue updates: voiding an invoice reopens/marks all `BillPayment` rows as `REFUND_DUE` with audit log entries.
- [ ] Re-enable mobile `Split` UI in `BillingPage.tsx` wired exclusively to server endpoints (zero client arithmetic).
