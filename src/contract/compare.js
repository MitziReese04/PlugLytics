// Compares one day of our records with the tuition contract. No database and no network here:
// it gets everything it needs, so the same input always gives the same answer.
//
// Three checks:
// 1. Every payment and refund event of the day, against what we saved.
// 2. Every invoice that we marked as paid that day, against the contract.
// 3. The totals of every invoice of that day. The contract only knows its totals of now, so
//    everything after the day is taken off first.
const { toStroops, fromStroops } = require("../stellarHorizon");

const DAY_MS = 24 * 3600 * 1000;
const RESULTS = ["missing", "extra", "mismatch", "duplicate", "matched"];

// Why a report cannot be made. Saying this is always better than a wrong result.
class CannotCompare extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const INCOMPLETE = "Stellar gave an incomplete answer, so nothing was compared. Please try again later.";

function dayOf(date) {
  const start = Date.parse(`${date}T00:00:00.000Z`);
  return { start, end: start + DAY_MS };
}
const isIn = (day, time) => Date.parse(time) >= day.start && Date.parse(time) < day.end;
const sum = (list) => list.reduce((total, item) => total + toStroops(item.amount), 0n);
const byKind = (list, kind) => list.filter((item) => item.kind === kind);

// Where one saved record differs from the event in the network. [] = nowhere.
function differencesOf(event, saved) {
  const found = [];
  if (event.contractInvoiceId !== saved.contractInvoiceId) found.push("Wrong invoice");
  if (event.asset !== saved.asset) found.push("Wrong currency");
  if (toStroops(event.amount) !== toStroops(saved.amount)) found.push("Wrong amount");
  if (event.payer !== saved.payer) found.push("Wrong wallet");
  if (event.txHash !== saved.txHash) found.push("Wrong transaction");
  if (Date.parse(event.time) !== Date.parse(saved.time) || event.ledger !== saved.ledger) found.push("Wrong time");
  return found;
}

const line = (result, kind, { event = null, saved = null, detail = "" }) => {
  const shown = event || saved;
  return {
    result, kind, detail, contractInvoiceId: shown.contractInvoiceId, time: shown.time, txHash: shown.txHash, ledger: shown.ledger,
    ourAmount: saved && saved.amount, ourAsset: saved && saved.asset, ourWallet: saved && saved.payer,
    contractAmount: event && event.amount, contractAsset: event && event.asset, contractWallet: event && event.payer,
  };
};

// Check 1. network and saved: lists of { id, kind, contractInvoiceId, payer, asset, amount, txHash, ledger, time }.
function compareEvents(day, network, saved) {
  const lines = [];
  const networkIds = new Set(network.map((event) => event.id));
  const savedById = new Map(saved.map((record) => [record.id, record]));
  const sameEvent = (a, b) => a.kind === b.kind && a.txHash === b.txHash && a.contractInvoiceId === b.contractInvoiceId;
  const used = new Set();
  const ofDay = network.filter((event) => isIn(day, event.time));
  for (const event of ofDay) {
    // By the network's own ID. When only our ID is wrong, the transaction still shows that we have it.
    const record = savedById.get(event.id) || saved.find((item) => !used.has(item.id) && !networkIds.has(item.id) && sameEvent(event, item));
    if (!record) {
      lines.push(line("missing", event.kind, { event, detail: "Not in our records" }));
      continue;
    }
    used.add(record.id);
    const wrong = event.kind === record.kind ? differencesOf(event, record) : ["Wrong type"];
    lines.push(line(wrong.length ? "mismatch" : "matched", event.kind, { event, saved: record, detail: wrong.join(", ") }));
  }
  const unexplained = saved.filter((record) => isIn(day, record.time) && !used.has(record.id));
  for (const record of unexplained) {
    const isCopy = ofDay.some((event) => sameEvent(event, record));
    lines.push(line(isCopy ? "duplicate" : "extra", record.kind, { saved: record, detail: isCopy ? "Saved more than once in our records" : "Not in the contract on this day" }));
  }
  return lines;
}

