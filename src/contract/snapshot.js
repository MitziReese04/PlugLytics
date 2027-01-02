// Reads what the contract reports need from Stellar: every payment and refund event that is
// still kept, and the contract's totals of every invoice. When any part is missing it stops,
// because a comparison with half of the events would be wrong.
const { CannotCompare } = require("./compare");
const { logError } = require("../utils/logError");

const SAFETY_LEDGERS = 100; // The oldest ledgers disappear while we read.
const MAX_PAGES = 100; // 7 days are about 13 pages.
const WAIT_MS = 1500;
const MAX_WAITS = 20;
const pauseFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const incomplete = () => new CannotCompare("EVENTS_INCOMPLETE", "Stellar gave an incomplete answer, so nothing was compared. Please try again later.");

async function readSnapshot({ client, ids, pause = pauseFor }) {
  // Adds everything up to the network's newest ledger, and at least up to `until`.
  async function readOn(reading, until = 0) {
    let waits = 0;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const answer = await client.readPayments(reading.cursor ? { cursor: reading.cursor } : { startLedger: reading.start });
      if (!Array.isArray(answer.events) || !Array.isArray(answer.refunds) || !answer.cursor || !(answer.scannedTo > 0) || !(answer.newest > 0)) throw incomplete();
      for (const event of answer.events) reading.events.set(event.id, { ...event, kind: "payment", time: event.paidAt });
      for (const event of answer.refunds) reading.events.set(event.id, { ...event, kind: "refund", time: event.refundedAt });
      const isFurther = answer.scannedTo > reading.scannedTo;
      if (isFurther || answer.full) Object.assign(reading, { cursor: answer.cursor, scannedTo: answer.scannedTo });
      if (answer.full) continue;
      if (answer.scannedTo >= answer.newest && reading.scannedTo >= until) return reading;
      if (isFurther && answer.scannedTo < answer.newest) continue;
      // This server is a few ledgers behind the one that we asked before.
      if ((waits += 1) > MAX_WAITS) throw incomplete();
      await pause(WAIT_MS);
    }
    throw incomplete();
  }
  const newReading = (start) => ({ start, scannedTo: 0, cursor: null, events: new Map() });
  const upTo = (reading, ledger) => [...reading.events.values()].filter((event) => event.ledger <= ledger).sort((a, b) => (a.id < b.id ? -1 : 1));

  try {
    const { oldest, newestTime } = await client.getLedgers();
    const start = oldest + SAFETY_LEDGERS;
    const windowStart = await client.getLedgerTime(start);
    if (!(newestTime > 0) || !(windowStart > 0)) throw incomplete();
    const first = await readOn(newReading(start));
    const wanted = new Set([...ids, ...[...first.events.values()].map((event) => event.contractInvoiceId)]);
    const { invoices: states, ledger } = await client.readInvoices([...wanted]);
    await readOn(first, ledger);
    // Read everything a second time. Two different answers mean that one of them is not complete.
    const second = await readOn(newReading(start), ledger);
    const network = upTo(first, ledger);
    if (JSON.stringify(network) !== JSON.stringify(upTo(second, ledger))) throw incomplete();
    if (network.some((event) => !event.asset || Number.isNaN(Date.parse(event.time)))) throw incomplete();
    // Were the first ledgers still there when we finished?
    if ((await client.getLedgers()).oldest > start) throw incomplete();
    return { network, states, ledger, windowStart, newestTime };
  } catch (error) {
    if (error instanceof CannotCompare) throw error;
    logError("Reading the contract for a report", error);
    throw new CannotCompare("STELLAR_UNAVAILABLE", "Stellar did not answer, so nothing was compared. Please try again later.");
  }
}

module.exports = { readSnapshot };
