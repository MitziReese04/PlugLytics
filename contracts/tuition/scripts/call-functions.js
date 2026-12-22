// Calls register_invoice, pay, refund and anchor_report once each on Testnet.
// Run in contracts/tuition: node scripts/call-functions.js
// Safe to run again: steps that already succeeded are skipped.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { WALLETS, XLM, rpc, invoke, read, newInvoiceId, requireState, saveState, main } = require("./lib");

const REPORT_FILE = path.join(__dirname, "../../../docs/week1-sample-report.json");
const DAY_IN_LEDGERS = 17280;
// The most we agree to pay for each step, in test XLM.
const MAX_FEE = { register_invoice: 120, pay: 100, approve: 100, refund: 100, anchor_report: 150 };

main(async () => {
  const state = requireState();
  const { contractId, assets, treasury, student } = state;
  if (!state.demoInvoice) {
    state.demoInvoice = newInvoiceId();
    saveState(state);
  }
  const id = state.demoInvoice;

  async function step(fn, contract, wallet, ...args) {
    if (state.transactions.some((tx) => tx.name === fn)) return console.log(`${fn}: already done`);
    const { hash } = await invoke(fn, MAX_FEE[fn], contract, wallet, fn, ...args);
    state.transactions.push({ name: fn, hash });
    saveState(state);
  }

  await step("register_invoice", contractId, WALLETS.admin,
    "--invoice_id", id, "--asset", assets.XLM, "--amount_due", 5n * XLM);
  await step("pay", contractId, WALLETS.student,
    "--payer", student, "--invoice_id", id, "--asset", assets.XLM, "--amount", 5n * XLM);

  // The treasury signs once: the contract may return up to 20 XLM in the next 30 days.
  const { sequence } = await rpc("getLatestLedger");
  await step("approve", assets.XLM, WALLETS.treasury, "--from", treasury, "--spender", contractId,
    "--amount", 20n * XLM, "--live_until_ledger", sequence + 30 * DAY_IN_LEDGERS);
  await step("refund", contractId, WALLETS.admin, "--invoice_id", id, "--payer", student, "--amount", 1n * XLM);

  // A small report with real numbers from the contract. One line with no line break,
  // so its hash is the same on every computer.
  if (!fs.existsSync(REPORT_FILE)) {
    const invoice = await read(contractId, WALLETS.admin, "get_invoice", "--invoice_id", id);
    fs.writeFileSync(REPORT_FILE, JSON.stringify({
      date: new Date().toISOString().slice(0, 10),
      contract: contractId,
      invoices: [{ id, asset: "XLM", amountDue: invoice.amount_due, paid: invoice.paid, refunded: invoice.refunded }],
    }));
  }
  const report = fs.readFileSync(REPORT_FILE);
  const hash = crypto.createHash("sha256").update(report).digest("hex");
  const date = JSON.parse(report).date.replaceAll("-", "");
  await step("anchor_report", contractId, WALLETS.admin, "--date", date, "--hash", hash);

  const saved = await read(contractId, WALLETS.admin, "get_latest_report", "--date", date);
  if (saved.hash !== hash) throw new Error("The saved report hash does not match the file.");
  console.log(`Report hash matches the file: ${hash}`);
});
