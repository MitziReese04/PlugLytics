const { compareDay } = require("../src/contract/compare");
const { createWorld, at, OTHER } = require("./helpers-contract-day");

const A = "PL-AAAAAAAA";
const B = "PL-BBBBBBBB";
const C = "PL-CCCCCCCC";
let world;
let paid;
let refund;
const compare = (changes = {}) => compareDay({ ...world, ...changes });
const problems = (report) => report.lines.filter((item) => item.result !== "matched").map((item) => [item.result, item.kind, item.contractInvoiceId, item.detail]);
const refuses = (code, changes) => expect(() => compare(changes)).toThrow(expect.objectContaining({ code }));

// A normal day: one full payment, one payment in two parts, and one refund.
beforeEach(() => {
  world = createWorld();
  for (const id of [A, B, C]) world.invoice(id);
  paid = world.add("payment", A, at("31T10:00"));
  world.add("payment", B, at("31T11:00"), { amount: "5.0000000" });
  world.add("payment", B, at("31T12:00"), { amount: "7.5000000" });
  world.add("payment", C, at("30T12:00"));
  refund = world.add("refund", C, at("31T13:00"), { amount: "2.0000000" });
});

describe("clean data", () => {
  test("shows 0 differences", () => {
    const report = compare();
    expect(problems(report)).toEqual([]);
    expect(report).toMatchObject({ differences: 0, payments: 3, refunds: 1, counts: { matched: 4, missing: 0, extra: 0, mismatch: 0, duplicate: 0 } });
    expect(report.lines.every((item) => item.note === "")).toBe(true);
  });

  test("a day without payments matches too", () => {
    expect(compare({ date: "2026-12-29" })).toMatchObject({ differences: 0, payments: 0, refunds: 0, lines: [] });
  });

  test("the day starts and ends at midnight UTC", () => {
    world.invoice("PL-DDDDDDDD");
    world.add("payment", "PL-DDDDDDDD", "2026-12-31T00:00:00.000Z", { amount: "1.0000000" });
    world.add("payment", "PL-DDDDDDDD", "2026-12-31T23:59:59.000Z", { amount: "2.0000000" });
    world.add("payment", "PL-DDDDDDDD", "2027-01-01T00:00:00.000Z", { amount: "3.0000000" });
    expect(compare()).toMatchObject({ differences: 0, payments: 5 });
    expect(compare({ date: "2027-01-01" })).toMatchObject({ differences: 0, payments: 1 });
  });

  test("the same two amounts on one invoice are two payments, not a duplicate", () => {
    world.invoice("PL-DDDDDDDD");
    world.add("payment", "PL-DDDDDDDD", at("31T15:00"), { amount: "5.0000000" });
    world.add("payment", "PL-DDDDDDDD", at("31T15:00"), { amount: "5.0000000" });
    expect(compare().differences).toBe(0);
  });

  test("marks public test invoices, and does not count them as differences", () => {
    world.invoices = world.invoices.filter((item) => item.contractInvoiceId !== A);
    world.confirmed = world.confirmed.filter((item) => item.contractInvoiceId !== A);
    const report = compare({ testInvoices: new Set([A]) });
    expect(report.differences).toBe(0);
    expect(report.lines.find((item) => item.contractInvoiceId === A).note).toBe("Public test invoice");
  });
});

