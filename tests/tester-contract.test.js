const { cleanInvoiceId, currencyOf, toInvoice, paymentProblem, whoPaid, createContract } = require("../public/tester-contract");
const messages = require("../public/tester-messages");

const invoice = (changes = {}) => ({ id: "PL-7K3M9QXA", due: 50n, paid: 0n, refunded: 0n, remaining: 50n, payers: [], ...changes });
const payers = (count) => Array.from({ length: count }, (_, index) => ({ address: `G${index}`, paid: 1n, refunded: 0n, payments: 1 }));

describe("invoice IDs", () => {
  test("small typing differences are fixed", () => {
    expect(cleanInvoiceId("  pl-7k3m9qxa ")).toBe("PL-7K3M9QXA");
  });

  test("anything else is refused", () => {
    for (const text of ["", null, undefined, "PL-", "7K3M9QXA", "PL-7K3M9QXAB", "PL-7K3M 9QX", "<script>"]) expect(cleanInvoiceId(text)).toBeNull();
  });
});

test("contract data becomes a simple invoice with the remaining amount", () => {
  const data = { asset: "CXLM", amount_due: 50n, paid: 20n, refunded: 5n, payers: { GA: { paid: 20n, refunded: 5n, payments: 2 } } };
  expect(toInvoice("PL-7K3M9QXA", data)).toEqual({
    id: "PL-7K3M9QXA", asset: "CXLM", due: 50n, paid: 20n, refunded: 5n, remaining: 30n,
    payers: [{ address: "GA", paid: 20n, refunded: 5n, payments: 2 }],
  });
});

test("the currency is what the contract says, and an unknown token has none", () => {
  const config = require("../public/tester-config");
  expect([config.xlmAssetId, config.usdcAssetId, "COTHER", undefined].map((asset) => currencyOf({ asset }, config))).toEqual(["XLM", "USDC", null, null]);
});

test("problems are found before the wallet opens", () => {
  expect(paymentProblem(null, "G")).toBe("INVOICE_NOT_FOUND");
  expect(paymentProblem(invoice({ remaining: 0n }), "G")).toBe("ALREADY_PAID");
  expect(paymentProblem(invoice({ payers: payers(10) }), "GNEW")).toBe("TOO_MANY_PAYERS");
  expect(paymentProblem(invoice({ payers: payers(10) }), "G3")).toBeNull();
  expect(paymentProblem(invoice(), "G")).toBeNull();
});

test("a wallet that already paid is recognized", () => {
  const paid = invoice({ remaining: 0n, payers: payers(2) });
  expect(whoPaid(paid, "G1")).toBe("me");
  expect(whoPaid(paid, "GNEW")).toBe("someone else");
  expect(whoPaid(paid, null)).toBe("unknown");
});

describe("sending a payment", () => {
  // A stand-in for the Stellar library: a "transaction" is just its text.
  const transaction = (text, seconds = 300) => ({ hash: () => Uint8Array.from(Buffer.from(text)), timeBounds: { maxTime: String(Math.floor(Date.now() / 1000) + seconds) } });
  const sdk = { TransactionBuilder: { fromXDR: (text) => transaction(text) } };
  const contract = (server) => createContract(sdk, {}, messages, server);
  const payment = (seconds) => ({ transaction: transaction("pay", seconds) });
  beforeEach(() => { jest.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { jest.restoreAllMocks(); });

  test("gives back the hash", async () => {
    const sent = await contract({ sendTransaction: async () => ({ status: "PENDING" }) }).send(payment(), "pay");
    expect(sent.hash).toBe(Buffer.from("pay").toString("hex"));
  });

  test("refuses a transaction that is not the one we prepared, and a late one", async () => {
    const sendTransaction = jest.fn();
    await expect(contract({ sendTransaction }).send(payment(), "other")).rejects.toMatchObject({ code: "NOT_SENT" });
    await expect(contract({ sendTransaction }).send(payment(-5), "pay")).rejects.toMatchObject({ code: "EXPIRED" });
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  test("explains why Testnet refused it", async () => {
    const refused = (answer) => contract({ sendTransaction: async () => answer }).send(payment(), "pay");
    await expect(refused({ status: "TRY_AGAIN_LATER" })).rejects.toMatchObject({ code: "BUSY" });
    await expect(refused({ status: "ERROR", errorResult: { type: "txTooLate", fee: 1n } })).rejects.toMatchObject({ code: "EXPIRED" });
    await expect(refused({ status: "ERROR", errorResult: "txInsufficientBalance" })).rejects.toMatchObject({ code: "LOW_BALANCE" });
    const usdcPayment = contract({ sendTransaction: async () => ({ status: "ERROR", errorResult: "txInsufficientBalance" }) }).send({ ...payment(), currency: "USDC" }, "pay");
    await expect(usdcPayment).rejects.toMatchObject({ code: "USDC_LOW_XLM" }); // The fee is in XLM.
    await expect(refused({ status: "ERROR" })).rejects.toMatchObject({ code: "NOT_SENT" });
  });

  test("if the internet drops while sending, the result is checked instead of guessed", async () => {
    const sent = await contract({ sendTransaction: async () => { throw new Error("Failed to fetch"); } }).send(payment(), "pay");
    expect(sent.hash).toBeTruthy();
  });

  test("waits for the real result, and never guesses", async () => {
    const result = (answer, expiresAt = Date.now() + 1000) => contract({ getTransaction: async () => answer }).waitForResult({ hash: "h", expiresAt }, 0);
    await expect(result({ status: "SUCCESS" })).resolves.toBeUndefined();
    await expect(result({ status: "FAILED" })).rejects.toMatchObject({ code: "PAYMENT_FAILED" });
    await expect(result({ status: "NOT_FOUND" })).rejects.toMatchObject({ code: "RESULT_UNKNOWN" });
    await expect(result({ status: "NOT_FOUND" }, Date.now() - 120000)).rejects.toMatchObject({ code: "EXPIRED" });
    const offline = contract({ getTransaction: async () => { throw new Error("Failed to fetch"); } });
    await expect(offline.waitForResult({ hash: "h", expiresAt: 0 }, 0)).rejects.toMatchObject({ code: "RESULT_UNKNOWN" });
  }, 20000);
});
