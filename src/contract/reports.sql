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

-- One finished report. csv is exactly the file that the admin downloads, and hash is its SHA-256.
-- A correction is a new version. Saved reports are never changed or deleted.
CREATE TABLE IF NOT EXISTS contract_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id TEXT NOT NULL,
  date TEXT NOT NULL CHECK(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  version INTEGER NOT NULL CHECK(version > 0),
  payments INTEGER NOT NULL,
  refunds INTEGER NOT NULL,
  counts TEXT NOT NULL CHECK(json_valid(counts)),
  differences INTEGER NOT NULL,
  lines TEXT NOT NULL CHECK(json_valid(lines)),
  csv TEXT NOT NULL,
  hash TEXT NOT NULL CHECK(length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),
  made_by TEXT NOT NULL CHECK(made_by IN ('schedule','dashboard','command','demo')),
  created_at TEXT NOT NULL,
  UNIQUE(contract_id, date, version)
);
CREATE TRIGGER IF NOT EXISTS contract_reports_never_change BEFORE UPDATE ON contract_reports
BEGIN SELECT RAISE(ABORT, 'a saved contract report never changes'); END;
CREATE TRIGGER IF NOT EXISTS contract_reports_never_deleted BEFORE DELETE ON contract_reports
BEGIN SELECT RAISE(ABORT, 'a saved contract report is never deleted'); END;

-- The last reason why the report of a day could not be made.
CREATE TABLE IF NOT EXISTS contract_report_problems (
  contract_id TEXT NOT NULL,
  date TEXT NOT NULL,
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  tried_at TEXT NOT NULL,
  PRIMARY KEY (contract_id, date)
);

-- Only in the demo database with wrong records (scripts/report-demo.js). Then every page and
-- file says that it is a demo, and its reports can never be approved.
CREATE TABLE IF NOT EXISTS contract_demo (only_row INTEGER PRIMARY KEY CHECK(only_row = 1));

-- Where a report's hash was found in the contract. Written only after the contract showed it.
CREATE TABLE IF NOT EXISTS contract_report_anchors (
  report_id INTEGER PRIMARY KEY,
  contract_version INTEGER NOT NULL,
  anchored_at TEXT NOT NULL
);
-- The signed transactions that we sent for a report. A transaction can still fail.
CREATE TABLE IF NOT EXISTS contract_report_approvals (
  tx_hash TEXT PRIMARY KEY,
  report_id INTEGER NOT NULL,
  sent_by INTEGER,
  sent_at TEXT NOT NULL,
  worked INTEGER NOT NULL DEFAULT 0
);
