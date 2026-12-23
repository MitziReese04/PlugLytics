const { countResults } = require("../public/tester-results");

const config = { notPeople: ["GADMIN", "GSTUDENT", "GBROWSER"], testerInvoices: ["PL-1", "PL-2"], teamInvoices: ["PL-3"], publicInvoices: ["PL-4"] };
const invoice = (id, ...payers) => ({ id, payers: payers.map(([address, payments]) => ({ address, payments })) });

describe("live results", () => {
  test("count different wallets and successful payments", () => {
    expect(countResults([invoice("PL-1", ["GA", 1]), invoice("PL-2", ["GA", 2], ["GB", 1]), invoice("PL-3")], config)).toEqual({ wallets: 2, payments: 4 });
  });

  test("leave out wallets that are not real people", () => {
    expect(countResults([invoice("PL-1", ["GADMIN", 1], ["GSTUDENT", 3], ["GBROWSER", 1], ["GA", 1])], config)).toEqual({ wallets: 1, payments: 1 });
  });

  test("include payments on the team invoices, and count a person only once", () => {
    expect(countResults([invoice("PL-1", ["GA", 1]), invoice("PL-3", ["GA", 1], ["GTEAM", 1])], config)).toEqual({ wallets: 2, payments: 3 });
  });

  test("include the public link, and count a person only once", () => {
    expect(countResults([invoice("PL-1", ["GA", 1]), invoice("PL-4", ["GA", 1]), invoice("PL-4", ["GB", 1])], config)).toEqual({ wallets: 2, payments: 3 });
  });

  test("leave out any other invoice", () => {
    expect(countResults([invoice("PL-OTHER", ["GA", 1])], config)).toEqual({ wallets: 0, payments: 0 });
  });
});
