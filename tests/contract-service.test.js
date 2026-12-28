jest.mock("../src/contract/client", () => ({ ...jest.requireActual("../src/contract/client"), createContractClient: jest.fn() }));
const db = require("../src/db");
const store = require("../src/contract/store");
const service = require("../src/contract/service");
const { ContractError, createContractClient } = require("../src/contract/client");
const { loadContractConfig } = require("../src/contract/config");
const { contractInvoiceId } = require("../src/contract/invoiceId");

const HASH = "a".repeat(64);
const invoice = db.prepare("SELECT id, student_id, term_id, issued_at FROM invoices ORDER BY id DESC LIMIT 1").get();
let config;
let id;
let inContract;
let result;
const client = {
  getInvoices: jest.fn(async (ids) => inContract.filter((item) => ids.includes(item.contractInvoiceId))),
  getResult: jest.fn(async () => result),
  send: jest.fn(async () => {}),
};
const registered = (changes = {}) => ({ contractInvoiceId: id, asset: "XLM", amount: "12.5000000", amountPaid: "0.0000000", registeredAt: "2026-12-29T00:00:00.000Z", ...changes });
const submit = (changes = {}) => service.submitRegistration({
  invoice, wanted: { contractInvoiceId: id, asset: "XLM", amount: "12.5000000" }, userId: null, client, config,
  checked: { hash: HASH, expiresAt: "2026-12-29T00:05:00.000Z" }, ...changes,
});
const offline = async () => { throw new ContractError("CONTRACT_UNAVAILABLE", "offline", { definite: false }); };

beforeEach(() => {
  process.env.CONTRACT_INVOICE_SECRET = "service-test-".padEnd(40, "x");
  config = loadContractConfig();
  id = contractInvoiceId(invoice, config);
  inContract = [];
  result = { status: "not_found", networkTime: Date.parse("2026-12-29T00:01:00.000Z") };
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  createContractClient.mockReturnValue(client);
});
afterEach(() => {
  console.error.mockRestore();
  delete process.env.CONTRACT_INVOICE_SECRET;
  db.prepare("DELETE FROM contract_invoices WHERE invoice_id = ?").run(invoice.id);
  db.prepare("DELETE FROM payment_requests WHERE invoice_id = ?").run(invoice.id);
});

describe("asking the contract", () => {
  test("is off without the private code, and asks nothing", async () => {
    delete process.env.CONTRACT_INVOICE_SECRET;
    expect(await service.sync([invoice])).toEqual({ enabled: false, available: false });
    expect(createContractClient).not.toHaveBeenCalled();
  });

  test("finds a registered or paid invoice again after a database reset", async () => {
    inContract = [registered()];
    expect(await service.sync([invoice])).toEqual({ enabled: true, available: true });
    expect(service.find(invoice.id)).toMatchObject({ status: "registered", contractInvoiceId: id, amount: "12.5000000" });
    inContract = [registered({ amountPaid: "12.5000000" })];
    await service.sync([invoice]);
    expect(service.find(invoice.id).status).toBe("paid");
  });

  test("a partly paid invoice is not shown as paid", async () => {
    inContract = [registered({ amountPaid: "12.4999999" })];
    await service.sync([invoice]);
    expect(service.find(invoice.id).status).toBe("registered");
  });

  test("an unreachable network changes nothing", async () => {
    client.getInvoices.mockImplementationOnce(offline);
    expect(await service.sync([invoice])).toEqual({ enabled: true, available: false });
    expect(service.find(invoice.id)).toEqual({ status: "not_registered" });
  });

  test.each([
    ["the SDK cannot be loaded", () => createContractClient.mockRejectedValue(Object.assign(new Error("require() of ES Module"), { code: "ERR_REQUIRE_ESM" }))],
    ["an answer is unexpected", () => client.getInvoices.mockRejectedValueOnce(new TypeError("broken"))],
  ])("when %s, the real error is logged and nothing is allowed", async (name, breakIt) => {
    breakIt();
    expect(await service.sync([invoice])).toEqual({ enabled: true, available: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/ERR_REQUIRE_ESM|broken/));
    breakIt();
    await expect(service.requireNotInContract(invoice.id)).rejects.toMatchObject({ code: "CONTRACT_UNAVAILABLE" });
  });
});

