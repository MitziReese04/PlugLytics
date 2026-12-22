// Checks everything on Testnet, then writes docs/week1-evidence.md.
// If any check fails, nothing is written. Run in contracts/tuition: node scripts/evidence.js
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { NETWORK, WALLETS, XLM, run, stellar, read, confirm, requireState, main } = require("./lib");
const { expiries } = require("./expiry");

const OUTPUT = path.join(__dirname, "../../../docs/week1-evidence.md");
const EXPLORER = "https://stellar.expert/explorer/testnet";
const LABELS = { approve: "approve (treasury allows refunds up to 20 XLM, on the XLM token)" };
const short = (hash) => `[${hash.slice(0, 8)}...](${EXPLORER}/tx/${hash})`;
const check = (ok, message) => { if (!ok) throw new Error(`Check failed: ${message}`); };
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
const day = (date) => date.toISOString().slice(0, 16).replace("T", " ");

// Runs a few at a time, to be polite to the public servers.
async function each(items, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += 4) results.push(...await Promise.all(items.slice(i, i + 4).map(fn)));
  return results;
}

main(async () => {
  const state = requireState();
  const { contractId, assets, sampleInvoices } = state;
  check(sampleInvoices.length === 20 && sampleInvoices.every((invoice) => invoice.hash), "20 invoices are registered");
  check(new Set(sampleInvoices.map((invoice) => invoice.id)).size === 20, "every invoice ID is different");

  const transactions = await each(state.transactions, async (tx) => ({ ...tx, ...await confirm(tx.hash) }));
  const invoices = await each(sampleInvoices, async (invoice) => {
    const onChain = await read(contractId, WALLETS.admin, "get_invoice", "--invoice_id", invoice.id);
    check(onChain.asset === assets.XLM && onChain.amount_due === String(5n * XLM), `${invoice.id} is 5 XLM`);
    return { ...invoice, ...await confirm(invoice.hash) };
  });

  const demo = await read(contractId, WALLETS.admin, "get_invoice", "--invoice_id", state.demoInvoice);
  check(demo.paid === String(5n * XLM) && demo.refunded === String(XLM), "the first invoice was paid 5 and refunded 1 XLM");

  const wasmFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pluglytics-live-")), "live.wasm");
  await stellar("contract", "fetch", "--id", contractId, ...NETWORK, "--out-file", wasmFile);
  check(sha256(fs.readFileSync(wasmFile)) === state.wasmHash, "the live code is the code we built");

  const reportHash = sha256(fs.readFileSync(path.join(__dirname, "../../../docs/week1-sample-report.json")));
  const tests = await run("cargo", ["test", "--locked"]);
  const result = tests.stdout.match(/test result: ok\. (\d+) passed; (\d+) failed/);
  check(result && result[2] === "0", "all contract tests pass");
  const files = Object.create(null); // No built-in names, because one test file is called "constructor".
  for (const [, file] of tests.stdout.matchAll(/^test test::(\w+)::.* ok$/gm)) files[file] = (files[file] || 0) + 1;

  const [code, settings, ...invoiceExpiry] = await expiries(state);
  const firstInvoice = invoiceExpiry.reduce((a, b) => (a.ledger < b.ledger ? a : b));
  const payFee = transactions.find((tx) => tx.name === "pay").fee;

  const lines = [
    "# Week 1 evidence: tuition contract on Stellar Testnet", "",
    `Every item below was checked on Testnet by \`contracts/tuition/scripts/evidence.js\` on ${day(new Date())} UTC.`,
    "Testnet is erased a few times a year, so these links will stop working after the next reset.", "",
    "## Contract", "",
    "| Item | Value |", "| --- | --- |",
    `| Contract ID | [${contractId}](${EXPLORER}/contract/${contractId}) |`,
    `| WASM hash (fingerprint of the code) | \`${state.wasmHash}\` |`,
    `| Admin wallet | [${state.admin}](${EXPLORER}/account/${state.admin}) |`,
    `| Treasury wallet | [${state.treasury}](${EXPLORER}/account/${state.treasury}) |`,
    `| Student test wallet | [${state.student}](${EXPLORER}/account/${state.student}) |`,
    `| XLM token contract | \`${assets.XLM}\` |`,
    `| USDC token contract ([Circle Testnet issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses)) | \`${assets.USDC}\` |`, "",
    "## Test results", "",
    `\`cargo test\`: **${result[1]} passed, ${result[2]} failed.**`, "",
    "| Tests | Passed |", "| --- | --- |", ...Object.entries(files).map(([file, count]) => `| \`${file}\` | ${count} |`), "",
    "## Deployment and function calls", "",
    "| Step | Transaction | Date (UTC) | Fee (test XLM) |", "| --- | --- | --- | --- |",
    ...transactions.map((tx) => `| ${LABELS[tx.name] || tx.name} | ${short(tx.hash)} | ${day(new Date(tx.date))} | ${tx.fee} |`), "",
    `These calls used our own student test wallet and invoice \`${state.demoInvoice}\`: 5 XLM paid, 1 XLM refunded. They are not tester payments.`, "",
    `The report hash is the SHA-256 of [week1-sample-report.json](./week1-sample-report.json): \`${reportHash}\`.`, "",
    "Full transaction hashes:", "", ...transactions.map((tx) => `- ${tx.name}: \`${tx.hash}\``), "",
    "## 20 sample invoices (5 XLM each)", "",
    "| # | Invoice ID | Registration transaction |", "| --- | --- | --- |",
    ...invoices.map((invoice, index) => `| ${index + 1} | \`${invoice.id}\` | ${short(invoice.hash)} |`), "",
    "The full hashes are in [testnet.json](../contracts/tuition/testnet.json).", "",
    "## Storage that must be renewed", "",
    "| Data | Last ledger | Date (UTC, estimated from ledger speed) |", "| --- | --- | --- |",
    `| **Contract code** | ${code.ledger} | **${day(code.date)}** |`,
    `| Contract settings | ${settings.ledger} | ${day(settings.date)} |`,
    `| First sample invoice to expire | ${firstInvoice.ledger} | ${day(firstInvoice.date)} |`, "",
    `Check again at any time with \`node scripts/expiry.js\` in \`contracts/tuition\`.`, "",
    "## Fee for one tester payment", "",
    `The real \`pay\` call above cost **${payFee} test XLM**. The price changes with how full Testnet is.`, "",
  ];
  fs.writeFileSync(OUTPUT, lines.join("\n"));
  console.log(`All checks passed: ${transactions.length} steps, ${invoices.length} invoices, ${result[1]} tests. Saved docs/week1-evidence.md`);
});
