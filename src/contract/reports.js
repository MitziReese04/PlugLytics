// Daily reports: our saved payments and refunds, compared with the tuition contract.
// Separate from src/stellarReconcile.js, which is only for memo payments. Reads only: it never
// sends anything to Stellar.
const db = require("../db");
const store = require("./store");
const { contractConfigOrNull } = require("./config");
const { createContractClient } = require("./client");
const { CannotCompare, compareDay, dayOf, DAY_MS } = require("./compare");
const { readSnapshot } = require("./snapshot");
const { createWatcher } = require("./watcher");
const { headline, reportCsv, hashOf } = require("./reportFile");
const { dayPeriod, yesterday, ReconcileError } = require("../stellarReconcile");
const { logError } = require("../utils/logError");
const deployed = require("../../contracts/tuition/testnet.json");

const DAYS_KEPT = 7; // How long Stellar RPC keeps events.
const LIST_DAYS = 31;
const TEST_INVOICES = new Set([deployed.demoInvoice, ...deployed.sampleInvoices.map(({ id }) => id), ...deployed.publicInvoices.map(({ id }) => id)]);
const isoDay = (time) => new Date(time).toISOString().slice(0, 10);
const ledgerOf = (cursor) => Number(BigInt(cursor.split("-")[0]) >> 32n);

const findLatest = db.prepare("SELECT * FROM contract_reports WHERE contract_id = ? AND date = ? ORDER BY version DESC LIMIT 1");
const findById = db.prepare("SELECT * FROM contract_reports WHERE id = ? AND contract_id = ?");
const findVersions = db.prepare("SELECT id, version, hash, created_at AS createdAt FROM contract_reports WHERE contract_id = ? AND date = ? ORDER BY version DESC");
const findDates = db.prepare("SELECT DISTINCT date FROM contract_reports WHERE contract_id = ? ORDER BY date DESC");
const insertReport = db.prepare(`
  INSERT INTO contract_reports (contract_id, date, version, payments, refunds, counts, differences, lines, csv, hash, made_by, created_at)
  VALUES (@contractId, @date, @version, @payments, @refunds, @counts, @differences, @lines, @csv, @hash, @madeBy, @now)
`);
const findProblems = db.prepare("SELECT * FROM contract_report_problems WHERE contract_id = ?");
const saveProblem = db.prepare(`
  INSERT INTO contract_report_problems (contract_id, date, code, message, tried_at) VALUES (@contractId, @date, @code, @message, @now)
  ON CONFLICT(contract_id, date) DO UPDATE SET code = excluded.code, message = excluded.message, tried_at = excluded.tried_at
`);
const deleteProblem = db.prepare("DELETE FROM contract_report_problems WHERE contract_id = ? AND date = ?");

// Saves a finished report. The same data gives the same file, and then nothing new is saved.
const saveReport = db.transaction((report, { contractId, demo = false, madeBy }) => {
  const csv = reportCsv(report, { contractId, demo });
  const hash = hashOf(csv);
  const latest = findLatest.get(contractId, report.date);
  deleteProblem.run(contractId, report.date);
  if (latest && latest.hash === hash) return { id: latest.id, isNew: false };
  const { lastInsertRowid } = insertReport.run({
    contractId, date: report.date, version: latest ? latest.version + 1 : 1, payments: report.payments, refunds: report.refunds, counts: JSON.stringify(report.counts),
    differences: report.differences, lines: JSON.stringify(report.lines), csv, hash, madeBy, now: new Date().toISOString(),
  });
  return { id: Number(lastInsertRowid), isNew: true };
});

// Why this server can make no report at all, or null.
function serverProblem(env = process.env) {
  if (store.isDemo()) return new CannotCompare("DEMO_DATABASE", "This is a demo database with wrong records. Its reports are ready, and it cannot make new ones.");
  if (env.VERCEL) return new CannotCompare("TEMPORARY_DATABASE", "This website uses a temporary database, so saved payments can disappear. A comparison would show false differences. Reports will work here after we move to a permanent database.");
  if (!contractConfigOrNull(env)) return new CannotCompare("NOT_SET_UP", "Contract payments are not set up on this server.");
  return null;
}

const startsTooLate = (date, since) => since && Date.parse(since.payments) > dayOf(date).start;
const tooLate = (since) => new CannotCompare("RECORDS_START_LATER", `This database has complete records only since ${since.payments.slice(0, 16).replace("T", " ")} UTC, so this day cannot be compared fairly.`);

let running = false;

