// Shows how the contract reports find mistakes, in a separate demo database with wrong records.
//
//   npm run demo:reports
//
// It makes data/report-demo.db from scratch, and starts the website with it on port 3001. Your
// own database is not opened, Stellar is not asked, and nothing can be paid or approved there.
// The "contract" side is a small sample of our team's real Testnet payments, so the links work.
const fs = require("fs");
const path = require("path");

const [mode, givenPath] = process.argv.slice(2);
const target = mode === "build" && givenPath ? path.resolve(givenPath) : path.join(__dirname, "../data/report-demo.db");
const PORT = Number(process.env.DEMO_PORT) || 3001;

for (const end of ["", "-wal", "-shm"]) fs.rmSync(`${target}${end}`, { force: true });
fs.copyFileSync(path.join(__dirname, "../data/pluglytics.db"), target);
process.env.DATABASE_PATH = target;

const db = require("../src/db");
const store = require("../src/contract/store");
const { compareDay } = require("../src/contract/compare");
const reports = require("../src/contract/reports");
const { toStroops, fromStroops } = require("../src/stellarHorizon");

const contractId = reports.contractIdOf({});
const US = "GAYXRELVPK2NJEMXVU7H2HEWESZFHZJNS2TWPUJ7GN2RDDEBDADXIEQH"; // Our own test wallet.
const PHONE = "GDCBTMDDYMTOJWZG4NOTYNI2KXVVKK4B3IQF5KXOA6RTL4Q7MOCDAZK4"; // Our phone test.
const SAMPLE = [
  ["payment", "PL-SU7W6G7B", US, "XLM", "5.0000000", 6387086, "2026-12-22T17:04:47.000Z", "d2ff985e659ec39ea6ac54ec418987a4633ec0dd583a2481523dffa4d28b4c9c"],
  ["refund", "PL-SU7W6G7B", US, "XLM", "1.0000000", 6387090, "2026-12-22T17:05:07.000Z", "333459c42bf8968db8d25a9e999f502b54eceaa5c2e30c6bf3dc0abffc189532"],
  ["payment", "PL-WZTZMYQA", US, "USDC", "5.0000000", 6491541, "2026-12-28T18:09:26.000Z", "32132e45e5011dbc6a8200ac61739d9c6dbcd0bf77be4068f8885c35ec01762e"],
  ["payment", "PL-ZDBHNRE6", US, "XLM", "12.5000000", 6491543, "2026-12-28T18:09:36.000Z", "ab05b7863e6e93dcec38e490dcb611f1ed80d0df6163a81daa57662e078b0341"],
  ["payment", "PL-6UVZ9RUK", US, "XLM", "12.5000000", 6491727, "2026-12-28T18:24:56.000Z", "491d5568563685da7ace94fa301214c82cb14be6e5b08407d25e327d70a110a4"],
  ["payment", "PL-4RS34EHP", US, "USDC", "5.0000000", 6491728, "2026-12-28T18:25:01.000Z", "56c6a88c028bcf6a48d3aff7ddf44d856f803dc8e47cbf1c7345501609d2c82a"],
  ["payment", "PL-V8PBYTGJ", US, "XLM", "12.5000000", 6491730, "2026-12-28T18:25:11.000Z", "a3a7e1b972704eadea7facb28af2863f89cdb99586914ad04e40cd15b489ea58"],
  ["payment", "PL-ETFGWM4W", PHONE, "USDC", "5.0000000", 6532284, "2026-12-31T02:44:42.000Z", "c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe"],
];
const network = SAMPLE.map(([kind, contractInvoiceId, payer, asset, amount, ledger, time, txHash]) => (
  { id: `${String(BigInt(ledger) << 32n).padStart(19, "0")}-0000000001`, kind, contractInvoiceId, payer, asset, amount, ledger, time, txHash }));
const totalOf = (kind, id) => fromStroops(network.filter((event) => event.kind === kind && event.contractInvoiceId === id).reduce((sum, event) => sum + toStroops(event.amount), 0n));
const states = [...new Set(network.map((event) => event.contractInvoiceId))].map((id) => ({
  contractInvoiceId: id, asset: network.find((event) => event.contractInvoiceId === id).asset, amount: totalOf("payment", id), amountPaid: totalOf("payment", id), amountRefunded: totalOf("refund", id),
  registeredAt: "2026-12-22T00:00:00.000Z", ledger: 6540000,
}));

// Our records, with one mistake of every kind.
const record = (invoice, changes = {}) => ({ ...network.find((event) => event.contractInvoiceId === invoice && event.kind === (changes.kind || "payment")), ...changes });
const records = [
  record("PL-SU7W6G7B"),
  record("PL-SU7W6G7B", { kind: "refund", amount: "2.0000000" }), // Wrong refund.
  record("PL-WZTZMYQA"), record("PL-WZTZMYQA", { id: "demo-duplicate" }), // Duplicate.
  // PL-ZDBHNRE6 is missing.
  record("PL-6UVZ9RUK", { amount: "1.2500000" }), // Wrong amount.
  record("PL-4RS34EHP", { asset: "XLM" }), // Wrong currency.
  record("PL-V8PBYTGJ"),
  record("PL-V8PBYTGJ", { id: "demo-extra", contractInvoiceId: "PL-DEMEXTRA", txHash: "de".repeat(32), time: "2026-12-28T19:00:00.000Z" }), // Extra: this transaction does not exist.
  record("PL-ETFGWM4W"),
];

store.recordEvents({
  contractId, cursor: `${String(BigInt(6540000) << 32n).padStart(19, "0")}-0000000000`,
  events: records.filter((item) => item.kind === "payment").map((item) => ({ ...item, paidAt: item.time })),
  refunds: records.filter((item) => item.kind === "refund").map((item) => ({ ...item, refundedAt: item.time })),
});
store.restartRecords(contractId, "2026-12-20T00:00:00.000Z");
db.prepare("INSERT INTO contract_demo VALUES (1)").run();

const ours = { saved: store.savedRecords(contractId), confirmed: [], invoices: [], since: store.recordsSince(contractId) };
for (const date of ["2026-12-22", "2026-12-28", "2026-12-31"]) {
  reports.saveReport(compareDay({ date, network, states, windowStart: Date.parse("2026-12-20T00:00:00.000Z"), ...ours }), { contractId, demo: true, madeBy: "demo" });
}
db.prepare("INSERT INTO contract_report_problems VALUES (?, '2026-12-30', 'STELLAR_UNAVAILABLE', 'Stellar did not answer, so nothing was compared. Please try again later.', '2026-12-31T00:10:00.000Z')").run(contractId);

for (const day of reports.listDays()) console.log(`${day.date}: ${day.report ? day.report.headline : `cannot be made. ${day.problem.message}`}`);
if (mode === "build") {
  db.close();
} else {
  require("../src/app").listen(PORT, () => console.log(`\nDEMO with wrong records: http://localhost:${PORT}/public/dashboard.html\nSign in as an admin, then scroll to "Contract reports". Press Ctrl+C to stop.`));
}
