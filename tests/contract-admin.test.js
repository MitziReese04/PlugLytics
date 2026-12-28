const { statusHtml, canRegister, shortAmount } = require("../public/contract-admin");

const ready = { enabled: true, available: true };
const row = (contract, changes = {}) => ({ id: 1, outstanding: 5, lockReason: null, contract: { status: "not_registered", ...contract }, ...changes });
const registered = { contractInvoiceId: "PL-7K3M9QXA", asset: "XLM", amount: "12.5000000" };

describe("contract status in the invoice list", () => {
  test("shows each status in plain words", () => {
    expect(statusHtml(row({}), ready)).toContain("Not registered");
    expect(statusHtml(row({ status: "submitting", ...registered }), ready)).toContain("Registering…");
    expect(statusHtml(row({ status: "registered", ...registered }), ready)).toMatch(/Registered.*PL-7K3M9QXA.*12\.5 XLM/);
    expect(statusHtml(row({ status: "paid", ...registered }), ready)).toContain("Paid");
  });

  test("does not say Not registered when we could not check", () => {
    expect(statusHtml(row({}), { enabled: true, available: false })).toContain("Could not check");
    expect(statusHtml(row({}), { enabled: false, available: false })).toContain("Not set up");
    expect(statusHtml(row({}), undefined)).toContain("Not set up");
    expect(statusHtml(row({ status: "registered", ...registered }), { enabled: true, available: false })).toContain("Registered");
  });

  test("never puts text from the server on the page as HTML", () => {
    expect(statusHtml(row({ status: "registered", ...registered, contractInvoiceId: "<img>" }), ready)).not.toContain("<img>");
  });

  test("amounts keep their whole numbers", () => {
    expect(["5.0000000", "12.5000000", "100.0000000", "0.0000001"].map(shortAmount)).toEqual(["5", "12.5", "100", "0.0000001"]);
  });
});

describe("the Register button", () => {
  test("is offered only when registering can work", () => {
    expect(canRegister(row({}), ready)).toBe(true);
    for (const status of ["submitting", "registered", "paid"]) expect(canRegister(row({ status }), ready)).toBe(false);
    expect(canRegister(row({}, { outstanding: 0 }), ready)).toBe(false);
    expect(canRegister(row({}, { lockReason: "pending_payment_request" }), ready)).toBe(false);
    expect(canRegister(row({}), { enabled: true, available: false })).toBe(false);
    expect(canRegister(row({}), undefined)).toBe(false);
  });
});
