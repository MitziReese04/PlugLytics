jest.mock("../src/contract/client", () => ({ ...jest.requireActual("../src/contract/client"), createContractClient: jest.fn() }));
const request = require("supertest");
const app = require("../src/app");
const db = require("../src/db");
const { ContractError, createContractClient } = require("../src/contract/client");
const { loadContractConfig } = require("../src/contract/config");

const HASH = "c".repeat(64);
const student = db.prepare("SELECT s.id FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = 'student@pluglytics.local'").get();
const term = db.prepare("SELECT id FROM terms WHERE is_current = 1").get();
const saved = { ...process.env };
const tokens = {};
let config;
let inContract;
let invoiceId;
const client = {
  getInvoices: jest.fn(async (ids) => inContract.filter((item) => ids.includes(item.contractInvoiceId))),
  prepareRegistration: jest.fn(async () => ({ transaction: "unsigned", maximumFee: "0.0294437" })),
  checkRegistration: jest.fn(() => ({ hash: HASH, expiresAt: new Date(Date.now() + 300000).toISOString() })),
  send: jest.fn(async () => {}),
  getResult: jest.fn(async () => ({ status: "not_found", networkTime: Date.now() })),
};
const call = (method, path, body, role = "admin") => {
  const sent = request(app)[method](`/api/v1/contract-invoices/${path}`).set("Authorization", `Bearer ${tokens[role]}`);
  return body ? sent.send(body) : sent;
};
const prepare = (body = {}) => call("post", `${invoiceId}/prepare`, { asset: "USDC", walletAddress: config.admin, ...body });
const submit = (body = {}) => call("post", `${invoiceId}/submit`, { asset: "USDC", signedTransaction: "signed", ...body });
function addMemoRequest(expiresAt) {
  db.prepare(`INSERT INTO payment_requests (id, invoice_id, amount, asset, memo, destination, status, quoted_rate, rate_source, invoice_currency, invoice_amount, created_at, expires_at)
    VALUES ('pay_routes1', ?, '12.5000000', 'XLM', 'PL-ROUTES1', ?, 'pending', '2.5000000', 'manual', 'USD', '5.00', '2025-01-01T00:00:00.000Z', ?)`).run(invoiceId, config.treasury, expiresAt);
}

beforeAll(async () => {
  for (const role of ["admin", "student", "instructor"]) {
    tokens[role] = (await request(app).post("/api/v1/auth/login").send({ email: `${role}@pluglytics.local`, password: "Demo123!" })).body.data.token;
  }
});
beforeEach(() => {
  process.env.CONTRACT_INVOICE_SECRET = "routes-test-".padEnd(40, "x");
  config = loadContractConfig();
  inContract = [];
  jest.clearAllMocks();
  createContractClient.mockReturnValue(client);
  invoiceId = Number(db.prepare("INSERT INTO invoices (student_id, term_id, amount, issued_at, due_at) VALUES (?, ?, 5, '2026-12-29T00:00:00Z', '2099-01-01T00:00:00Z')").run(student.id, term.id).lastInsertRowid);
});
afterEach(() => {
  process.env = { ...saved };
  for (const table of ["contract_invoices", "payment_requests", "payments"]) db.prepare(`DELETE FROM ${table} WHERE invoice_id = ?`).run(invoiceId);
  db.prepare("DELETE FROM invoices WHERE id = ?").run(invoiceId);
});

