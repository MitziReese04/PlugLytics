// Contract reports by hand. Reads Stellar Testnet and our own database. Never sends anything.
//
//   npm run contract-report -- status        shows since when our records are complete, and how
//                                            long each day can still get a report
//   npm run contract-report -- collect       saves every payment and refund that Stellar still has
//   npm run contract-report                  makes the report of every finished day that has none
//   npm run contract-report -- 2026-12-31    makes the report of these days again
//   npm run contract-report -- file 2026-12-31 report.csv   saves the CSV file of a day
const fs = require("fs");
const reports = require("../src/contract/reports");
const store = require("../src/contract/store");
const { loadContractConfig } = require("../src/contract/config");
const { createContractClient } = require("../src/contract/client");
const { createWatcher } = require("../src/contract/watcher");

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const both = (time) => {
  const local = new Date(time).toLocaleString("en-US", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
  return `${new Date(time).toISOString().slice(0, 16).replace("T", " ")} UTC (${local} in the Philippines)`;
};

async function status({ contractId }, client) {
  const since = store.recordsSince(contractId);
  if (!since) {
    console.log("This database never read the contract yet. Run: npm run contract-report -- collect");
    return;
  }
  const saved = store.savedRecords(contractId);
  const { oldest, newest, oldestTime, newestTime } = await client.getLedgers();
  const position = store.position(contractId);
  const readTo = Number(BigInt(position.split("-")[0]) >> 32n);
  console.log(`Payments are complete since ${both(since.payments)}`);
  console.log(`Refunds are complete since  ${both(since.refunds)}`);
  console.log(`Saved: ${saved.filter((item) => item.kind === "payment").length} payments, ${saved.filter((item) => item.kind === "refund").length} refunds`);
  if (readTo < oldest) {
    console.log("TOO LATE for the missed days: Stellar already deleted events that this database did not read.");
  } else {
    const keeps = newestTime - oldestTime;
    const readToTime = await client.getLedgerTime(Math.min(Math.max(readTo, oldest + 10), newest - 10));
    console.log(`Last read: ${both(readToTime)}`);
    console.log(`Run "collect" again before ${both(readToTime + keeps - 3600000)}. After that, days are lost.`);
  }
  console.log("\nDays:");
  for (const day of reports.listDays()) {
    const until = Date.parse(`${day.date}T00:00:00Z`) + newestTime - oldestTime - 3600000;
    const canStill = day.problem && day.problem.code !== "RECORDS_START_LATER" && until > Date.now() ? ` Last safe time: ${both(until)}` : "";
    console.log(`  ${day.date}  ${day.report ? `${day.report.headline} (version ${day.report.version}, hash ${day.report.hash})` : day.problem.message}${canStill}`);
  }
}

async function main() {
  const [first, ...rest] = process.argv.slice(2);
  const config = loadContractConfig();
  const problem = reports.serverProblem();
  if (first === "file") {
    const [date, target] = rest;
    const day = DAY.test(date || "") && reports.listDays().find((item) => item.date === date);
    if (!day || !day.report || !target) throw new Error("Usage: npm run contract-report -- file YYYY-MM-DD name.csv (the day must have a report)");
    if (fs.existsSync(target)) throw new Error(`${target} already exists. Choose another name.`);
    fs.writeFileSync(target, reports.findReport(day.report.id).csv);
    console.log(`Saved ${target}\nSHA-256: ${day.report.hash}`);
    return;
  }
  if (problem) throw problem;
  const client = await createContractClient(config);
  if (first === "status") return status(config, client);
  if (first === "collect") {
    await createWatcher({ config, client, log: (message) => console.log(message) }).check();
    console.log("Collected everything that Stellar still has.\n");
    return status(config, client);
  }
  const dates = first ? [first, ...rest] : reports.openDays({ contractId: config.contractId });
  if (dates.some((date) => !DAY.test(date))) throw new Error("Write each day as YYYY-MM-DD, such as 2026-12-31");
  if (!dates.length) {
    console.log("There is no finished day that still needs a report. To see why, run: npm run contract-report -- status");
    return;
  }
  for (const { date, id, isNew, problem: reason } of await reports.makeReports({ dates, madeBy: "command" })) {
    if (reason) {
      console.log(`${date}: CANNOT BE MADE. ${reason.message}`);
      process.exitCode = 1;
      continue;
    }
    const report = reports.findReport(id);
    console.log(`${date}: ${report.headline}. ${report.payments} payment(s), ${report.refunds} refund(s).`);
    for (const line of report.lines) console.log(`   ${line.result}: ${line.kind} ${line.contractInvoiceId}${line.detail ? ` - ${line.detail}` : ""}${line.note ? ` (${line.note})` : ""}`);
    console.log(`   Version ${report.version}${isNew ? "" : " (nothing changed, so it is the same file)"}, SHA-256 ${report.hash}`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => setTimeout(() => process.exit(), 50));
