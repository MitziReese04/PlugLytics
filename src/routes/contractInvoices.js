const express = require("express");
const { z } = require("zod");
const db = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { sendSuccess, sendError } = require("../utils/envelope");
const { loadPaymentPolicy, checkAmountLimits } = require("../paymentPolicy");
const { RateUnavailableError } = require("../stellarQuotes");
const { loadContractConfig, ContractConfigError } = require("../contract/config");
const { ContractError, createContractClient } = require("../contract/client");
const { contractInvoiceId } = require("../contract/invoiceId");
const { contractAmount } = require("../contract/rate");
const service = require("../contract/service");
const { settleExpiredRequests } = require("./payments");

// Admin: register an invoice in the tuition contract. The admin signs in their own wallet.
// This server only prepares the transaction, checks what was signed, and sends it.
const router = express.Router();
router.use(authenticate, authorize("admin"));

const assetSchema = z.enum(["XLM", "USDC"]);
const prepareSchema = z.object({ asset: assetSchema, walletAddress: z.string().regex(/^G[A-Z2-7]{55}$/, "must be a Stellar public address") }).strict();
const submitSchema = z.object({ asset: assetSchema, signedTransaction: z.string().min(1).max(20000) }).strict();
const hashSchema = z.string().regex(/^[0-9a-f]{64}$/).optional();

const findInvoice = db.prepare(`
  SELECT i.id, i.student_id, i.term_id, i.issued_at, i.currency,
         ROUND(i.final_amount - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id), 0), 2) AS outstanding
  FROM invoices i WHERE i.id = ?
`);

const HTTP_STATUS = { CONTRACT_UNAVAILABLE: 502, NETWORK_BUSY: 503, NOT_ACCEPTED: 502, WRONG_TRANSACTION: 422, WRONG_WALLET: 422 };

// Every route: turns known problems into clear answers.
const handle = (run) => async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const invoice = Number.isInteger(id) && id > 0 ? findInvoice.get(id) : undefined;
    if (!invoice) return sendError(res, 404, "INVOICE_NOT_FOUND", "No invoice has that ID");
    return await run(req, res, invoice, loadContractConfig());
  } catch (error) {
    if (error instanceof ContractError) return sendError(res, HTTP_STATUS[error.code] || 409, error.code, error.message);
    if (error instanceof ContractConfigError) return sendError(res, 503, "CONTRACT_NOT_CONFIGURED", "Contract payments are not set up on this server");
    if (error instanceof RateUnavailableError) return sendError(res, 422, "RATE_UNAVAILABLE", error.message);
    if (error.problems) return sendError(res, 503, "PAYMENT_POLICY_INVALID", "The payment policy settings on this server are invalid", { problems: error.problems });
    return next(error);
  }
};

// The exact registration this invoice needs right now. The browser never decides the amount.
function wantedRegistration(invoice, asset, config) {
  const memo = service.openMemoPayment(invoice.id);
  if (memo) {
    throw new ContractError("MEMO_PAYMENT_EXISTS", memo.status === "completed"
      ? "This invoice was already paid with a memo payment"
      : "The student has an open memo payment for this invoice. Cancel it, or wait until it expires, then try again.");
  }
  if (invoice.outstanding <= 0) throw new ContractError("INVOICE_NOTHING_DUE", "This invoice has nothing left to pay");
  const policy = loadPaymentPolicy();
  const { amount, rate } = contractAmount({ balanceDue: invoice.outstanding, currency: invoice.currency, asset, policy });
  const outOfRange = checkAmountLimits(policy, asset, amount);
  if (outOfRange) throw new ContractError("AMOUNT_OUT_OF_RANGE", outOfRange);
  return { contractInvoiceId: contractInvoiceId(invoice, config), asset, amount, rate };
}

async function requireNotRegistered(invoice) {
  try {
    await service.requireNotInContract(invoice.id);
  } catch (error) {
    if (error.code !== "INVOICE_IN_CONTRACT") throw error;
    throw new ContractError("ALREADY_REGISTERED", service.find(invoice.id).status === "submitting"
      ? "This invoice is being registered right now. Wait a moment, then check it again."
      : "This invoice is already registered in the contract");
  }
}

router.post("/:id/prepare", handle(async (req, res, invoice, config) => {
  const parsed = prepareSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "VALIDATION_ERROR", "Invalid registration", parsed.error.flatten());
  if (parsed.data.walletAddress !== config.admin) {
    return sendError(res, 409, "WRONG_ADMIN_WALLET",
      "This wallet is not the contract's admin wallet, so it cannot register invoices. Switch to the admin wallet, then try again.", { adminWallet: config.admin });
  }
  await requireNotRegistered(invoice);
  await settleExpiredRequests(invoice.id);
  const wanted = wantedRegistration(invoice, parsed.data.asset, config);
  const prepared = await createContractClient(config).prepareRegistration(wanted);
  return sendSuccess(res, {
    ...wanted, ...prepared, invoiceId: invoice.id, invoiceAmount: invoice.outstanding.toFixed(2), invoiceCurrency: invoice.currency,
    walletAddress: config.admin, networkPassphrase: config.networkPassphrase,
  });
}));

router.post("/:id/submit", handle(async (req, res, invoice, config) => {
  const parsed = submitSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "VALIDATION_ERROR", "Invalid registration", parsed.error.flatten());
  await requireNotRegistered(invoice);
  await settleExpiredRequests(invoice.id);
  // Read again: the invoice may have changed while we waited for the answers above.
  const current = findInvoice.get(invoice.id);
  const wanted = wantedRegistration(current, parsed.data.asset, config);
  const client = createContractClient(config);
  const checked = client.checkRegistration(parsed.data.signedTransaction, wanted);
  await service.submitRegistration({ invoice: current, wanted, checked, userId: req.user.id, client, config });
  return sendSuccess(res, { ...service.find(invoice.id), transactionHash: checked.hash }, {}, 202);
}));

// The current state, straight from the contract. With ?transaction=<hash> it also tells
// whether that transaction failed. On Vercel, another copy of the site may have sent it.
router.get("/:id", handle(async (req, res, invoice, config) => {
  const hash = hashSchema.safeParse(req.query.transaction);
  if (!hash.success) return sendError(res, 400, "VALIDATION_ERROR", "transaction must be a transaction hash");
  const { available } = await service.sync([invoice]);
  if (!available) throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar Testnet could not be reached. Try again in a moment.");
  const contract = service.find(invoice.id);
  const transaction = hash.data && contract.status !== "registered" && contract.status !== "paid"
    ? (await createContractClient(config).getResult(hash.data)).status : null;
  return sendSuccess(res, { ...contract, transactionStatus: transaction });
}));

module.exports = router;
