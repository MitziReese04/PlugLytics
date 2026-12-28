const { actionHtml, paidHtml, remaining, createPanel } = require("../public/contract-pay");

const contract = { status: "registered", contractInvoiceId: "PL-7K3M9QXA", asset: "USDC", amount: "5.0000000", amountPaid: "0.0000000" };
const ready = { enabled: true, available: true };

describe("what a student can do with an unpaid invoice", () => {
  test("a registered invoice is paid through the contract, never with a memo", () => {
    expect(actionHtml({ id: 1, contract }, ready)).toContain('data-pay-contract="1"');
    expect(actionHtml({ id: 1, contract }, { enabled: true, available: false })).toContain("data-pay-contract");
  });

  test("while we cannot be sure, no payment is offered", () => {
    expect(actionHtml({ id: 1, contract: { status: "submitting" } }, ready)).not.toContain("<button");
    expect(actionHtml({ id: 1, contract: { status: "not_registered" } }, { enabled: true, available: false })).not.toContain("<button");
  });

  test("other invoices keep the memo payment", () => {
    expect(actionHtml({ id: 1, contract: { status: "not_registered" } }, ready)).toBeNull();
    expect(actionHtml({ id: 1 }, { enabled: false, available: false })).toBeNull();
  });

  test("the amount left is exact", () => {
    expect(remaining(contract)).toBe("5");
    expect(remaining({ amount: "12.5000000", amountPaid: "0.0000001" })).toBe("12.4999999");
    expect(remaining({ amount: "100.0000000", amountPaid: "99.5000000" })).toBe("0.5");
  });
});

