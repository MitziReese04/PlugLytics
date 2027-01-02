// The CSV file of a contract report. The file that the admin downloads is exactly the text that
// we hash, so it must always be the same for the same data: fixed order, fixed line ends, and
// no time of making it. It holds only public data: never a name or one of our invoice numbers.
const crypto = require("crypto");

const LABEL = "TESTNET - no real money";
const DEMO_LABEL = "DEMO - WRONG RECORDS ON PURPOSE - NOT A REAL REPORT";
const COLUMNS = ["label", "date_utc", "result", "type", "invoice_id", "what_is_different", "our_amount", "our_currency", "contract_amount", "contract_currency",
  "our_wallet", "contract_wallet", "time_utc", "ledger", "transaction", "link", "note"];

const many = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const headline = (differences) => (differences ? `${many(differences, "difference")} found` : "Everything matches");
const txLink = (hash) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

function cell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // Never start a formula in a spreadsheet.
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function reportCsv(report, { contractId, demo = false }) {
  const label = demo ? DEMO_LABEL : LABEL;
  const summary = [label, report.date, "summary", "", "", headline(report.differences), "", "", "", "", "", "", "", "", "", "",
    `${many(report.payments, "payment")} and ${many(report.refunds, "refund")} in the contract on this day. Contract ${contractId}`];
  const lines = report.lines.map((item) => [label, report.date, item.result, item.kind, item.contractInvoiceId, item.detail, item.ourAmount, item.ourAsset, item.contractAmount, item.contractAsset,
    item.ourWallet, item.contractWallet, item.time, item.ledger, item.txHash, item.txHash && txLink(item.txHash), item.note]);
  return `${[COLUMNS, summary, ...lines].map((row) => row.map(cell).join(",")).join("\n")}\n`;
}

const hashOf = (csv) => crypto.createHash("sha256").update(csv, "utf8").digest("hex");

module.exports = { LABEL, DEMO_LABEL, headline, reportCsv, hashOf };
