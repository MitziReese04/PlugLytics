// The watcher: finds payments in the tuition contract and confirms them automatically, also
// payments that did not start on our website.
//
// It reads the contract's payment events from Stellar RPC, and saves after which event it
// stopped, so after a restart it continues there. The contract itself decides if an invoice
// is paid. The events only tell us which transaction paid it.
const crypto = require("crypto");
const db = require("../db");
const store = require("./store");
const service = require("./service");
const { contractConfigOrNull, USDC_ISSUER } = require("./config");
const { contractInvoiceId } = require("./invoiceId");
const { ContractError, createContractClient } = require("./client");
const { toStroops } = require("../stellarHorizon");
const { enqueuePaymentEvent } = require("../webhookDelivery");
const { clearFinanceCache } = require("../utils/financeCache");
const { logError } = require("../utils/logError");

const CHECK_EVERY_MS = 5000; // Testnet closes a ledger about every 5 seconds.
const GAP_MARGIN_MS = 30 * 60 * 1000; // Much longer than the ledgers below.
const SAFETY_LEDGERS = 100; // The oldest ledgers disappear while we read, so start a little later.
const VERCEL_TIME_LIMIT_MS = 4000;
const VERCEL_WAIT_MS = 10000;

const allInvoices = db.prepare("SELECT id, student_id, term_id, issued_at FROM invoices");
const ledgerOf = (cursor) => Number(BigInt(cursor.split("-")[0]) >> 32n);

// The same payment always gets the same ID, so a receiver of our webhooks can recognise it.
const BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function paymentId(contractId, invoice) {
  const hash = crypto.createHash("sha256").update(`${contractId}:${invoice}`).digest();
  return `pay_${[...hash.subarray(0, 16)].map((byte) => BASE32[byte % 32]).join("")}`;
}

function createWatcher({ config, client, log = () => {} }) {
  const { contractId } = config;
  // After a start or a gap, look at every invoice once: one could have been paid unseen.
  let lookAtAll = true;
  let lookForNew = true;

  async function firstLedger() {
    return { startLedger: (await client.getLedgers()).oldest + SAFETY_LEDGERS };
  }

  // Where to continue. The network keeps events for about 7 days.
  async function startingPoint() {
    const cursor = store.position(contractId);
    return cursor ? { cursor } : firstLedger();
  }

  // Reads and saves everything new. Returns up to which ledger every event was read.
  async function readEvents(deadline) {
    store.startRecords(contractId);
    let from = await startingPoint();
    for (;;) {
      let page;
      try {
        page = await client.readPayments(from);
      } catch (error) {
        if (error.code !== "POSITION_TOO_OLD" || !from.cursor) throw error;
        const { oldest, oldestTime } = await client.getLedgers();
        // Not too old after all: this RPC server is a little behind. Try again later.
        if (ledgerOf(from.cursor) >= oldest) throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar RPC is behind", { definite: false, cause: error });
        log("The saved position is older than the events that the network keeps. Checking every invoice in the contract instead.");
        store.forgetPosition(contractId);
        // Events are missing now, so our records are complete only from the oldest ones left.
        store.restartRecords(contractId, new Date(oldestTime ? oldestTime + GAP_MARGIN_MS : Date.now()).toISOString());
        lookAtAll = true;
        from = await firstLedger();
        continue;
      }
      const { added, addedRefunds } = store.recordEvents({ contractId, events: page.events, refunds: page.refunds, cursor: page.cursor });
      for (const event of addedRefunds) log(`New refund: ${event.contractInvoiceId}, ${event.amount} ${event.asset}, ledger ${event.ledger}, transaction ${event.txHash}`);
      for (const event of added) log(`New payment: ${event.contractInvoiceId}, ${event.amount} ${event.asset}, ledger ${event.ledger}, transaction ${event.txHash}`);
      const repeated = page.events.length - added.length;
      if (repeated) log(`${repeated} payment event(s) were read again. Already recorded, so nothing was counted twice.`);
      if (added.length) lookForNew = true;
      if (page.scannedTo >= page.newest || Date.now() > deadline) return page.scannedTo;
      from = { cursor: page.cursor };
    }
  }

  // Connects payments to invoices that this database did not know as registered yet.
  async function findInvoices() {
    if (!lookForNew && !lookAtAll) return;
    const paidIds = new Set(store.eventIds(contractId));
    const unknown = allInvoices.all().filter((invoice) => !store.find(invoice.id) && (lookAtAll || paidIds.has(contractInvoiceId(invoice, config))));
    if (unknown.length) {
      const { available } = await service.sync(unknown);
      if (!available) throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar Testnet could not be reached", { definite: false });
    }
    lookForNew = false;
    lookAtAll = false;
  }

  // Marks one invoice as paid and saves its webhook, together and only once.
  const confirm = db.transaction((row, answer, event) => {
    const id = paymentId(contractId, row.contract_invoice_id);
    const isNew = store.insertPayment({
      invoiceId: row.invoice_id, paymentId: id, foundBy: event ? "event" : "contract",
      payer: event ? event.payer : null, txHash: event ? event.tx_hash : null, ledger: event ? event.ledger : null, paidAt: event ? event.paid_at : null,
    });
    if (!isNew) return false;
    store.saveFromContract({ ...answer, invoiceId: row.invoice_id, contractId, now: new Date().toISOString() });
    enqueuePaymentEvent("payment.completed", {
      id, invoice_id: row.invoice_id, contract_invoice_id: row.contract_invoice_id, status: "completed",
      amount: answer.amount, amount_received: answer.amountPaid, asset: answer.asset, asset_issuer: answer.asset === "USDC" ? USDC_ISSUER : null,
      memo: null, source_account: event && event.payer, tx_hash: event ? event.tx_hash : null, ledger: event ? event.ledger : null, completed_at: event ? event.paid_at : null,
    }, config.environment);
    return true;
  });

  // The payment that completed the invoice. An invoice can be paid in parts.
  function completingEvent(row, amount) {
    let sum = 0n;
    return store.eventsOf(contractId, row.contract_invoice_id).find((event) => {
      sum += toStroops(event.amount);
      return sum >= amount;
    });
  }

  async function confirmPaid(scannedTo, deadline) {
    const waiting = new Map(store.unconfirmed(contractId).map((row) => [row.contract_invoice_id, row]));
    if (!waiting.size) return 0;
    const { invoices, ledger } = await client.readInvoices([...waiting.keys()]);
    const paid = invoices.filter((answer) => toStroops(answer.amountPaid) >= toStroops(answer.amount));
    if (!paid.length) return 0;
    // The contract may already know a payment that happened after we read the events.
    const readTo = scannedTo < ledger ? await readEvents(deadline) : scannedTo;
    let confirmed = 0;
    for (const answer of paid) {
      const row = waiting.get(answer.contractInvoiceId);
      const event = completingEvent(row, toStroops(answer.amount));
      if (!event && readTo < ledger) continue; // Its event is still coming. Next time.
      if (!confirm.immediate(row, answer, event)) continue;
      confirmed += 1;
      clearFinanceCache(); // The admin's totals include this payment straight away.
      log(`Confirmed as paid: ${answer.contractInvoiceId}${event ? "" : " (its event is gone, so the contract was asked directly)"}`);
    }
    return confirmed;
  }

  async function check({ timeLimitMs = Infinity } = {}) {
    const deadline = Date.now() + timeLimitMs;
    const scannedTo = await readEvents(deadline);
    await findInvoices();
    return confirmPaid(scannedTo, deadline);
  }

  return { check, skipFullCheck: () => { lookAtAll = false; } };
}