describe("preparing a registration", () => {
  test("uses the fixed school rate, and an ID that shows nothing about the student", async () => {
    const usdc = await prepare();
    expect(usdc.status).toBe(200);
    expect(usdc.body.data).toMatchObject({ asset: "USDC", amount: "5.0000000", transaction: "unsigned", maximumFee: "0.0294437", invoiceAmount: "5.00" });
    expect(usdc.body.data.contractInvoiceId).toMatch(/^PL-[A-Z2-9]{8}$/);
    expect((await prepare({ asset: "XLM" })).body.data).toMatchObject({ amount: "12.5000000", contractInvoiceId: usdc.body.data.contractInvoiceId });
    expect(client.prepareRegistration.mock.calls[0][0]).not.toHaveProperty("studentId");
  });

  test("only admins can use it", async () => {
    for (const role of ["student", "instructor"]) expect((await call("post", `${invoiceId}/prepare`, {}, role)).status).toBe(403);
    expect((await request(app).post(`/api/v1/contract-invoices/${invoiceId}/prepare`)).status).toBe(401);
  });

  test("another wallet is refused, with the address of the right one", async () => {
    const response = await prepare({ walletAddress: config.treasury });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({ code: "WRONG_ADMIN_WALLET", details: { adminWallet: config.admin } });
    expect(client.prepareRegistration).not.toHaveBeenCalled();
  });

  test("wrong input, unknown invoices and a missing private code are refused", async () => {
    expect((await prepare({ asset: "BTC" })).status).toBe(400);
    expect((await prepare({ amount: "1" })).status).toBe(400);
    expect((await call("get", "999999")).status).toBe(404);
    delete process.env.CONTRACT_INVOICE_SECRET;
    expect((await prepare()).body.error.code).toBe("CONTRACT_NOT_CONFIGURED");
  });

  test("a paid invoice has nothing to register, and a part payment lowers the amount", async () => {
    const pay = (amount) => db.prepare("INSERT INTO payments (invoice_id, amount, method, paid_at) VALUES (?, ?, 'cash', '2026-12-29T00:00:00Z')").run(invoiceId, amount);
    pay(2);
    expect((await prepare()).body.data.amount).toBe("3.0000000");
    pay(3);
    expect((await prepare()).body.error.code).toBe("INVOICE_NOTHING_DUE");
  });

  test("an open memo payment stops it", async () => {
    addMemoRequest("2099-01-01T00:00:00.000Z");
    expect((await prepare()).body.error.code).toBe("MEMO_PAYMENT_EXISTS");
    expect((await submit()).body.error.code).toBe("MEMO_PAYMENT_EXISTS");
    expect(client.send).not.toHaveBeenCalled();
  });

  test("an old memo payment that cannot be checked stops it too", async () => {
    addMemoRequest("2025-01-01T00:30:00.000Z");
    for (const name of Object.keys(process.env)) if (name.startsWith("SANDBOX_")) delete process.env[name];
    expect((await prepare()).body.error.code).toBe("MEMO_PAYMENT_UNCHECKED");
    expect((await submit()).body.error.code).toBe("MEMO_PAYMENT_UNCHECKED");
  });

  test("an unreachable network gives a clear answer", async () => {
    client.getInvoices.mockRejectedValueOnce(new ContractError("CONTRACT_UNAVAILABLE", "offline", { definite: false }));
    expect((await prepare()).status).toBe(502);
  });
});

