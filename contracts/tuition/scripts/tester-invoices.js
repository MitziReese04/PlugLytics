// Registers one invoice for each of the 30 testers (student2@ to student31@) on Testnet,
// 12.5 XLM each, so the admin does not have to approve them one by one.
// Run in contracts/tuition:
//   node scripts/tester-invoices.js        shows the list, the fee and the wallet balance, sends nothing
//   node scripts/tester-invoices.js send   registers them
// Safe to run again: it asks the contract first, and skips what is already registered.
//
// Our repository is public, so the link between an invoice number and its PL- ID is never
// saved in it. The two known IDs for the safety check are in /private, which Git ignores.
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { NETWORK, WALLETS, XLM, stellar, publicKey, balanceOf, rpc, invoke, main } = require("./lib");
const { loadContractConfig } = require("../../../src/contract/config");
const { createContractClient } = require("../../../src/contract/client");
const { contractInvoiceId } = require("../../../src/contract/invoiceId");
const { contractAmount } = require("../../../src/contract/rate");
const { loadPaymentPolicy } = require("../../../src/paymentPolicy");
const { toStroops } = require("../../../src/stellarHorizon");

const ROOT = path.join(__dirname, "../../..");
const DEMO_DATABASE = path.join(ROOT, "data/pluglytics.db"); // The live website starts from this one.
const CHECK_FILE = path.join(ROOT, "private/contract-id-check.json"); // { "2006": "PL-...", "2007": "PL-..." }
const CHECKED_INVOICES = [2006, 2007];
const FIRST_TESTER = 2;
const LAST_TESTER = 31;
const AMOUNT = "12.5000000";
const MAX_TOTAL = 5; // The most we agree to pay for all of them, in test XLM.

function openDemoDatabase() {
  return new Database(fs.readFileSync(DEMO_DATABASE)); // A copy in memory, so the file never changes.
}

const FACTS = `i.id, i.student_id, i.term_id, i.issued_at, i.currency,
  ROUND(i.final_amount - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id), 0), 2) AS outstanding`;

// The first small invoice of every tester.
function testerInvoices(db) {
  const find = db.prepare(`
    SELECT ${FACTS} FROM invoices i JOIN students s ON s.id = i.student_id JOIN users u ON u.id = s.user_id
    WHERE u.email = ? AND i.final_amount = 5 ORDER BY i.id LIMIT 1`);
  return Array.from({ length: LAST_TESTER - FIRST_TESTER + 1 }, (_, index) => {
    const account = `student${FIRST_TESTER + index}@`;
    const invoice = find.get(`${account}pluglytics.local`);
    const expected = 2008 + index * 2;
    if (!invoice || invoice.id !== expected) throw new Error(`STOPPED: expected invoice #${expected} for ${account}. Nothing was sent.`);
    return { ...invoice, account };
  });
}

// Stops when the private code in .env is not the one that the website uses.
function checkKnownIds(db, config, known) {
  for (const id of CHECKED_INVOICES) {
    const invoice = db.prepare(`SELECT ${FACTS} FROM invoices i WHERE i.id = ?`).get(id);
    if (!known[id] || !invoice || contractInvoiceId(invoice, config) !== known[id]) {
      throw new Error(`STOPPED: the calculated ID of invoice #${id} is not the expected one. CONTRACT_INVOICE_SECRET may be wrong. Nothing was sent.`);
    }
  }
}

// What to register. Sorted by PL- ID: in the order of the invoice numbers, everybody could
// see on the blockchain which ID belongs to which invoice.
function planRegistrations(db, config, policy) {
  return testerInvoices(db).map((invoice) => {
    const { amount } = contractAmount({ balanceDue: invoice.outstanding, currency: invoice.currency, asset: "XLM", policy });
    if (amount !== AMOUNT) throw new Error(`STOPPED: invoice #${invoice.id} would cost ${amount} XLM, not ${AMOUNT}. Nothing was sent.`);
    return { number: invoice.id, account: invoice.account, id: contractInvoiceId(invoice, config), amount };
  }).sort((a, b) => (a.id < b.id ? -1 : 1));
}

