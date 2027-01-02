const express = require("express");
const { z } = require("zod");
const { authenticate, authorize } = require("../middleware/auth");
const { sendSuccess, sendError } = require("../utils/envelope");
const { loadContractConfig } = require("../contract/config");
const { createContractClient } = require("../contract/client");
const { sendContractError } = require("../contract/httpErrors");
const reports = require("../contract/reports");

// Daily reports of the tuition contract, for admins only. The memo reports have their own
// routes (settlements.js). Approving a report's hash works like registering an invoice: this
// server prepares the transaction, the admin signs it in their own wallet, and we check and send it.
const router = express.Router();
router.use(authenticate, authorize("admin"));

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD");
const runSchema = z.object({ date: dateSchema }).strict();
const prepareSchema = z.object({ walletAddress: z.string().regex(/^G[A-Z2-7]{55}$/, "must be a Stellar public address") }).strict();
const submitSchema = z.object({ signedTransaction: z.string().min(1).max(20000) }).strict();
const hashSchema = z.string().regex(/^[0-9a-f]{64}$/).optional();

const handle = (run) => async (req, res, next) => {
  try {
    return await run(req, res);
  } catch (error) {
    if (error instanceof reports.ReconcileError) return sendError(res, error.status, error.code, error.message);
    return sendContractError(res, error) || next(error);
  }
};
const withReport = (run) => handle((req, res) => {
  const id = Number(req.params.id);
  const report = Number.isInteger(id) && id > 0 ? reports.findReport(id) : undefined;
  if (!report) return sendError(res, 404, "REPORT_NOT_FOUND", "No contract report has that ID");
  return run(req, res, report);
});
const invalid = (res, parsed) => sendError(res, 400, "VALIDATION_ERROR", "Invalid request", parsed.error.flatten());

router.get("/", handle((req, res) => {
  const problem = reports.serverProblem();
  return sendSuccess(res, reports.listDays(), { extra: { problem: problem && { code: problem.code, message: problem.message }, lastFinishedDay: reports.yesterday() } });
}));

// Every hash that the contract has for a day, to check a file with.
router.get("/hashes", handle(async (req, res) => {
  const date = dateSchema.safeParse(req.query.date);
  if (!date.success) return invalid(res, date);
  const client = await createContractClient(loadContractConfig());
  return sendSuccess(res, await client.getReportHashes(date.data));
}));

router.post("/run", handle(async (req, res) => {
  const parsed = runSchema.safeParse(req.body || {});
  if (!parsed.success) return invalid(res, parsed);
  const [answer] = await reports.makeReports({ dates: [parsed.data.date], madeBy: "dashboard" });
  if (answer.problem) return sendError(res, answer.problem.code === "STELLAR_UNAVAILABLE" ? 502 : 409, answer.problem.code, answer.problem.message);
  const { csv, ...report } = reports.findReport(answer.id);
  return sendSuccess(res, { ...report, isNew: answer.isNew });
}));

router.get("/:id", withReport((req, res, { csv, ...report }) => sendSuccess(res, report)));

// Exactly the text that was hashed.
router.get("/:id/report.csv", withReport((req, res, report) => {
  const demo = reports.serverProblem()?.code === "DEMO_DATABASE" ? "DEMO-" : "";
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="${demo}contract-report-${report.date}-v${report.version}.csv"`);
  return res.send(Buffer.from(report.csv, "utf8"));
}));

router.post("/:id/prepare", withReport(async (req, res, report) => {
  const parsed = prepareSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  reports.requireApprovable(report);
  const config = loadContractConfig();
  if (parsed.data.walletAddress !== config.admin) {
    return sendError(res, 409, "WRONG_ADMIN_WALLET", "This wallet is not the contract's admin wallet, so it cannot approve a report. Switch to the admin wallet, then try again.", { adminWallet: config.admin });
  }
  const prepared = await (await createContractClient(config)).prepareAnchor(report);
  return sendSuccess(res, { ...prepared, date: report.date, reportHash: report.hash, walletAddress: config.admin, networkPassphrase: config.networkPassphrase });
}));

router.post("/:id/submit", withReport(async (req, res, report) => {
  const parsed = submitSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  reports.requireApprovable(report);
  const client = await createContractClient(loadContractConfig());
  const checked = client.checkAnchor(parsed.data.signedTransaction, report);
  reports.approvalSent(report, checked.hash, req.user.id);
  await client.send(checked);
  return sendSuccess(res, { transactionHash: checked.hash }, {}, 202);
}));

// Is the hash in the contract? With ?transaction=<hash> it also tells whether that one failed.
router.get("/:id/anchor", withReport(async (req, res, report) => {
  const hash = hashSchema.safeParse(req.query.transaction);
  if (!hash.success) return sendError(res, 400, "VALIDATION_ERROR", "transaction must be a transaction hash");
  const client = await createContractClient(loadContractConfig());
  const state = await reports.checkAnchor(report, { client, transaction: hash.data });
  const transactionStatus = hash.data && !state.anchor ? (await client.getResult(hash.data)).status : null;
  return sendSuccess(res, { ...state, transactionStatus });
}));

module.exports = router;
