// Registers 20 sample invoices of 5 XLM on Testnet, one for each tester.
// Run in contracts/tuition: node scripts/sample-invoices.js
// Safe to run again: it continues where it stopped.
const { WALLETS, XLM, invoke, read, newInvoiceId, requireState, saveState, main } = require("./lib");

const COUNT = 20;
const AMOUNT = 5n * XLM;
const MAX_FEE_EACH = 120; // The most we agree to pay for one invoice, in test XLM.

main(async () => {
  const state = requireState();
  while (state.sampleInvoices.length < COUNT) state.sampleInvoices.push({ id: newInvoiceId() });
  saveState(state);

  for (const [index, invoice] of state.sampleInvoices.entries()) {
    if (invoice.hash) continue;
    const { hash } = await invoke(`Invoice ${index + 1} ${invoice.id}`, MAX_FEE_EACH, state.contractId, WALLETS.admin,
      "register_invoice", "--invoice_id", invoice.id, "--asset", state.assets.XLM, "--amount_due", AMOUNT);
    invoice.hash = hash;
    saveState(state);
  }
  console.log(`${state.sampleInvoices.filter((invoice) => invoice.hash).length} sample invoices are registered.`);
});
