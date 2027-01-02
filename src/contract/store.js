// Database access for invoices in the tuition contract. No network calls here.
const fs = require("fs");
const path = require("path");
const db = require("../db");

// Older databases (and the demo copy on Vercel) may not have the tables yet.
// schema.sql only creates what is missing and never changes existing data.
function ensureContractTables() {
  const found = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('contract_invoices', 'contract_events', 'contract_positions', 'contract_payments', 'invoice_income')").get().n;
  if (found < 5) db.exec(fs.readFileSync(path.join(__dirname, "../schema.sql"), "utf8"));
  db.exec(fs.readFileSync(path.join(__dirname, "reports.sql"), "utf8"));
}
ensureContractTables();

const findRow = db.prepare("SELECT * FROM contract_invoices WHERE invoice_id = ?");
const insertSubmitting = db.prepare(`
  INSERT INTO contract_invoices (invoice_id, contract_invoice_id, contract_id, asset, amount, status, tx_hash,
    submit_expires_at, registered_by, created_at)
  VALUES (@invoiceId, @contractInvoiceId, @contractId, @asset, @amount, 'submitting', @txHash, @submitExpiresAt, @registeredBy, @now)
`);
// What the contract says always wins over what we saved.
const saveFromContract = db.prepare(`
  INSERT INTO contract_invoices (invoice_id, contract_invoice_id, contract_id, asset, amount, amount_paid, status, created_at, registered_at)
  VALUES (@invoiceId, @contractInvoiceId, @contractId, @asset, @amount, @amountPaid, 'registered', @now, @registeredAt)
  ON CONFLICT(invoice_id) DO UPDATE SET
    asset = excluded.asset, amount = excluded.amount, amount_paid = excluded.amount_paid,
    status = 'registered', submit_expires_at = NULL, registered_at = excluded.registered_at
`);
const releaseSubmitting = db.prepare("DELETE FROM contract_invoices WHERE invoice_id = ? AND status = 'submitting' AND tx_hash = ?");

const insertEvent = db.prepare(`
  INSERT OR IGNORE INTO contract_events (id, contract_id, contract_invoice_id, payer, asset, amount, tx_hash, ledger, paid_at, recorded_at)
  VALUES (@id, @contractId, @contractInvoiceId, @payer, @asset, @amount, @txHash, @ledger, @paidAt, @now)
`);
const insertRefund = db.prepare(`
  INSERT OR IGNORE INTO contract_refund_events (id, contract_id, contract_invoice_id, payer, asset, amount, tx_hash, ledger, refunded_at, recorded_at)
  VALUES (@id, @contractId, @contractInvoiceId, @payer, @asset, @amount, @txHash, @ledger, @refundedAt, @now)
`);
const findPosition = db.prepare("SELECT cursor FROM contract_positions WHERE contract_id = ?");
const savePosition = db.prepare(`
  INSERT INTO contract_positions (contract_id, cursor, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(contract_id) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at
`);
const deletePosition = db.prepare("DELETE FROM contract_positions WHERE contract_id = ?");

// Saves the events and the new position together. If the server stops in between, neither is
// saved, and the same events are read again. Returns the payments and refunds that were new.
const recordEvents = db.transaction(({ contractId, events, refunds = [], cursor }) => {
  const now = new Date().toISOString();
  const added = events.filter((event) => insertEvent.run({ ...event, contractId, now }).changes === 1);
  const addedRefunds = refunds.filter((event) => insertRefund.run({ ...event, contractId, now }).changes === 1);
  savePosition.run(contractId, cursor, now);
  return { added, addedRefunds };
});

const findSince = db.prepare("SELECT payments_since AS payments, refunds_since AS refunds FROM contract_records_since WHERE contract_id = ?");
const saveSince = db.prepare(`
  INSERT INTO contract_records_since (contract_id, payments_since, refunds_since) VALUES (?, ?, ?)
  ON CONFLICT(contract_id) DO UPDATE SET payments_since = excluded.payments_since, refunds_since = excluded.refunds_since
`);
const firstRecorded = db.prepare("SELECT MIN(recorded_at) AS time FROM contract_events WHERE contract_id = ?");
const positionSaved = db.prepare("SELECT updated_at AS time FROM contract_positions WHERE contract_id = ?");

// Call before reading events. A new database starts now: older events that it still finds were
// copied from the network, so they prove nothing about our own records. A database from before
// this table existed started with its first saved payment, and reads refunds from its saved
// position onwards.
const recordsSince = db.transaction((contractId, now = new Date().toISOString()) => {
  if (!findSince.get(contractId)) {
    const position = positionSaved.get(contractId);
    saveSince.run(contractId, position ? firstRecorded.get(contractId).time || position.time : now, position ? position.time : now);
  }
  return findSince.get(contractId);
});

const eventsOf = db.prepare("SELECT * FROM contract_events WHERE contract_id = ? AND contract_invoice_id = ? ORDER BY id");
const eventIds = db.prepare("SELECT DISTINCT contract_invoice_id AS id FROM contract_events WHERE contract_id = ?");
const unconfirmed = db.prepare(`
  SELECT ci.* FROM contract_invoices ci LEFT JOIN contract_payments cp ON cp.invoice_id = ci.invoice_id
  WHERE ci.contract_id = ? AND cp.invoice_id IS NULL
`);
const findPayment = db.prepare("SELECT * FROM contract_payments WHERE invoice_id = ?");
const findPaymentById = db.prepare(`
  SELECT cp.*, ci.contract_invoice_id, ci.contract_id, ci.asset, ci.amount, ci.amount_paid, i.student_id, st.school_id
  FROM contract_payments cp JOIN contract_invoices ci ON ci.invoice_id = cp.invoice_id
  JOIN invoices i ON i.id = cp.invoice_id JOIN students st ON st.id = i.student_id
  WHERE cp.payment_id = ?
`);
const insertPayment = db.prepare(`
  INSERT OR IGNORE INTO contract_payments (invoice_id, payment_id, found_by, payer, tx_hash, ledger, paid_at, confirmed_at)
  VALUES (@invoiceId, @paymentId, @foundBy, @payer, @txHash, @ledger, @paidAt, @now)
`);

module.exports = {
  ensureContractTables,
  recordEvents,
  recordsSince,
  // After a gap: everything before this time may be incomplete.
  restartRecords: (contractId, time) => saveSince.run(contractId, time, time),
  position: (contractId) => findPosition.get(contractId)?.cursor || null,
  forgetPosition: (contractId) => deletePosition.run(contractId),
  eventsOf: (contractId, contractInvoiceId) => eventsOf.all(contractId, contractInvoiceId),
  eventIds: (contractId) => eventIds.all(contractId).map((row) => row.id),
  unconfirmed: (contractId) => unconfirmed.all(contractId),
  findPayment: (invoiceId) => findPayment.get(invoiceId),
  findPaymentById: (paymentId) => findPaymentById.get(paymentId),
  // true only the first time, so what follows happens once.
  insertPayment: (row) => insertPayment.run({ ...row, now: new Date().toISOString() }).changes === 1,
  find: (invoiceId) => findRow.get(invoiceId),
  insertSubmitting: (row) => insertSubmitting.run(row),
  saveFromContract: (row) => saveFromContract.run(row),
  // Forgets a registration that the network refused, so the admin can try again.
  releaseSubmitting: (invoiceId, txHash) => releaseSubmitting.run(invoiceId, txHash).changes > 0,
};
