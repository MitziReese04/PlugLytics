// A small pretend Stellar and our records for it, for the tests of the contract reports.
const PAYER = `G${"A".repeat(55)}`;
const OTHER = `G${"B".repeat(55)}`;
const at = (text) => new Date(`2026-12-${text}:00.000Z`).toISOString(); // at("31T10:00")
const WINDOW = Date.parse("2026-12-27T00:00:00.000Z");
const money = (stroops) => `${stroops.toString().padStart(8, "0").slice(0, -7)}.${stroops.toString().padStart(8, "0").slice(-7)}`;
const units = (amount) => BigInt(amount.replace(".", ""));

function createWorld() {
  let number = 0;
  const world = {
    date: "2026-12-31", windowStart: WINDOW, network: [], saved: [], states: [], confirmed: [], invoices: [],
    since: { payments: at("28T00:00"), refunds: at("28T00:00") },
    // An invoice in the contract. before: what it already paid or got back before the events began.
    invoice(id, { amount = "12.5000000", asset = "XLM", registeredAt = at("28T12:00"), paidBefore = "0.0000000", refundedBefore = "0.0000000", known = true } = {}) {
      world.states.push({ contractInvoiceId: id, asset, amount, amountPaid: paidBefore, amountRefunded: refundedBefore, registeredAt, ledger: 1000000 });
      if (known) world.invoices.push({ contractInvoiceId: id, asset, amount });
      return id;
    },
    // A payment or refund, in the network and in our records.
    add(kind, id, time, { amount = "12.5000000", payer = PAYER, saved = true, confirm = kind === "payment" } = {}) {
      number += 1;
      const state = world.states.find((item) => item.contractInvoiceId === id);
      const event = { id: `${String(number).padStart(10, "0")}-1`, kind, contractInvoiceId: id, payer, asset: state.asset, amount, txHash: String(number).padStart(64, "0"), ledger: 5000 + number, time };
      const field = kind === "payment" ? "amountPaid" : "amountRefunded";
      state[field] = money(units(state[field]) + units(amount));
      world.network.push(event);
      if (saved) world.saved.push({ ...event });
      if (saved && confirm && units(state.amountPaid) >= units(state.amount)) world.confirmed.push({ contractInvoiceId: id, payer, txHash: event.txHash, ledger: event.ledger, time });
      return event;
    },
    savedOf: (event) => world.saved.find((item) => item.id === event.id),
    forget(event) {
      world.saved = world.saved.filter((item) => item.id !== event.id);
    },
  };
  return world;
}

module.exports = { createWorld, at, PAYER, OTHER, WINDOW };
