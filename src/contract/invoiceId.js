const crypto = require("crypto");

// 32 characters, without 0, 1, I and O, which are easy to mix up.
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// The ID of an invoice in the contract, such as PL-7K3M9QXA.
//
// It is calculated (HMAC-SHA256) from the invoice and our private code. It looks random,
// and without the private code nobody can connect it to a student or an invoice. But this
// server can always calculate it again, so the link survives a database reset.
//
// Only details that can never change are used. If the price were part of it, an edited
// invoice would get a second ID and could be paid twice.
function contractInvoiceId(invoice, { secret, contractId }) {
  const facts = [invoice.id, invoice.student_id, invoice.term_id, invoice.issued_at];
  if (facts.some((fact) => fact === undefined || fact === null)) throw new Error("The invoice is missing a detail needed for its contract ID");
  const digest = crypto.createHmac("sha256", secret).update(JSON.stringify(["pluglytics-invoice-v1", contractId, ...facts])).digest();
  return `PL-${Array.from(digest.subarray(0, 8), (byte) => LETTERS[byte % 32]).join("")}`;
}

module.exports = { contractInvoiceId };
