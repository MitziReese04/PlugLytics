-- Daily reports that compare our records with the tuition contract (src/contract/reports.js).
-- They are separate from settlement_reports, which are only for memo payments.
-- src/contract/store.js creates these tables when they are missing.

-- Every refund event that the watcher read from the contract, like contract_events for payments.
CREATE TABLE IF NOT EXISTS contract_refund_events (
  id TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL,
  contract_invoice_id TEXT NOT NULL,
  payer TEXT NOT NULL,
  asset TEXT NOT NULL CHECK(asset IN ('XLM','USDC')),
  amount TEXT NOT NULL CHECK(amount GLOB '[0-9]*.[0-9][0-9][0-9][0-9][0-9][0-9][0-9]' AND amount NOT GLOB '*[^0-9.]*'),
  tx_hash TEXT NOT NULL,
  ledger INTEGER NOT NULL,
  refunded_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);

-- Since when this database has every payment and every refund, without a gap. Earlier days
-- cannot be compared fairly, so they get no report.
CREATE TABLE IF NOT EXISTS contract_records_since (
  contract_id TEXT PRIMARY KEY,
  payments_since TEXT NOT NULL,
  refunds_since TEXT NOT NULL
);
