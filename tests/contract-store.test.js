const db = require("../src/db");
const store = require("../src/contract/store");

const HASH = "a".repeat(64);
const CONTRACT = `C${"A".repeat(55)}`;
const invoiceId = db.prepare("SELECT id FROM invoices ORDER BY id LIMIT 1").get().id;
const submitting = (changes = {}) => ({
  invoiceId, contractInvoiceId: "PL-7K3M9QXA", contractId: CONTRACT, asset: "XLM", amount: "12.5000000", txHash: HASH,
  submitExpiresAt: "2099-01-01T00:00:00.000Z", registeredBy: null, now: "2026-12-29T00:00:00.000Z", ...changes,
});
const fromContract = (changes = {}) => ({
  invoiceId, contractInvoiceId: "PL-7K3M9QXA", contractId: CONTRACT, asset: "XLM", amount: "12.5000000", amountPaid: "0.0000000",
  now: "2026-12-29T00:00:00.000Z", registeredAt: "2026-12-29T00:00:05.000Z", ...changes,
});

afterEach(() => db.prepare("DELETE FROM contract_invoices WHERE invoice_id = ?").run(invoiceId));

describe("contract invoice records", () => {
  test("one invoice can be sent for registration only once", () => {
    store.insertSubmitting(submitting());
    expect(() => store.insertSubmitting(submitting({ contractInvoiceId: "PL-ZZZZZZZZ", txHash: "b".repeat(64) }))).toThrow(/UNIQUE/);
  });

  test("the contract's answer completes the registration and keeps its transaction", () => {
    store.insertSubmitting(submitting());
    store.saveFromContract(fromContract({ amountPaid: "2.0000000" }));
    expect(store.find(invoiceId)).toMatchObject({ status: "registered", tx_hash: HASH, amount_paid: "2.0000000", submit_expires_at: null });
  });

  test("an invoice found in the contract is saved again after the database was reset", () => {
    store.saveFromContract(fromContract());
    expect(store.find(invoiceId)).toMatchObject({ status: "registered", contract_invoice_id: "PL-7K3M9QXA", tx_hash: null });
  });

  test("only a waiting registration with the same transaction can be released", () => {
    store.insertSubmitting(submitting());
    expect(store.releaseSubmitting(invoiceId, "c".repeat(64))).toBe(false);
    expect(store.releaseSubmitting(invoiceId, HASH)).toBe(true);
    store.saveFromContract(fromContract());
    expect(store.releaseSubmitting(invoiceId, HASH)).toBe(false);
    expect(store.find(invoiceId)).toBeTruthy();
  });

  test("the database refuses broken amounts and assets", () => {
    expect(() => store.saveFromContract(fromContract({ amount: "12.5" }))).toThrow(/CHECK/);
    expect(() => store.saveFromContract(fromContract({ amount: "0.0000000" }))).toThrow(/CHECK/);
    expect(() => store.saveFromContract(fromContract({ asset: "BTC" }))).toThrow(/CHECK/);
  });
});
