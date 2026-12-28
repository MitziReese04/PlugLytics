const { statusHtml, noticeText, canRegister, shortAmount } = require("../public/contract-admin");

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

  test("says clearly that registering is paused, only when we could not check", () => {
    expect(noticeText({ enabled: true, available: false })).toContain("Registering and editing invoices are paused");
    for (const state of [ready, { enabled: false, available: false }, undefined]) expect(noticeText(state)).toBe("");
  });

  test("a paid invoice has nothing to register, so it shows no warning", () => {
    expect(statusHtml(row({}, { outstanding: 0 }), ready)).not.toContain("Not registered");
    expect(statusHtml(row({ status: "paid", ...registered }, { outstanding: 0 }), ready)).toContain("Paid");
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

describe("the Register panel", () => {
  const { createPanel } = require("../public/contract-admin");
  const prepared = {
    contractInvoiceId: "PL-7K3M9QXA", asset: "USDC", amount: "5.0000000", rate: "1.0000000", invoiceAmount: "5.00", invoiceCurrency: "USD",
    maximumFee: "0.0294437", transaction: "unsigned", walletAddress: "GADMIN",
  };
  let elements;
  let answers;
  let api;
  let wallet;
  let reload;
  let panel;
  const settle = async () => { for (let i = 0; i < 50; i += 1) await Promise.resolve(); };
  const click = async (id) => { elements[id].on.click(); await settle(); };
  const message = () => elements.registerMessage.textContent;
  const fail = (code, details) => Object.assign(new Error(`Explained ${code}`), { code, details });

  beforeEach(async () => {
    elements = {};
    const element = (id) => {
      elements[id] = elements[id] || {
        on: {}, value: "USDC", hidden: true, classList: { toggle() {} }, scrollIntoView() {}, addEventListener(name, run) { this.on[name] = run; },
      };
      return elements[id];
    };
    answers = { prepare: () => prepared, submit: () => ({ status: "submitting", transactionHash: "abc" }), check: () => ({ status: "registered" }) };
    api = jest.fn(async (path) => ({ data: answers[/prepare|submit/.exec(path)?.[0] || "check"]() }));
    wallet = { connect: jest.fn(async () => "GADMIN"), sign: jest.fn(async () => "signed") };
    reload = jest.fn(async () => {});
    panel = createPanel({ api, wallet, element, reload, pause: async () => {} });
    panel.open(2002);
  });

  test("shows the amount and fee before the wallet is asked to sign", async () => {
    await click("registerConnect");
    expect(elements.registerDetails.innerHTML).toMatch(/PL-7K3M9QXA.*5 USDC.*0\.0294437 XLM/s);
    expect(wallet.sign).not.toHaveBeenCalled();
    expect(elements.registerSubmit.hidden).toBe(false);
  });

  test("registers, then waits until the contract confirms", async () => {
    let checks = 0;
    answers.check = () => ({ status: (checks += 1) < 3 ? "submitting" : "registered" });
    await click("registerConnect");
    await click("registerSubmit");
    await settle();
    expect(message()).toContain("is registered");
    expect(checks).toBe(3);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("a refused signature or the wrong wallet sends nothing", async () => {
    await click("registerConnect");
    wallet.sign.mockRejectedValueOnce(fail("WALLET_REFUSED"));
    await click("registerSubmit");
    expect(message()).toBe("Explained WALLET_REFUSED");
    answers.prepare = () => { throw fail("WRONG_ADMIN_WALLET", { adminWallet: "GRIGHT" }); };
    await click("registerConnect");
    expect(elements.registerDetails.innerHTML).toContain("GRIGHT");
    expect(elements.registerSubmit.hidden).toBe(true);
    expect(api.mock.calls.some(([path]) => path.includes("submit"))).toBe(false);
  });

  test("a failed transaction and an unknown result are not shown as done", async () => {
    answers.check = () => ({ status: "not_registered", transactionStatus: "failed" });
    await click("registerConnect");
    await click("registerSubmit");
    expect(message()).toContain("Nothing was registered");
    answers.check = () => { throw fail("CONTRACT_UNAVAILABLE"); };
    await click("registerConnect");
    await click("registerSubmit");
    for (let i = 0; i < 10; i += 1) await settle();
    expect(message()).toContain("We do not know the result yet");
  });

  test("a late answer for another invoice is ignored", async () => {
    let finish;
    wallet.connect.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await click("registerConnect");
    panel.open(2003);
    finish("GADMIN");
    await settle();
    expect(api).not.toHaveBeenCalled();
    expect(elements.registerHeading.textContent).toBe("Register invoice #2003");
  });
});