describe("the Pay panel", () => {
  const prepared = { asset: "USDC", amount: "5.0000000", maximumFee: "0.0154225", contractInvoiceId: "PL-7K3M9QXA", transaction: "unsigned", walletAddress: "GME" };
  let elements;
  let api;
  let answers;
  let wallet;
  let reload;
  let panel;
  const fail = (code) => Object.assign(new Error(`Explained ${code}`), { code });
  const settle = async () => { for (let i = 0; i < 400; i += 1) await Promise.resolve(); };
  const click = async (id) => { elements[id].on.click(); await settle(); };
  const message = () => elements.contractPayMessage.textContent;
  const button = () => (elements.contractPaySubmit.hidden ? null : elements.contractPaySubmit.textContent);
  const calls = (part) => api.mock.calls.filter(([path]) => path.includes(part)).length;

  beforeEach(() => {
    elements = {};
    const element = (id) => {
      elements[id] = elements[id] || { on: {}, hidden: true, classList: { toggle() {} }, scrollIntoView() {}, addEventListener(name, run) { this.on[name] = run; } };
      return elements[id];
    };
    answers = {
      "allow-usdc/prepare": () => ({ transaction: "permission", walletAddress: "GME" }),
      "allow-usdc/submit": () => ({ transactionHash: "trust", expiresAt: "2026-12-29T00:05:00.000Z" }),
      prepare: () => prepared,
      submit: () => ({ transactionHash: "abc", expiresAt: "2026-12-29T00:05:00.000Z" }),
      transaction: () => ({ status: "paid", transactionStatus: "success", networkTime: "2026-12-29T00:01:00.000Z" }),
    };
    api = jest.fn(async (path) => ({ data: answers[Object.keys(answers).find((key) => path.includes(key))]() }));
    wallet = { connect: jest.fn(async () => "GME"), sign: jest.fn(async () => "signed") };
    reload = jest.fn(async () => {});
    panel = createPanel({ api, wallet, element, reload, pause: async () => {} });
    panel.open({ id: 7, contract });
  });

  test("shows the amount, asset and fee before the wallet opens", async () => {
    expect(elements.contractPayDetails.innerHTML).toContain("5 USDC");
    await click("contractPayConnect");
    expect(elements.contractPayDetails.innerHTML).toMatch(/5 USDC.*0\.0154225 XLM or less.*PL-7K3M9QXA/s);
    expect(button()).toBe("Pay 5 USDC");
    expect(wallet.sign).not.toHaveBeenCalled();
  });

  test("pays once, and thanks only after the contract confirmed", async () => {
    await click("contractPayConnect");
    await click("contractPaySubmit");
    expect(message()).toContain("confirmed by the contract");
    expect(elements.contractPayDetails.innerHTML).toContain("https://stellar.expert/explorer/testnet/tx/abc");
    expect(button()).toBeNull();
    expect(elements.contractPayConnect.hidden).toBe(true);
    expect(calls("submit")).toBe(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("a refused signature sends nothing, and can be tried again", async () => {
    await click("contractPayConnect");
    wallet.sign.mockRejectedValueOnce(fail("WALLET_REFUSED"));
    await click("contractPaySubmit");
    expect(message()).toBe("Explained WALLET_REFUSED");
    expect(calls("submit")).toBe(0);
    expect(button()).toBe("Check again");
    await click("contractPaySubmit");
    expect(button()).toBe("Pay 5 USDC");
  });

  test("an unknown result never offers a second payment, only another check", async () => {
    answers.transaction = () => ({ status: "registered", transactionStatus: "not_found", networkTime: "2026-12-29T00:01:00.000Z" });
    await click("contractPayConnect");
    await click("contractPaySubmit");
    expect(message()).toContain("Do not pay again");
    expect(button()).toBe("Check again");
    answers.transaction = () => ({ status: "paid", transactionStatus: "success", networkTime: "2026-12-29T00:02:00.000Z" });
    await click("contractPaySubmit");
    expect(message()).toContain("confirmed by the contract");
    expect(calls("submit")).toBe(1);
    expect(wallet.sign).toHaveBeenCalledTimes(1);
  });

  test("tells apart: too late, refused, and paid by someone else", async () => {
    const outcomes = [
      [{ status: "registered", transactionStatus: "not_found", networkTime: "2026-12-29T00:06:00.000Z" }, "nothing was paid"],
      [{ status: "registered", transactionStatus: "failed", networkTime: "2026-12-29T00:01:00.000Z" }, "was not paid"],
      [{ status: "paid", transactionStatus: "failed", networkTime: "2026-12-29T00:01:00.000Z" }, "Someone else paid"],
    ];
    for (const [answer, text] of outcomes) {
      answers.transaction = () => answer;
      panel.open({ id: 7, contract });
      if (!button()) await settle();
      if (!button()) await click("contractPayConnect");
      await click("contractPaySubmit");
      expect(message()).toContain(text);
    }
  });

  test("helps when the wallet does not accept USDC yet, then continues to the payment", async () => {
    answers.prepare = () => { throw fail("USDC_NOT_ALLOWED"); };
    await click("contractPayConnect");
    expect(button()).toBe("Allow USDC");
    answers.prepare = () => prepared;
    await click("contractPaySubmit");
    expect(wallet.sign).toHaveBeenCalledWith("permission", "GME");
    expect(button()).toBe("Pay 5 USDC");
  });

  test("links to free test money when there is not enough", async () => {
    answers.prepare = () => { throw fail("NOT_ENOUGH_USDC"); };
    await click("contractPayConnect");
    expect(elements.contractPayDetails.innerHTML).toContain("https://faucet.circle.com");
    answers.prepare = () => { throw fail("WALLET_EMPTY"); };
    await click("contractPaySubmit");
    expect(elements.contractPayDetails.innerHTML).toContain("https://friendbot.stellar.org/?addr=GME");
  });

  test("an invoice that was paid meanwhile offers no payment", async () => {
    answers.prepare = () => { throw fail("ALREADY_PAID"); };
    await click("contractPayConnect");
    expect(button()).toBeNull();
    expect(elements.contractPayConnect.hidden).toBe(true);
    expect(reload).toHaveBeenCalled();
  });
});

test("a paid invoice links to its payment only when the transaction is known", () => {
  expect(paidHtml({ id: 1, contract: { payment: { transactionHash: "a".repeat(64) } } })).toContain(`https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`);
  for (const contract of [undefined, {}, { payment: null }, { payment: { transactionHash: null } }]) expect(paidHtml({ id: 1, contract })).toBeNull();
});