// Makes the report of each day. Returns one answer per day: { date, report } or { date, problem }.
// Stellar is asked once for all days together.
async function makeReports({ dates, madeBy, env = process.env, now = Date.now(), client: givenClient, pause }) {
  const wrongServer = serverProblem(env);
  if (wrongServer) throw wrongServer;
  for (const date of dates) {
    if (Date.parse(dayPeriod(date).end) > now) throw new CannotCompare("DAY_NOT_OVER", `${date} is not over yet. A day ends at midnight UTC, which is 8 AM in the Philippines.`);
  }
  if (running) throw new CannotCompare("ALREADY_RUNNING", "A report is being made right now. Please try again in a minute.");
  running = true;
  try {
    const config = contractConfigOrNull(env);
    const { contractId } = config;
    const answers = new Map();
    const fail = (date, error) => {
      saveProblem.run({ contractId, date, code: error.code, message: error.message, now: new Date().toISOString() });
      answers.set(date, { date, problem: { code: error.code, message: error.message } });
    };
    const since = store.recordsSince(contractId);
    for (const date of dates) if (startsTooLate(date, since)) fail(date, tooLate(since));
    const open = dates.filter((date) => !answers.has(date));
    if (open.length) {
      try {
        const client = givenClient || await createContractClient(config);
        const ids = [...store.registeredInvoices(contractId).map((row) => row.contractInvoiceId), ...store.eventIds(contractId), ...TEST_INVOICES];
        const snapshot = await readSnapshot({ client, ids, pause });
        await saveNewest({ config, client, ledger: snapshot.ledger });
        const ours = { saved: store.savedRecords(contractId), confirmed: store.confirmedInvoices(contractId), invoices: store.registeredInvoices(contractId), since: store.recordsSince(contractId) };
        for (const date of open) {
          try {
            if (startsTooLate(date, ours.since)) throw tooLate(ours.since);
            if (snapshot.newestTime < dayOf(date).end) throw new CannotCompare("DAY_NOT_OVER", "Stellar has not finished this day yet. Please try again in a few minutes.");
            const report = compareDay({ date, ...snapshot, ...ours, testInvoices: TEST_INVOICES });
            answers.set(date, { date, ...saveReport(report, { contractId, madeBy }) });
          } catch (error) {
            if (!(error instanceof CannotCompare)) throw error;
            fail(date, error);
          }
        }
      } catch (error) {
        if (!(error instanceof CannotCompare)) throw error;
        for (const date of open) fail(date, error);
      }
    }
    return dates.map((date) => answers.get(date));
  } finally {
    running = false;
  }
}

// Our records must be as new as what we compare them with. Otherwise a payment that the watcher
// would save a second later looks like a missing one.
async function saveNewest({ config, client, ledger }) {
  const watcher = createWatcher({ config, client });
  watcher.skipFullCheck();
  try {
    await watcher.check();
  } catch (error) {
    logError("Saving the newest payments before a report", error);
    throw new CannotCompare("STELLAR_UNAVAILABLE", "Stellar did not answer, so nothing was compared. Please try again later.");
  }
  const position = store.position(config.contractId);
  if (!position || ledgerOf(position) < ledger) throw new CannotCompare("RECORDS_BEHIND", "Our own records are not up to date yet. Please try again in a minute.");
}

// The finished days that can still get their first report: our records are complete, and Stellar
// still has the events.
function openDays({ contractId, now = Date.now() }) {
  const since = store.recordsSince(contractId);
  if (!since) return []; // The watcher never ran here.
  const last = Date.parse(`${yesterday(new Date(now))}T00:00:00.000Z`);
  return Array.from({ length: DAYS_KEPT }, (_, index) => isoDay(last - index * DAY_MS)).reverse()
    .filter((date) => !startsTooLate(date, since) && dayOf(date).start > now - DAYS_KEPT * DAY_MS && !findLatest.get(contractId, date));
}

// Only the newest version of a day can be approved, and only on a server with real records.
function requireApprovable(report, env = process.env) {
  const problem = serverProblem(env);
  if (problem) throw problem;
  if (report.versions[0].id !== report.id) throw new CannotCompare("NEWER_REPORT", "There is a newer version of this report. Open that one, then approve it.");
}

const findAnchor = db.prepare("SELECT contract_version AS version, anchored_at AS anchoredAt FROM contract_report_anchors WHERE report_id = ?");
const findApproval = db.prepare("SELECT tx_hash FROM contract_report_approvals WHERE report_id = ? AND worked = 1 ORDER BY sent_at LIMIT 1");
const saveAnchor = db.prepare("INSERT OR IGNORE INTO contract_report_anchors (report_id, contract_version, anchored_at) VALUES (?, ?, ?)");
const saveApproval = db.prepare("INSERT OR IGNORE INTO contract_report_approvals (tx_hash, report_id, sent_by, sent_at) VALUES (?, ?, ?, ?)");
const approvalWorked = db.prepare("UPDATE contract_report_approvals SET worked = 1 WHERE tx_hash = ? AND report_id = ?");