describe("injected differences are all found", () => {
  test("a missing payment", () => {
    world.forget(paid);
    expect(problems(compare())).toEqual([["missing", "payment", A, "Not in our records"]]);
  });

  test("an extra payment", () => {
    world.saved.push({ ...paid, id: "9999999999-1", contractInvoiceId: "PL-EEEEEEEE", txHash: "e".repeat(64) });
    expect(problems(compare())).toEqual([["extra", "payment", "PL-EEEEEEEE", "Not in the contract on this day"]]);
  });

  test("an extra payment on an invoice that the contract knows", () => {
    world.saved.push({ ...paid, id: "9999999999-1", txHash: "e".repeat(64) });
    expect(problems(compare())).toEqual([["extra", "payment", A, "Not in the contract on this day"]]);
  });

  test("a wrong amount", () => {
    world.savedOf(paid).amount = "12.4999999";
    const report = compare();
    expect(problems(report)).toEqual([["mismatch", "payment", A, "Wrong amount"]]);
    expect(report.lines[0]).toMatchObject({ ourAmount: "12.4999999", contractAmount: "12.5000000" });
  });

  test("a wrong currency", () => {
    world.savedOf(paid).asset = "USDC";
    expect(problems(compare())).toEqual([["mismatch", "payment", A, "Wrong currency"]]);
  });

  test("a wrong, a missing and an extra refund", () => {
    world.savedOf(refund).amount = "1.0000000";
    expect(problems(compare())).toEqual([["mismatch", "refund", C, "Wrong amount"]]);
    world.forget(refund);
    expect(problems(compare())).toEqual([["missing", "refund", C, "Not in our records"]]);
    world.saved.push({ ...refund }, { ...refund, id: "9999999999-1", contractInvoiceId: A, txHash: "e".repeat(64) });
    expect(problems(compare())).toEqual([["extra", "refund", A, "Not in the contract on this day"]]);
  });

  test("a duplicate payment", () => {
    world.saved.push({ ...paid, id: "9999999999-1" });
    expect(problems(compare())).toEqual([["duplicate", "payment", A, "Saved more than once in our records"]]);
  });

  test("a wrong wallet, invoice, transaction or time", () => {
    Object.assign(world.savedOf(paid), { payer: OTHER, txHash: "f".repeat(64), time: at("30T10:00"), contractInvoiceId: B });
    expect(problems(compare())[0]).toEqual(["mismatch", "payment", A, "Wrong invoice, Wrong wallet, Wrong transaction, Wrong time"]);
  });

  test("an invoice marked as paid by mistake, and a paid one that is not marked", () => {
    world.confirmed.push({ contractInvoiceId: "PL-EEEEEEEE", payer: OTHER, txHash: "e".repeat(64), ledger: 1, time: at("31T10:00") });
    world.confirmed = world.confirmed.filter((item) => item.contractInvoiceId !== A);
    expect(problems(compare()).map((item) => item.slice(0, 3))).toEqual([["missing", "invoice", A], ["extra", "invoice", "PL-EEEEEEEE"]]);
  });

  test("a wrong price of an invoice", () => {
    world.invoices.find((item) => item.contractInvoiceId === A).amount = "99.0000000";
    expect(problems(compare())).toEqual([["mismatch", "invoice", A, "Wrong price of the invoice"]]);
  });

  test("all at once: none of them hides another", () => {
    world.invoice("PL-DDDDDDDD");
    world.add("payment", "PL-DDDDDDDD", at("31T20:00"), { saved: false });
    world.saved.push({ ...paid, id: "9999999998-1" }, { ...paid, id: "9999999999-1", contractInvoiceId: "PL-EEEEEEEE", txHash: "e".repeat(64) });
    const [first, second] = world.network.filter((event) => event.contractInvoiceId === B);
    world.savedOf(first).amount = "6.0000000";
    world.savedOf(second).asset = "USDC";
    world.savedOf(refund).amount = "3.0000000";
    const report = compare();
    expect(report.counts).toEqual({ missing: 1, extra: 1, mismatch: 3, duplicate: 1, matched: 1 });
    expect(report.differences).toBe(6);
  });
});

describe("history that is older than our records", () => {
  const OLD = "PL-WEEKNNE1";

  test("is named, and is not a difference", () => {
    world.invoice(OLD, { amount: "50.0000000", registeredAt: at("22T17:00"), paidBefore: "5.0000000", refundedBefore: "1.0000000" });
    world.add("payment", OLD, at("31T16:00"), { amount: "10.0000000" });
    const report = compare();
    expect(report.differences).toBe(0);
    expect(report.lines.find((item) => item.contractInvoiceId === OLD)).toMatchObject({ result: "matched", note: "This invoice has history that is older than our records" });
  });

  test("does not hide a real difference on the same invoice", () => {
    world.invoice(OLD, { amount: "50.0000000", registeredAt: at("22T17:00"), paidBefore: "5.0000000", refundedBefore: "1.0000000" });
    const event = world.add("payment", OLD, at("31T16:00"), { amount: "10.0000000" });
    world.savedOf(event).amount = "9.0000000";
    expect(problems(compare())).toEqual([["mismatch", "payment", OLD, "Wrong amount"]]);
    world.forget(event);
    world.saved.push({ ...event, id: "9999999999-1", txHash: "e".repeat(64) });
    expect(problems(compare()).map(([result]) => result)).toEqual(["missing", "extra"]);
  });

  test("an invoice without activity on this day is not in the report", () => {
    world.invoice(OLD, { registeredAt: at("22T17:00"), paidBefore: "5.0000000" });
    expect(compare()).toMatchObject({ differences: 0, lines: expect.not.arrayContaining([expect.objectContaining({ contractInvoiceId: OLD })]) });
  });

  test("a new invoice has no such excuse: an earlier payment that we lost is a difference", () => {
    world.add("payment", A, at("30T09:00"), { saved: false, amount: "1.0000000" });
    expect(problems(compare())).toEqual([["mismatch", "total", A, expect.stringContaining("Total paid before this day")]]);
  });

  test("our records can never have more than the contract", () => {
    world.saved.push({ ...paid, id: "0000000000-1", txHash: "e".repeat(64), time: at("30T09:00") });
    expect(problems(compare())).toEqual([["mismatch", "total", A, expect.any(String)]]);
  });
});