let worker = null;

// Runs all the time next to the website. Started by src/server.js.
function startWatcher({ intervalMs = CHECK_EVERY_MS, log = (message) => console.log(`[watcher] ${message}`), env = process.env } = {}) {
  if (worker || env.VERCEL) return worker; // Vercel stops programs between visits: see checkDuringVisit.
  if (store.isDemo()) return null; // The demo database with wrong records stays as it is.
  const config = contractConfigOrNull(env);
  if (!config) {
    log("Off, because CONTRACT_INVOICE_SECRET is not set.");
    return null;
  }
  let watcher = null;
  const position = store.position(config.contractId);
  log(position ? `Started. Continues after ledger ${ledgerOf(position)}.` : "Started for the first time. Reads the last 7 days.");
  let stopped = false;
  let timer;
  let problem = null;
  const run = async () => {
    try {
      // Made here, so a problem with loading the SDK is logged and tried again too.
      if (!watcher) watcher = createWatcher({ config, client: await createContractClient(config), log });
      await watcher.check();
      if (problem) log("Working again.");
      problem = null;
    } catch (error) {
      // Nothing is lost: the position moves only after the events are saved.
      if (problem !== error.message) log(`${error.message} Trying again every ${intervalMs / 1000} seconds.`);
      problem = error.message;
    }
    if (!stopped) {
      timer = setTimeout(run, intervalMs);
      timer.unref();
    }
  };
  const firstRun = run();
  worker = { firstRun, stop: () => { stopped = true; clearTimeout(timer); worker = null; } };
  return worker;
}

let visit = null;
let lastVisit = 0;

// On Vercel no program keeps running, so the check happens when somebody opens a page that
// shows a paid invoice without its payment. Other pages do not wait for it. It never breaks
// the page: the paid status there comes from the contract itself.
function checkDuringVisit(invoiceIds, { env = process.env, now = Date.now() } = {}) {
  if (!env.VERCEL) return Promise.resolve();
  const isUnconfirmed = (id) => {
    const { status, payment } = service.find(id);
    return status === "paid" && !payment;
  };
  if (!invoiceIds.some(isUnconfirmed)) return Promise.resolve();
  if (visit) return visit;
  if (now - lastVisit < VERCEL_WAIT_MS) return Promise.resolve();
  const config = contractConfigOrNull(env);
  if (!config) return Promise.resolve();
  lastVisit = now;
  const run = async () => {
    const watcher = createWatcher({ config, client: await createContractClient(config), log: (message) => console.log(`[watcher] ${message}`) });
    watcher.skipFullCheck(); // The page asks the contract about its own invoices.
    await watcher.check({ timeLimitMs: VERCEL_TIME_LIMIT_MS });
  };
  visit = run()
    .catch((error) => logError("Watcher", error))
    .then(() => { visit = null; });
  return visit;
}

module.exports = { createWatcher, startWatcher, checkDuringVisit, paymentId };
