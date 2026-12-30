const express = require("express");
const { z } = require("zod");
const db = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { sendSuccess, sendError } = require("../utils/envelope");
const { loadContractConfig } = require("../contract/config");
const { ContractError, createContractClient } = require("../contract/client");
const { sendContractError } = require("../contract/httpErrors");
const { toStroops, fromStroops } = require("../stellarHorizon");
const { preparedProof, isPrepared } = require("../contract/proof");
const service = require("../contract/service");
const { checkDuringVisit } = require("../contract/watcher");

// Student: pay an own invoice through the tuition contract, from the student's own wallet.
// This server prepares the payment, checks what was signed, and sends it. An invoice counts
// as paid only when the contract says so, never because the browser says so.
const router = express.Router();
router.use(authenticate, authorize("student"));

const walletSchema = z.object({ walletAddress: z.string().regex(/^G[A-Z2-7]{55}$/, "must be a Stellar public address") }).strict();
const signedSchema = z.object({ signedTransaction: z.string().min(1).max(20000), preparedProof: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const hashSchema = z.string().regex(/^[0-9a-f]{64}$/).optional();

const findOwnInvoice = db.prepare(`
  SELECT i.id, i.student_id, i.term_id, i.issued_at FROM invoices i
  JOIN students s ON s.id = i.student_id WHERE i.id = ? AND s.user_id = ?
`);

// Someone else's invoice looks the same as a missing one, so its existence is not revealed.
const handle = (run) => async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const invoice = Number.isInteger(id) && id > 0 ? findOwnInvoice.get(id, req.user.id) : undefined;
    if (!invoice) return sendError(res, 404, "INVOICE_NOT_FOUND", "No invoice with that ID was found for your account");
    const config = loadContractConfig();
    return await run(req, res, invoice, { config, client: await createContractClient(config) });
  } catch (error) {
    return sendContractError(res, error) || next(error);
  }
};

const parse = (schema, req) => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new ContractError("VALIDATION_ERROR", "Invalid payment request");
  return parsed.data;
};

const proofFor = (action, hash, req, invoice) => ({ action, hash, invoiceId: invoice.id, userId: req.user.id });

// The checks in client.js look at the action, the network, the wallet and its signature. This
// one makes sure that nothing else was changed either, such as the fee.
function requirePrepared(action, checked, proof, { req, invoice, config }) {
  if (!isPrepared(proof, proofFor(action, checked.hash, req, invoice), config)) {
    throw new ContractError("WRONG_TRANSACTION", "The wallet did not sign exactly the transaction that we prepared, so nothing was sent. Please try again.");
  }
}

// What is left to pay right now, straight from the contract.
async function remainingPayment(invoice) {
  const { available } = await service.sync([invoice]);
  if (!available) throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar Testnet could not be reached. Try again in a moment.");
  const contract = service.find(invoice.id);
  if (contract.status === "paid") throw new ContractError("ALREADY_PAID", "This invoice is already paid");
  if (contract.status !== "registered") throw new ContractError("NOT_REGISTERED", "The school has not opened this invoice for contract payments yet");
  return {
    contractInvoiceId: contract.contractInvoiceId, asset: contract.asset,
    amount: fromStroops(toStroops(contract.amount) - toStroops(contract.amountPaid)),
  };
}

router.post("/:id/prepare", handle(async (req, res, invoice, { config, client }) => {
  const { walletAddress } = parse(walletSchema, req);
  const payment = await remainingPayment(invoice);
  const { hash, ...prepared } = await client.preparePayment({ ...payment, payer: walletAddress });
  return sendSuccess(res, { ...payment, ...prepared, preparedProof: preparedProof(proofFor("pay", hash, req, invoice), config), invoiceId: invoice.id, walletAddress, networkPassphrase: config.networkPassphrase });
}));

router.post("/:id/submit", handle(async (req, res, invoice, { config, client }) => {
  const { signedTransaction, preparedProof: proof } = parse(signedSchema, req);
  const checked = client.checkPayment(signedTransaction, await remainingPayment(invoice));
  requirePrepared("pay", checked, proof, { req, invoice, config });
  await client.send(checked);
  return sendSuccess(res, { transactionHash: checked.hash, expiresAt: checked.expiresAt }, {}, 202);
}));

// The wallet's one-time permission to hold USDC.
router.post("/:id/allow-usdc/prepare", handle(async (req, res, invoice, { config, client }) => {
  const { walletAddress } = parse(walletSchema, req);
  const { hash, ...prepared } = await client.prepareUsdcPermission(walletAddress);
  return sendSuccess(res, { ...prepared, preparedProof: preparedProof(proofFor("allow-usdc", hash, req, invoice), config), walletAddress });
}));

router.post("/:id/allow-usdc/submit", handle(async (req, res, invoice, { config, client }) => {
  const { signedTransaction, preparedProof: proof } = parse(signedSchema, req);
  const checked = client.checkUsdcPermission(signedTransaction);
  requirePrepared("allow-usdc", checked, proof, { req, invoice, config });
  await client.send(checked);
  return sendSuccess(res, { transactionHash: checked.hash, expiresAt: checked.expiresAt }, {}, 202);
}));

// The current state, straight from the contract, and the result of one transaction.
router.get("/:id", handle(async (req, res, invoice, { client }) => {
  const hash = hashSchema.safeParse(req.query.transaction);
  if (!hash.success) return sendError(res, 400, "VALIDATION_ERROR", "transaction must be a transaction hash");
  const result = hash.data ? await client.getResult(hash.data) : null;
  const { available } = await service.sync([invoice]);
  if (!available) throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar Testnet could not be reached. Try again in a moment.");
  await checkDuringVisit([invoice.id]);
  return sendSuccess(res, { ...service.find(invoice.id), transactionStatus: result && result.status, networkTime: result && new Date(result.networkTime).toISOString() });
}));

module.exports = router;