describe("the contract's totals are from now, the report is from an older day", () => {
  test("later payments and refunds change nothing, not even one byte", () => {
    world.invoice("PL-DDDDDDDD", { amount: "50.0000000" });
    world.add("payment", "PL-DDDDDDDD", at("31T15:00"), { amount: "10.0000000" });
    const before = compare();
    world.add("payment", "PL-DDDDDDDD", "2027-01-01T08:00:00.000Z", { amount: "40.0000000" });
    world.add("refund", "PL-DDDDDDDD", "2027-01-02T08:00:00.000Z", { amount: "3.0000000" });
    world.add("refund", A, "2027-01-02T09:00:00.000Z", { amount: "12.5000000" });
    expect(compare()).toEqual(before);
    expect(before.differences).toBe(0);
  });

  test("a later payment that we lost belongs to its own day", () => {
    world.invoice("PL-DDDDDDDD", { amount: "50.0000000" });
    world.add("payment", "PL-DDDDDDDD", at("31T15:00"), { amount: "10.0000000" });
    world.add("payment", "PL-DDDDDDDD", "2027-01-01T08:00:00.000Z", { amount: "5.0000000", saved: false });
    expect(compare().differences).toBe(0);
    expect(problems(compare({ date: "2027-01-01" }))).toEqual([["missing", "payment", "PL-DDDDDDDD", "Not in our records"]]);
  });

  test("an invoice that was completed later is not 'not marked as paid' on the older day", () => {
    world.invoice("PL-DDDDDDDD");
    world.add("payment", "PL-DDDDDDDD", at("31T15:00"), { amount: "10.0000000" });
    world.add("payment", "PL-DDDDDDDD", "2027-01-01T08:00:00.000Z", { amount: "2.5000000" });
    expect(compare().differences).toBe(0);
  });

  test("older history and later payments together", () => {
    world.invoice("PL-DDDDDDDD", { amount: "50.0000000", registeredAt: at("22T17:00"), paidBefore: "5.0000000", refundedBefore: "1.0000000" });
    world.add("payment", "PL-DDDDDDDD", at("31T15:00"), { amount: "10.0000000" });
    const before = compare();
    world.add("payment", "PL-DDDDDDDD", "2027-01-01T08:00:00.000Z", { amount: "20.0000000" });
    world.add("refund", "PL-DDDDDDDD", "2027-01-01T09:00:00.000Z", { amount: "4.0000000" });
    expect(compare()).toEqual(before);
    expect(before.differences).toBe(0);
  });
});

describe("a report that cannot be made", () => {
  test("when Stellar leaves out a payment or a refund, whether we saved it or not", () => {
    for (const event of [paid, refund]) {
      const network = world.network.filter((item) => item !== event);
      refuses("EVENTS_INCOMPLETE", { network });
      refuses("EVENTS_INCOMPLETE", { network, saved: world.saved.filter((item) => item.id !== event.id) });
    }
    refuses("EVENTS_INCOMPLETE", { network: [] });
  });

  test("when Stellar leaves out a payment of an invoice from before the oldest event", () => {
    const states = world.states.map((state) => ({ ...state, registeredAt: at("28T12:00") }));
    refuses("EVENTS_INCOMPLETE", { states, windowStart: Date.parse(at("30T00:00")), network: world.network.filter((item) => item !== paid && Date.parse(item.time) >= Date.parse(at("30T00:00"))) });
  });

  test("when the contract's answer for an invoice is missing", () => {
    refuses("EVENTS_INCOMPLETE", { states: world.states.filter((state) => state.contractInvoiceId !== A) });
  });

  test("when the day is older than the events of Stellar", () => {
    refuses("EVENTS_GONE", { windowStart: Date.parse(at("31T00:01")) });
  });

  test("when our records started later, such as on a new or temporary database", () => {
    refuses("RECORDS_START_LATER", { since: { payments: at("31T00:01"), refunds: at("31T00:01") }, saved: [], confirmed: [] });
  });

  test("when there is a refund, but we were not saving refunds yet", () => {
    const since = { payments: at("28T00:00"), refunds: at("31T14:00") };
    refuses("RECORDS_START_LATER", { since });
    // Without a refund on that day, there is nothing that we could have missed.
    expect(compare({ since, date: "2026-12-30" }).differences).toBe(0);
  });
});
