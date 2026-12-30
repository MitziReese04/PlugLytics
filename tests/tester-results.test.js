const { countResults, loadResults } = require("../public/tester-results");

const config = { notPeople: ["GADMIN0000", "GBROWSER00"], testerInvoices: ["PL-1", "PL-2"], teamInvoices: ["PL-3"], publicInvoices: ["PL-4"] };
const DASHBOARD = "PL-9"; // Not on any list of the /pay page.
let number = 0;
const pay = (invoiceId, wallet, more = {}) => {
  number += 1;
  return { hash: String(number).padStart(64, "0"), paidAt: "2026-12-29T00:00:00Z", wallet, invoiceId, asset: "XLM", amount: 50000000n, ...more };
};
const invoice = (id, ...payers) => ({ id, payers: payers.map(([address, payments]) => ({ address, payments })) });
const totals = ({ wallets, payments, complete }) => ({ wallets, payments, complete });

describe("live results", () => {
  test("count the tester page, the private and team links, and the student dashboard", () => {
    const payments = [pay("PL-1", "GA00000001"), pay("PL-3", "GB00000002"), pay("PL-4", "GC00000003"), pay(DASHBOARD, "GD00000004")];
    const saved = payments.map(({ invoiceId, wallet }) => invoice(invoiceId, [wallet, 1]));
    expect(totals(countResults(payments, saved, config))).toEqual({ wallets: 4, payments: 4, complete: true });
  });

  test("count a wallet once, even when it paid on both pages", () => {
    const payments = [pay("PL-1", "GA00000001"), pay(DASHBOARD, "GA00000001")];
    expect(totals(countResults(payments, [], config))).toEqual({ wallets: 1, payments: 2, complete: true });
  });

  test("count every part when a wallet pays an invoice in parts", () => {
    const payments = [pay(DASHBOARD, "GA00000001"), pay(DASHBOARD, "GA00000001")];
    expect(totals(countResults(payments, [invoice(DASHBOARD, ["GA00000001", 2])], config))).toEqual({ wallets: 1, payments: 2, complete: true });
  });

  test("leave out our automated tests, in the totals and in the list", () => {
    const results = countResults([pay(DASHBOARD, "GBROWSER00"), pay("PL-1", "GA00000001")], [invoice(DASHBOARD, ["GBROWSER00", 1]), invoice("PL-2", ["GADMIN0000", 3])], config);
    expect(totals(results)).toEqual({ wallets: 1, payments: 1, complete: true });
    expect(results.newest).toHaveLength(1);
  });

  test("still count a past payment when the contract's saved invoice has expired", () => {
    expect(totals(countResults([pay(DASHBOARD, "GA00000001")], [], config))).toEqual({ wallets: 1, payments: 1, complete: true });
  });

  test("believe the contract when the history misses a payment, and say that the list is not complete", () => {
    expect(totals(countResults([], [invoice("PL-1", ["GA00000001", 1])], config))).toEqual({ wallets: 1, payments: 1, complete: false });
  });

  test("the list has the 10 newest payments, newest first, and where they were made", () => {
    const payments = Array.from({ length: 12 }, (_, index) => pay(index === 11 ? DASHBOARD : "PL-4", "GA00000001", { paidAt: `2026-12-${10 + index}T00:00:00Z` }));
    const { newest } = countResults(payments, [], config);
    expect(newest).toHaveLength(10);
    expect(newest[0]).toMatchObject({ paidAt: "2026-12-21T00:00:00Z", source: "Student dashboard" });
    expect(newest[1]).toMatchObject({ paidAt: "2026-12-20T00:00:00Z", source: "Tester page" });
  });

  test("the list has only a short wallet address, and no invoice", () => {
    const [row] = countResults([pay(DASHBOARD, "GABCDEFGHWXYZ")], [], config).newest;
    expect(Object.keys(row).sort()).toEqual(["amount", "asset", "hash", "paidAt", "source", "wallet"]);
    expect(row.wallet).toBe("GABC...WXYZ");
  });
});

describe("loading the results", () => {
  const load = (changes = {}) => loadResults({
    getPayments: async () => ({ payments: [pay(DASHBOARD, "GA00000001")], ledger: 100 }),
    getInvoices: async (ids) => ids.map((id) => invoice(id)), getLatestLedger: async () => 101, config, wait: async () => {}, ...changes,
  });

  test("asks the contract about the /pay invoices and every paid dashboard invoice", async () => {
    const asked = [];
    await load({ getInvoices: async (ids) => { asked.push(...ids); return []; } });
    expect(asked).toEqual(["PL-1", "PL-2", "PL-3", "PL-4", DASHBOARD]);
  });

  test("asks in groups of at most 200", async () => {
    const sizes = [];
    const payments = Array.from({ length: 250 }, (_, index) => pay(`PL-X${index}`, "GA00000001"));
    await load({ getPayments: async () => ({ payments, ledger: 100 }), getInvoices: async (ids) => { sizes.push(ids.length); return []; } });
    expect(sizes).toEqual([200, 54]);
  });

  test("any part that cannot load is an error, never a smaller number", async () => {
    const fail = async () => { throw new Error("down"); };
    for (const part of ["getPayments", "getInvoices", "getLatestLedger"]) await expect(load({ [part]: fail })).rejects.toThrow("down");
  });

  test("an old history is an error, never shown as new", async () => {
    await expect(load({ getLatestLedger: async () => 125 })).rejects.toThrow("ledger 100");
    for (const ledger of [0, NaN]) await expect(load({ getPayments: async () => ({ payments: [], ledger }) })).rejects.toThrow("history");
  });

  test("waits for a payment from a moment ago to appear in the history", async () => {
    let asked = 0;
    const late = pay("PL-1", "GA00000001");
    const getPayments = async () => { asked += 1; return { payments: asked < 3 ? [] : [late], ledger: 100 }; };
    const getInvoices = async () => [invoice("PL-1", ["GA00000001", 1])];
    expect(totals(await load({ getPayments, getInvoices }))).toEqual({ wallets: 1, payments: 1, complete: true });
    expect(asked).toBe(3);
  });

  test("stops waiting after 4 tries, and says that the list is not complete", async () => {
    let asked = 0;
    const getPayments = async () => { asked += 1; return { payments: [], ledger: 100 }; };
    expect(totals(await load({ getPayments, getInvoices: async () => [invoice("PL-1", ["GA00000001", 1])] }))).toEqual({ wallets: 1, payments: 1, complete: false });
    expect(asked).toBe(4);
  });
});