describe("memo payments of a registered invoice", () => {
  const stellarSettings = {
    STELLAR_ENV: "sandbox", SANDBOX_MERCHANT_PUBLIC_KEY: "GDOW2MNFWMSTEIEWB36Y4WOXPJ4KT7JO2S47JM7TLQCBHYUG7FDLIMK4",
    SANDBOX_MERCHANT_SECRET_KEY: `S${"A".repeat(55)}`, SANDBOX_WEBHOOK_SIGNING_SECRET: "test-webhook-secret",
  };
  const payByMemo = () => request(app).post("/api/v1/payments").set("Authorization", `Bearer ${tokens.student}`).send({ invoiceId });
  const requests = () => db.prepare("SELECT COUNT(*) n FROM payment_requests WHERE invoice_id = ?").get(invoiceId).n;
  const inContractNow = async () => {
    const { contractInvoiceId } = (await prepare()).body.data;
    inContract = [{ contractInvoiceId, asset: "USDC", amount: "5.0000000", amountPaid: "0.0000000", registeredAt: "2026-12-29T00:00:00.000Z" }];
  };
  beforeEach(() => Object.assign(process.env, stellarSettings));

  test("still work for an invoice that is not registered", async () => {
    expect((await payByMemo()).status).toBe(201);
    expect((await submit()).body.error.code).toBe("MEMO_PAYMENT_EXISTS");
  });

  test("are refused, also after our database forgot the registration", async () => {
    await inContractNow();
    const response = await payByMemo();
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("INVOICE_IN_CONTRACT");
    expect(requests()).toBe(0);
  });

  test("are refused while the registration is on its way", async () => {
    await submit();
    expect((await payByMemo()).body.error.code).toBe("INVOICE_IN_CONTRACT");
    expect(requests()).toBe(0);
  });

  test("are refused when the contract cannot be checked", async () => {
    client.getInvoices.mockRejectedValueOnce(new ContractError("CONTRACT_UNAVAILABLE", "offline", { definite: false }));
    expect((await payByMemo()).status).toBe(503);
    expect(requests()).toBe(0);
  });

  test("a student who clicks twice still gets one memo payment", async () => {
    const answers = await Promise.all([payByMemo(), payByMemo()]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(requests()).toBe(1);
  });

  test("paying and registering at the same moment: only one wins", async () => {
    const [memo, registration] = await Promise.all([payByMemo(), submit()]);
    expect([memo.status, registration.status].filter((status) => status < 300)).toHaveLength(1);
    expect(requests() + db.prepare("SELECT COUNT(*) n FROM contract_invoices WHERE invoice_id = ?").get(invoiceId).n).toBe(1);
  });
});

describe("the admin's invoice list", () => {
  const admin = (method, path) => request(app)[method](`/api/v1/invoices${path}`).set("Authorization", `Bearer ${tokens.admin}`);

  test("shows what is registered, and locks its price", async () => {
    const { contractInvoiceId } = (await prepare()).body.data;
    expect((await admin("get", `/${invoiceId}`)).body.data).toMatchObject({ editable: true, contract: { status: "not_registered" } });
    inContract = [{ contractInvoiceId, asset: "USDC", amount: "5.0000000", amountPaid: "0.0000000", registeredAt: "2026-12-29T00:00:00.000Z" }];
    const list = await admin("get", "");
    expect(list.body.meta.contract).toEqual({ enabled: true, available: true });
    expect(list.body.data.find((row) => row.id === invoiceId)).toMatchObject({ editable: false, lockReason: "registered_in_contract", contract: { status: "registered", asset: "USDC" } });
    const change = await admin("patch", `/${invoiceId}`).send({ basePrice: 1 });
    expect(change.status).toBe(409);
    expect(change.body.error.code).toBe("INVOICE_IN_CONTRACT");
    expect(db.prepare("SELECT amount FROM invoices WHERE id = ?").get(invoiceId).amount).toBe(5);
  });

  test("a price change is refused when the contract cannot be checked", async () => {
    client.getInvoices.mockRejectedValueOnce(new ContractError("CONTRACT_UNAVAILABLE", "offline", { definite: false }));
    expect((await admin("patch", `/${invoiceId}`).send({ basePrice: 1 })).status).toBe(503);
  });

  test("still opens when Testnet is down or the contract is not set up", async () => {
    client.getInvoices.mockRejectedValueOnce(new ContractError("CONTRACT_UNAVAILABLE", "offline", { definite: false }));
    expect((await admin("get", "")).body.meta.contract).toEqual({ enabled: true, available: false });
    delete process.env.CONTRACT_INVOICE_SECRET;
    const list = await admin("get", "");
    expect(list.status).toBe(200);
    expect(list.body.meta.contract).toEqual({ enabled: false, available: false });
    expect((await admin("patch", `/${invoiceId}`).send({ basePrice: 6 })).status).toBe(200);
  });
});

describe("sending a registration", () => {
  test("checks the signed transaction against this invoice, then sends it once", async () => {
    const response = await submit();
    expect(response.status).toBe(202);
    expect(response.body.data).toMatchObject({ status: "submitting", transactionHash: HASH });
    expect(client.checkRegistration).toHaveBeenCalledWith("signed", expect.objectContaining({ asset: "USDC", amount: "5.0000000" }));
    expect((await submit()).body.error.code).toBe("ALREADY_REGISTERED");
    expect((await prepare()).body.error.code).toBe("ALREADY_REGISTERED");
    expect(client.send).toHaveBeenCalledTimes(1);
  });

  test("a changed or wrongly signed transaction is never sent", async () => {
    for (const code of ["WRONG_TRANSACTION", "WRONG_WALLET"]) {
      client.checkRegistration.mockImplementationOnce(() => { throw new ContractError(code, "no"); });
      expect((await submit())).toMatchObject({ status: 422, body: { error: { code } } });
    }
    expect(client.send).not.toHaveBeenCalled();
  });

  test("two admins at the same moment: only one is sent", async () => {
    const answers = await Promise.all([submit(), submit()]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([202, 409]);
    expect(client.send).toHaveBeenCalledTimes(1);
  });

  test("the status comes from the contract", async () => {
    const { contractInvoiceId } = (await prepare()).body.data;
    expect((await call("get", `${invoiceId}?transaction=${HASH}`)).body.data).toMatchObject({ status: "not_registered", transactionStatus: "not_found" });
    inContract = [{ contractInvoiceId, asset: "USDC", amount: "5.0000000", amountPaid: "0.0000000", registeredAt: "2026-12-29T00:00:00.000Z" }];
    expect((await call("get", String(invoiceId))).body.data).toMatchObject({ status: "registered", contractInvoiceId, transactionStatus: null });
    expect((await call("get", `${invoiceId}?transaction=zzz`)).status).toBe(400);
  });
});