// Splits the plan by what the contract answers.
function splitByContract(plan, answers) {
  const found = new Map(answers.map((answer) => [answer.contractInvoiceId, answer]));
  for (const item of plan) {
    const answer = found.get(item.id);
    if (answer && (answer.asset !== "XLM" || answer.amount !== item.amount)) {
      throw new Error(`STOPPED: ${item.id} is already in the contract with another price (${answer.amount} ${answer.asset}). Nothing was sent.`);
    }
  }
  return { registered: plan.filter((item) => found.has(item.id)), missing: plan.filter((item) => !found.has(item.id)) };
}

function requireAffordable(total, balance) {
  if (total > MAX_TOTAL) throw new Error(`STOPPED: ${total.toFixed(4)} is more than ${MAX_TOTAL} test XLM. Nothing was sent.`);
  if (total + 20 > balance) throw new Error("STOPPED: the admin wallet does not have enough test XLM. Nothing was sent.");
}

async function run() {
  require("dotenv").config({ path: path.join(ROOT, ".env"), quiet: true });
  const config = loadContractConfig();
  if (!fs.existsSync(CHECK_FILE)) throw new Error("STOPPED: private/contract-id-check.json is missing, so the IDs cannot be checked. Nothing was sent.");
  const db = openDemoDatabase();
  checkKnownIds(db, config, JSON.parse(fs.readFileSync(CHECK_FILE, "utf8")));
  console.log("Safety check passed: the IDs of #2006 and #2007 are correct.\n");
  const plan = planRegistrations(db, config, loadPaymentPolicy());

  const admin = await publicKey(WALLETS.admin);
  if (admin !== config.admin) throw new Error("STOPPED: the saved wallet is not the contract's admin. Nothing was sent.");
  const client = await createContractClient(config);
  const askContract = async () => splitByContract(plan, await client.getInvoices(plan.map((item) => item.id)));
  const { registered, missing } = await askContract();

  for (const item of [...plan].sort((a, b) => a.number - b.number)) {
    console.log(`#${item.number}  ${item.account.padEnd(10)}  ${item.id}  ${Number(item.amount)} XLM  ${registered.includes(item) ? "already registered" : "to register"}`);
  }
  console.log(`\nAlready registered: ${registered.length} of ${plan.length}. To register: ${missing.length}.`);
  if (missing.length === 0) return;

  const call = (item) => ["register_invoice", "--invoice_id", item.id, "--asset", config.assets.XLM, "--amount_due", toStroops(item.amount)];
  const { stdout: xdr } = await stellar("contract", "invoke", "--id", config.contractId, "--source-account", WALLETS.admin,
    ...NETWORK, "--build-only", "--", ...call(missing[0]).map(String));
  const simulation = await rpc("simulateTransaction", { transaction: xdr });
  if (simulation.error) throw new Error(`Registering would fail:\n${simulation.error}`);
  const each = Number(simulation.minResourceFee) / Number(XLM);
  const total = each * missing.length;
  const balance = await balanceOf(admin);
  console.log(`Fee: up to ${each.toFixed(4)} each, ${total.toFixed(4)} test XLM in total. The limit is ${MAX_TOTAL}.`);
  console.log(`The admin wallet has ${balance.toFixed(2)} test XLM.`);
  requireAffordable(total, balance);
  if (process.argv[2] !== "send") return console.log("\nNothing was sent. Add \"send\" to register them.");

  let spent = 0;
  try {
    for (const [index, item] of missing.entries()) {
      const { fee } = await invoke(`${index + 1} of ${missing.length}, ${item.id}`, MAX_TOTAL - spent, config.contractId, WALLETS.admin, ...call(item));
      spent += Number(fee);
    }
  } finally {
    // Also after a problem: the contract's own answer is what counts.
    const after = await askContract();
    console.log(`\nSpent ${spent.toFixed(4)} test XLM. The contract now has ${after.registered.length} of ${plan.length} tester invoices.`);
    if (after.missing.length) console.log("Run this again to register the rest.");
  }
}

if (require.main === module) main(run);

module.exports = { openDemoDatabase, testerInvoices, checkKnownIds, planRegistrations, splitByContract, requireAffordable };
