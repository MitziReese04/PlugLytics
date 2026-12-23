const { allInvoiceIds, isFree, hasTested, pickInvoice } = require("../public/tester-pick");

const free = (id) => ({ id, paid: 0n, payers: [] });
const paid = (id, address, amount = 50n) => ({ id, paid: amount, payers: [{ address }] });
const PUBLIC = ["PL-1", "PL-2", "PL-3"];

describe("choosing an invoice for the public link", () => {
  test("only picks unpaid invoices from the public list", () => {
    const invoices = [free("PL-PRIVATE"), paid("PL-1", "GA"), free("PL-2"), paid("PL-3", "GB", 1n)];
    for (const random of [0, 0.5, 0.999]) expect(pickInvoice(invoices, PUBLIC, { random: () => random }).id).toBe("PL-2");
  });

  test("the choice is random, and can reach every invoice", () => {
    const invoices = PUBLIC.map(free);
    expect([0, 0.4, 0.999].map((value) => pickInvoice(invoices, PUBLIC, { random: () => value }).id)).toEqual(PUBLIC);
  });

  test("keeps the invoice on the screen, until someone else pays it", () => {
    const options = { keep: "PL-2", random: () => 0 };
    expect(pickInvoice(PUBLIC.map(free), PUBLIC, options).id).toBe("PL-2");
    expect(pickInvoice([free("PL-1"), paid("PL-2", "GB"), free("PL-3")], PUBLIC, options).id).toBe("PL-1");
  });

  test("does not offer an invoice we already lost", () => {
    expect(pickInvoice(PUBLIC.map(free), PUBLIC, { keep: "PL-1", skipped: new Set(["PL-1", "PL-2"]) }).id).toBe("PL-3");
  });

  test("says when none are left", () => {
    expect(pickInvoice(PUBLIC.map((id) => paid(id, "GA")), PUBLIC)).toBeNull();
    expect(pickInvoice([], PUBLIC)).toBeNull();
  });
});

test("a partly paid invoice is not free", () => {
  expect(isFree(free("PL-1"))).toBe(true);
  expect(isFree(paid("PL-1", "GA", 1n))).toBe(false);
});

test("a wallet that paid any of our invoices is recognized", () => {
  const invoices = [free("PL-1"), paid("PL-PRIVATE", "GA")];
  expect(hasTested(invoices, "GA")).toBe(true);
  expect(hasTested(invoices, "GB")).toBe(false);
  expect(hasTested(invoices, null)).toBe(false);
});

test("all three lists are checked", () => {
  expect(allInvoiceIds({ testerInvoices: ["A"], teamInvoices: ["B"], publicInvoices: ["C"] })).toEqual(["A", "B", "C"]);
});
