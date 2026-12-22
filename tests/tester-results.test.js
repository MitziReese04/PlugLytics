const { countResults } = require("../public/tester-results");

const config = { projectWallets: ["GADMIN", "GSTUDENT"], teamWallets: ["GTEAM"], testerInvoices: ["PL-1", "PL-2", "PL-3"] };
const invoice = (id, ...payers) => ({ id, payers: payers.map(([address, payments]) => ({ address, payments })) });

describe("live results", () => {
  test("count different wallets and successful payments", () => {
    expect(countResults([invoice("PL-1", ["GA", 1]), invoice("PL-2", ["GA", 2], ["GB", 1]), invoice("PL-3")], config)).toEqual({ wallets: 2, payments: 4 });
  });

  test("leave out our own wallets and the team's wallets", () => {
    expect(countResults([invoice("PL-1", ["GADMIN", 1], ["GSTUDENT", 3], ["GTEAM", 1], ["GA", 1])], config)).toEqual({ wallets: 1, payments: 1 });
  });

  test("leave out invoices that are not for testers", () => {
    expect(countResults([invoice("PL-TEAM", ["GA", 1])], config)).toEqual({ wallets: 0, payments: 0 });
  });
});