// Check 2. confirmed: invoices that we marked as paid. invoices: invoices that our records
// connect to a student, with the price that we saved.
function compareInvoices({ day, network, lines, confirmed, invoices, totals }) {
  const found = [];
  const has = (result, id) => lines.some((item) => item.result === result && item.contractInvoiceId === id);
  const isMarked = new Map(confirmed.map((item) => [item.contractInvoiceId, item]));
  for (const mark of confirmed) {
    if (!mark.time || !isIn(day, mark.time) || has("extra", mark.contractInvoiceId)) continue;
    if (network.some((event) => event.kind === "payment" && event.txHash === mark.txHash && event.contractInvoiceId === mark.contractInvoiceId)) continue;
    found.push(line("extra", "invoice", { saved: { ...mark, amount: null, asset: null }, detail: "We marked this invoice as paid, but the contract does not have this payment" }));
  }
  for (const invoice of invoices) {
    const total = totals.get(invoice.contractInvoiceId);
    if (!total) continue;
    const { last } = total;
    if (invoice.asset !== total.asset || toStroops(invoice.amount) !== total.due) {
      found.push(line("mismatch", "invoice", {
        event: { ...last, amount: fromStroops(total.due), asset: total.asset }, saved: { ...last, amount: invoice.amount, asset: invoice.asset },
        detail: invoice.asset !== total.asset ? "Wrong currency of the invoice" : "Wrong price of the invoice",
      }));
    }
    const paidThatDay = total.paidAtEnd >= total.due && total.paidAtEnd - sum(total.payments) < total.due;
    if (paidThatDay && !isMarked.has(invoice.contractInvoiceId) && !has("missing", invoice.contractInvoiceId)) {
      found.push(line("missing", "invoice", { event: { ...last, amount: fromStroops(total.due), asset: total.asset }, detail: "Paid in the contract, but not marked as paid in our records" }));
    }
  }
  return found;
}

// The totals of each invoice at the end of the day. Stops when the events of Stellar do not
// explain the totals of the contract: then events are missing from its answer.
function totalsAtEndOfDay({ day, network, states, windowStart }) {
  const totals = new Map();
  for (const state of states) {
    const own = network.filter((event) => event.contractInvoiceId === state.contractInvoiceId && event.ledger <= state.ledger);
    const isNew = Date.parse(state.registeredAt) >= windowStart;
    const atEnd = {};
    for (const [kind, now] of [["payment", toStroops(state.amountPaid)], ["refund", toStroops(state.amountRefunded)]]) {
      const events = byKind(own, kind);
      const known = sum(events);
      // Everything that ever happened to a new invoice is still in the events. An older invoice
      // can have more in its total, but never less.
      if (known > now || (isNew && known !== now)) throw new CannotCompare("EVENTS_INCOMPLETE", INCOMPLETE);
      atEnd[kind] = now - sum(events.filter((event) => Date.parse(event.time) >= day.end));
    }
    const ofDay = own.filter((event) => isIn(day, event.time));
    if (!ofDay.length) continue;
    totals.set(state.contractInvoiceId, {
      contractInvoiceId: state.contractInvoiceId, registeredAt: state.registeredAt, asset: state.asset, due: toStroops(state.amount),
      paidAtEnd: atEnd.payment, refundedAtEnd: atEnd.refund, last: ofDay[ofDay.length - 1],
      payments: byKind(ofDay, "payment"), refunds: byKind(ofDay, "refund"),
    });
  }
  for (const event of network) {
    if (isIn(day, event.time) && !totals.has(event.contractInvoiceId)) throw new CannotCompare("EVENTS_INCOMPLETE", INCOMPLETE);
  }
  return totals;
}