// What we know about the hash in the contract, without asking. null = not saved there.
function anchorOf(reportId) {
  const anchor = findAnchor.get(reportId);
  return anchor ? { ...anchor, transactionHash: findApproval.get(reportId)?.tx_hash || null } : null;
}

// Asks the contract. Only the contract decides whether the hash is saved.
async function checkAnchor(report, { client, transaction }) {
  const hashes = await client.getReportHashes(report.date);
  const found = hashes.filter((item) => item.hash === report.hash).pop();
  if (found) {
    saveAnchor.run(report.id, found.version, found.anchoredAt);
    if (transaction && (await client.getResult(transaction)).status === "success") approvalWorked.run(transaction, report.id);
  }
  return { anchor: found ? anchorOf(report.id) : null, otherHashes: hashes.length - (found ? 1 : 0), isNewest: Boolean(found) && found.version === hashes[hashes.length - 1].version };
}

const contractIdOf = (env = process.env) => contractConfigOrNull(env)?.contractId || deployed.contractId;

function summaryOf(row) {
  return { id: row.id, date: row.date, version: row.version, headline: headline(row.differences), differences: row.differences, counts: JSON.parse(row.counts), payments: row.payments, refunds: row.refunds, hash: row.hash, createdAt: row.created_at, anchor: anchorOf(row.id) };
}

// One row for each day since the first report (at most a month), newest first. A day without a
// report says why.
function listDays({ env = process.env, now = Date.now() } = {}) {
  const contractId = contractIdOf(env);
  const since = store.recordsSince(contractId);
  const problems = new Map(findProblems.all(contractId).map((row) => [row.date, row]));
  const made = findDates.all(contractId).map((row) => row.date);
  const demo = store.isDemo();
  const last = Date.parse(`${yesterday(new Date(now))}T00:00:00.000Z`);
  const firstRecordedDay = since && isoDay(Date.parse(since.payments) + DAY_MS - 1);
  const first = [made[made.length - 1], ...problems.keys(), firstRecordedDay].filter(Boolean).sort()[0];
  const days = demo || !first ? [...new Set([...made, ...problems.keys()])].sort().reverse()
    : Array.from({ length: LIST_DAYS }, (_, index) => isoDay(last - index * DAY_MS)).filter((date) => date >= first);
  return days.map((date) => {
    const row = findLatest.get(contractId, date);
    if (row) return { date, report: summaryOf(row) };
    const problem = problems.get(date);
    if (problem) return { date, problem: { code: problem.code, message: problem.message } };
    if (!demo && startsTooLate(date, since)) return { date, problem: { code: "RECORDS_START_LATER", message: tooLate(since).message } };
    return { date, problem: { code: "NOT_MADE_YET", message: "This report was not made yet." } };
  });
}

function findReport(id, env = process.env) {
  const row = findById.get(id, contractIdOf(env));
  return row && { ...summaryOf(row), csv: row.csv, lines: JSON.parse(row.lines), versions: findVersions.all(row.contract_id, row.date) };
}

// ---- every day -----------------------------------------------------------------

const CHECK_EVERY_MS = 15 * 60 * 1000;
let worker = null;

// Runs next to the website. Shortly after midnight UTC it makes the report of yesterday, and of
// every earlier day that it missed while the server was off.
function startReportWorker({ intervalMs = CHECK_EVERY_MS, log = (message) => console.log(`[contract report] ${message}`), env = process.env, client, pause } = {}) {
  if (worker || serverProblem(env)) return worker;
  const { contractId } = contractConfigOrNull(env);
  const told = new Map();
  const run = async () => {
    try {
      const dates = openDays({ contractId });
      if (!dates.length) return;
      for (const { date, id, problem } of await makeReports({ dates, madeBy: "schedule", env, client, pause })) {
        const text = problem ? `${date}: cannot be made. ${problem.message}` : `${date}: ${findReport(id, env).headline}.`;
        if (told.get(date) !== text) log(text);
        told.set(date, text);
      }
    } catch (error) {
      if (!(error instanceof CannotCompare)) logError("Contract report", error);
    }
  };
  const timer = setInterval(run, intervalMs);
  timer.unref();
  worker = { firstRun: run(), run, stop: () => { clearInterval(timer); worker = null; } };
  return worker;
}

module.exports = { TEST_INVOICES, DAYS_KEPT, CannotCompare, ReconcileError, makeReports, saveReport, serverProblem, openDays, listDays, findReport, requireApprovable, checkAnchor, approvalSent: (report, hash, userId) => saveApproval.run(hash, report.id, userId, new Date().toISOString()), contractIdOf, yesterday, startReportWorker };
