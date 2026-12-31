// Invoices in the tuition contract: what is registered, and registering new ones.
// The contract is always asked first. Our database only remembers its answers.
const db = require("../db");
const store = require("./store");
const { contractConfigOrNull } = require("./config");
const { contractInvoiceId } = require("./invoiceId");
const { ContractError, createContractClient } = require("./client");
const { toStroops } = require("../stellarHorizon");
const { logError } = require("../utils/logError");

const findInvoice = db.prepare("SELECT id, student_id, term_id, issued_at FROM invoices WHERE id = ?");
const openMemoPayment = db.prepare(`
  SELECT id, status, expires_at FROM payment_requests
  WHERE invoice_id = ? AND status IN ('pending', 'completed')
  ORDER BY status = 'completed' DESC LIMIT 1
`);

function describe(row) {
  if (!row) return { status: "not_registered" };
  const paid = row.status === "registered" && toStroops(row.amount_paid) >= toStroops(row.amount);
  // Written by the watcher (watcher.js), usually a few seconds after the payment.
  const confirmed = paid && store.findPayment(row.invoice_id);
  return {
    status: paid ? "paid" : row.status,
    contractInvoiceId: row.contract_invoice_id,
    asset: row.asset,
    amount: row.amount,
    amountPaid: row.amount_paid,
    transactionHash: row.tx_hash,
    registeredAt: row.registered_at,
    ...(confirmed ? { payment: { paymentId: confirmed.payment_id, transactionHash: confirmed.tx_hash, payer: confirmed.payer, paidAt: confirmed.paid_at, confirmedAt: confirmed.confirmed_at } } : {}),
  };
}

function saveAnswer(invoiceId, answer, config) {
  store.saveFromContract({ ...answer, invoiceId, contractId: config.contractId, now: new Date().toISOString() });
}

// A registration that never arrived: forget it, but only when it is certain that it can no
// longer happen. Otherwise the invoice could be registered while we say that it is not.
async function releaseIfImpossible(row, client, config) {
  const { status, networkTime } = await client.getResult(row.tx_hash);
  if (status !== "failed" && !(status === "not_found" && networkTime > Date.parse(row.submit_expires_at))) return;
  const [answer] = await client.getInvoices([row.contract_invoice_id]);
  if (answer) saveAnswer(row.invoice_id, answer, config);
  else store.releaseSubmitting(row.invoice_id, row.tx_hash);
}

// Asks the contract about these invoices and saves the answers.
// enabled: false = not set up on this server.
// available: false = we could not check, for any reason. The invoice lists still open, and
// everything that needs a sure answer (paying, registering, a new price) is refused.
async function sync(invoices) {
  const config = contractConfigOrNull();
  if (!config) return { enabled: false, available: false };
  try {
    const client = await createContractClient(config);
    const byContractId = new Map(invoices.map((invoice) => {
      const row = store.find(invoice.id);
      return [row ? row.contract_invoice_id : contractInvoiceId(invoice, config), invoice.id];
    }));
    const answers = await client.getInvoices([...byContractId.keys()]);
    for (const answer of answers) saveAnswer(byContractId.get(answer.contractInvoiceId), answer, config);
    for (const invoice of invoices) {
      const row = store.find(invoice.id);
      if (row && row.status === "submitting") await releaseIfImpossible(row, client, config);
    }
    return { enabled: true, available: true };
  } catch (error) {
    logError("Checking invoices in the contract", error);
    return { enabled: true, available: false };
  }
}

const find = (invoiceId) => describe(store.find(invoiceId));

// For anything that must not happen to an invoice in the contract: a memo payment, or a new
// price. When we cannot be sure, the answer is no, so an invoice can never be paid twice.
async function requireNotInContract(invoiceId) {
  const state = await sync([findInvoice.get(invoiceId)]);
  if (store.find(invoiceId)) {
    throw new ContractError("INVOICE_IN_CONTRACT", "This invoice is registered in the payment contract");
  }
  if (state.enabled && !state.available) {
    throw new ContractError("CONTRACT_UNAVAILABLE", "We could not check this invoice in the payment contract. Try again in a moment.");
  }
}

// Saves the registration, then sends it. Call only after checkRegistration().
// The checks and the insert run together, with nothing in between, so a memo payment that
// starts at the same moment cannot slip through.
async function submitRegistration({ invoice, wanted, checked, userId, client, config }) {
  const reserve = db.transaction(() => {
    if (openMemoPayment.get(invoice.id)) throw new ContractError("MEMO_PAYMENT_EXISTS", "This invoice already has a memo payment, so it cannot be registered");
    if (store.find(invoice.id)) throw new ContractError("ALREADY_REGISTERED", "This invoice is already registered in the contract");
    store.insertSubmitting({
      invoiceId: invoice.id, contractInvoiceId: wanted.contractInvoiceId, contractId: config.contractId, asset: wanted.asset,
      amount: wanted.amount, txHash: checked.hash, submitExpiresAt: checked.expiresAt, registeredBy: userId, now: new Date().toISOString(),
    });
  });
  reserve.immediate();
  try {
    await client.send(checked);
  } catch (error) {
    if (error instanceof ContractError && error.definite) store.releaseSubmitting(invoice.id, checked.hash);
    throw error;
  }
}

module.exports = { sync, find, requireNotInContract, submitRegistration, openMemoPayment: (invoiceId) => openMemoPayment.get(invoiceId) };