// Check 3. What an invoice had before this day must be in our records too, unless the invoice
// is older than our records.
function compareTotals({ day, saved, totals, since }) {
  const found = [];
  const older = new Set();
  for (const total of totals.values()) {
    for (const [kind, atEnd, ofDay, start] of [["payment", total.paidAtEnd, total.payments, since.payments], ["refund", total.refundedAtEnd, total.refunds, since.refunds]]) {
      const before = atEnd - sum(ofDay);
      const ours = sum(saved.filter((record) => record.kind === kind && record.contractInvoiceId === total.contractInvoiceId && Date.parse(record.time) < day.start));
      if (before === ours) continue;
      if (before > ours && Date.parse(total.registeredAt) < Date.parse(start)) {
        older.add(total.contractInvoiceId);
        continue;
      }
      found.push(line("mismatch", "total", {
        event: { ...total.last, amount: fromStroops(before), asset: total.asset, payer: null, txHash: null }, saved: { ...total.last, amount: fromStroops(ours), asset: total.asset, payer: null },
        detail: `Total ${kind === "payment" ? "paid" : "refunded"} before this day is not the same. Look at the reports of earlier days`,
      }));
    }
  }
  return { found, older };
}

const ORDER = (a, b) => RESULTS.indexOf(a.result) - RESULTS.indexOf(b.result);
const text = (item) => [item.time, item.kind, item.contractInvoiceId, item.txHash, item.detail, item.ourAmount, item.contractAmount, item.ourWallet].join("|");
const KINDS = { payment: "payments", refund: "refunds" };

// date: "2026-12-31". network: every event from windowStart until now. states: the contract's
// answer for every invoice we know. saved, confirmed, invoices: our records. since: from when
// our records are complete. testInvoices: public invoices that belong to no student.
function compareDay({ date, network, states, windowStart, saved, confirmed, invoices, since, testInvoices = new Set() }) {
  const day = dayOf(date);
  if (windowStart > day.start) throw new CannotCompare("EVENTS_GONE", "Stellar keeps events for about 7 days, and this day is older. No report was saved in time.");
  if (Date.parse(since.payments) > day.start) {
    throw new CannotCompare("RECORDS_START_LATER", "This database was not saving payments yet during this whole day, so a comparison would not be fair.");
  }
  if (Date.parse(since.refunds) > day.start && network.some((event) => event.kind === "refund" && isIn(day, event.time))) {
    throw new CannotCompare("RECORDS_START_LATER", "This day has a refund, but this database was not saving refunds yet.");
  }
  const totals = totalsAtEndOfDay({ day, network, states, windowStart });
  const lines = compareEvents(day, network, saved);

  // We have a record that Stellar did not show, but the contract's own total includes that
  // money. So its event exists, and the answer was incomplete.
  const unexplained = (kind, id) => {
    const state = states.find((item) => item.contractInvoiceId === id);
    if (!state || Date.parse(state.registeredAt) < Date.parse(kind === "payment" ? since.payments : since.refunds)) return 0n;
    const events = network.filter((event) => event.kind === kind && event.contractInvoiceId === id && event.ledger <= state.ledger);
    const old = saved.filter((record) => record.kind === kind && record.contractInvoiceId === id && Date.parse(record.time) < windowStart);
    return toStroops(kind === "payment" ? state.amountPaid : state.amountRefunded) - sum(events) - sum(old);
  };
  for (const item of lines) {
    if (item.result === "extra" && unexplained(item.kind, item.contractInvoiceId) >= toStroops(item.ourAmount)) throw new CannotCompare("EVENTS_INCOMPLETE", INCOMPLETE);
  }

  const { found, older } = compareTotals({ day, saved, totals, since });
  const all = [...lines, ...compareInvoices({ day, network, lines, confirmed, invoices, totals }), ...found]
    .map((item) => ({
      ...item,
      note: [testInvoices.has(item.contractInvoiceId) && "Public test invoice", older.has(item.contractInvoiceId) && "This invoice has history that is older than our records"].filter(Boolean).join(". "),
    }))
    .sort((a, b) => ORDER(a, b) || (text(a) < text(b) ? -1 : Number(text(a) > text(b))));
  const counts = Object.fromEntries(RESULTS.map((result) => [result, all.filter((item) => item.result === result).length]));
  const ofDay = network.filter((event) => isIn(day, event.time));
  return {
    date, lines: all, counts, differences: all.length - counts.matched,
    ...Object.fromEntries(Object.entries(KINDS).map(([kind, name]) => [name, byKind(ofDay, kind).length])),
  };
}

module.exports = { RESULTS, DAY_MS, CannotCompare, compareDay, dayOf };
