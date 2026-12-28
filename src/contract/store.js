// Database access for invoices in the tuition contract. No network calls here.
const fs = require("fs");
const path = require("path");
const db = require("../db");

// Older databases (and the demo copy on Vercel) may not have the tables yet.
// schema.sql only creates what is missing and never changes existing data.
function ensureContractTables() {
  const found = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'contract_invoices'").get();
  if (!found) db.exec(fs.readFileSync(path.join(__dirname, "../schema.sql"), "utf8"));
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

module.exports = {
  ensureContractTables,
  find: (invoiceId) => findRow.get(invoiceId),
  insertSubmitting: (row) => insertSubmitting.run(row),
  saveFromContract: (row) => saveFromContract.run(row),
  // Forgets a registration that the network refused, so the admin can try again.
  releaseSubmitting: (invoiceId, txHash) => releaseSubmitting.run(invoiceId, txHash).changes > 0,
};