describe("a registration that was sent", () => {
  test("waits, then is registered when the contract has it", async () => {
    await submit();
    await service.sync([invoice]);
    expect(service.find(invoice.id).status).toBe("submitting");
    inContract = [registered()];
    await service.sync([invoice]);
    expect(service.find(invoice.id)).toMatchObject({ status: "registered", transactionHash: HASH });
  });

  test("is forgotten when it failed, or can no longer arrive", async () => {
    for (const answer of [{ status: "failed", networkTime: 0 }, { status: "not_found", networkTime: Date.parse("2026-12-29T00:05:01.000Z") }]) {
      await submit();
      result = answer;
      await service.sync([invoice]);
      expect(service.find(invoice.id).status).toBe("not_registered");
    }
  });

  test("is kept when it arrives at the last moment", async () => {
    await submit();
    result = { status: "not_found", networkTime: Date.parse("2026-12-29T00:06:00.000Z") };
    client.getInvoices.mockImplementationOnce(async () => []).mockImplementationOnce(async () => [registered()]);
    await service.sync([invoice]);
    expect(service.find(invoice.id).status).toBe("registered");
  });

  test("a definite refusal can be tried again, an unclear answer cannot", async () => {
    client.send.mockRejectedValueOnce(new ContractError("NOT_ACCEPTED", "no"));
    await expect(submit()).rejects.toMatchObject({ code: "NOT_ACCEPTED" });
    expect(store.find(invoice.id)).toBeUndefined();
    client.send.mockRejectedValueOnce(new ContractError("X", "maybe", { definite: false }));
    await expect(submit()).rejects.toMatchObject({ code: "X" });
    await expect(submit({ checked: { hash: "b".repeat(64), expiresAt: "2026-12-29T00:05:00.000Z" } })).rejects.toMatchObject({ code: "ALREADY_REGISTERED" });
  });
});

describe("never paid twice", () => {
  test.each(["pending", "completed"])("an invoice with a %s memo payment is not registered", async (status) => {
    db.prepare(`INSERT INTO payment_requests (id, invoice_id, amount, asset, memo, destination, status, tx_hash, amount_received, completed_at, ledger,
        quoted_rate, rate_source, invoice_currency, invoice_amount, created_at, expires_at)
      VALUES ('pay_service1', ?, '125.0000000', 'XLM', 'PL-SERVICE1', ?, ?, ?, ?, ?, ?,
        '2.5000000', 'manual', 'USD', '50.00', '2026-12-29T00:00:00.000Z', '2026-12-29T00:30:00.000Z')`)
      .run(invoice.id, config.treasury, status, ...(status === "completed" ? [HASH, "125.0000000", "2026-12-29T00:10:00.000Z", 1] : [null, null, null, null]));
    await expect(submit()).rejects.toMatchObject({ code: "MEMO_PAYMENT_EXISTS" });
    expect(client.send).not.toHaveBeenCalled();
    expect(store.find(invoice.id)).toBeUndefined();
  });

  test("an invoice in the contract is refused, also right after a database reset", async () => {
    inContract = [registered()];
    await expect(service.requireNotInContract(invoice.id)).rejects.toMatchObject({ code: "INVOICE_IN_CONTRACT" });
  });

  test("an invoice that is being registered is refused", async () => {
    await submit();
    await expect(service.requireNotInContract(invoice.id)).rejects.toMatchObject({ code: "INVOICE_IN_CONTRACT" });
  });

  test("when we cannot check, the answer is no", async () => {
    client.getInvoices.mockImplementationOnce(offline);
    await expect(service.requireNotInContract(invoice.id)).rejects.toMatchObject({ code: "CONTRACT_UNAVAILABLE" });
  });

  test("other invoices, and servers without the contract, continue as before", async () => {
    await expect(service.requireNotInContract(invoice.id)).resolves.toBeUndefined();
    delete process.env.CONTRACT_INVOICE_SECRET;
    await expect(service.requireNotInContract(invoice.id)).resolves.toBeUndefined();
  });
});
