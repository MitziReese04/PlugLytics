jest.mock("../src/contract/client", () => ({ ...jest.requireActual("../src/contract/client"), createContractClient: jest.fn() }));
const request = require("supertest");
const app = require("../src/app");
const db = require("../src/db");
const { ContractError, createContractClient } = require("../src/contract/client");
const { loadContractConfig } = require("../src/contract/config");
const { contractInvoiceId } = require("../src/contract/invoiceId");
const service = require("../src/contract/service");
const store = require("../src/contract/store");
const { preparedProof } = require("../src/contract/proof");

const HASH = "d".repeat(64);
const WALLET = `G${"A".repeat(55)}`;
const own = db.prepare("SELECT s.id FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = 'student@pluglytics.local'").get();
const user = db.prepare("SELECT id FROM users WHERE email = 'student@pluglytics.local'").get();
const other = db.prepare("SELECT id FROM students WHERE id <> ? LIMIT 1").get(own.id);
const term = db.prepare("SELECT id FROM terms WHERE is_current = 1").get();
const tokens = {};
let config;
let inContract;
let ids;
let proof; // From the last answer of /prepare. The browser sends it back.
const client = {
  getInvoices: jest.fn(async (wanted) => inContract.filter((item) => wanted.includes(item.contractInvoiceId))),
  preparePayment: jest.fn(async () => ({ transaction: "unsigned", hash: HASH, maximumFee: "0.0154225" })),
  checkPayment: jest.fn(() => ({ hash: HASH, expiresAt: "2026-12-29T00:05:00.000Z" })),
  prepareUsdcPermission: jest.fn(async () => ({ transaction: "unsigned", hash: HASH, maximumFee: "0.0000100" })),
  checkUsdcPermission: jest.fn(() => ({ hash: HASH, expiresAt: "2026-12-29T00:05:00.000Z" })),
  send: jest.fn(async () => {}),
  getResult: jest.fn(async () => ({ status: "success", networkTime: 1800000000000 })),
};
const call = (method, path, body, role = "student") => {
  const sent = request(app)[method](`/api/v1/contract-payments/${path}`).set("Authorization", `Bearer ${tokens[role]}`);
  return body ? sent.send(body) : sent;
};
const prepare = (id = ids.own) => call("post", `${id}/prepare`, { walletAddress: WALLET });
const submit = (id = ids.own) => call("post", `${id}/submit`, { signedTransaction: "signed", preparedProof: proof || proofOf() });
const proofOf = (changes = {}) => preparedProof({ action: "pay", invoiceId: ids.own, userId: user.id, hash: HASH, ...changes }, config);
const addInvoice = (studentId) => Number(db.prepare("INSERT INTO invoices (student_id, term_id, amount, issued_at, due_at) VALUES (?, ?, 5, '2026-12-29T00:00:00Z', '2099-01-01T00:00:00Z')").run(studentId, term.id).lastInsertRowid);
const register = (id, changes = {}) => {
  const invoice = db.prepare("SELECT * FROM invoices WHERE id = ?").get(id);
  inContract.push({ contractInvoiceId: contractInvoiceId(invoice, config), asset: "USDC", amount: "5.0000000", amountPaid: "0.0000000", registeredAt: "2026-12-29T00:00:00.000Z", ...changes });
};
const listed = async () => (await request(app).get("/api/v1/payments/invoices").set("Authorization", `Bearer ${tokens.student}`)).body.data.find((row) => row.id === ids.own);

beforeAll(async () => {
  for (const role of ["admin", "student", "instructor"]) {
    tokens[role] = (await request(app).post("/api/v1/auth/login").send({ email: `${role}@pluglytics.local`, password: "Demo123!" })).body.data.token;
  }
});
beforeEach(() => {
  process.env.CONTRACT_INVOICE_SECRET = "payments-test-".padEnd(40, "x");
  config = loadContractConfig();
  inContract = [];
  proof = null;
  ids = { own: addInvoice(own.id), other: addInvoice(other.id) };
  jest.clearAllMocks();
  createContractClient.mockReturnValue(client);
});
afterEach(() => {
  process.env.CONTRACT_INVOICE_SECRET = "";
  for (const id of Object.values(ids)) {
    db.prepare("DELETE FROM contract_payments WHERE invoice_id = ?").run(id);
    db.prepare("DELETE FROM contract_invoices WHERE invoice_id = ?").run(id);
    db.prepare("DELETE FROM invoices WHERE id = ?").run(id);
  }
});

describe("students and their own invoices", () => {
  test("another student's invoice looks like it does not exist, on every address", async () => {
    register(ids.other);
    const answers = [
      await prepare(ids.other), await submit(ids.other), await call("get", String(ids.other)),
      await call("post", `${ids.other}/allow-usdc/prepare`, { walletAddress: WALLET }), await call("post", `${ids.other}/allow-usdc/submit`, { signedTransaction: "signed", preparedProof: proofOf({ action: "allow-usdc" }) }),
      await prepare(99999999),
    ];
    for (const answer of answers) expect(answer).toMatchObject({ status: 404, body: { error: { code: "INVOICE_NOT_FOUND" } } });
    expect(new Set(answers.map((answer) => answer.body.error.message)).size).toBe(1);
    expect(client.getInvoices).not.toHaveBeenCalled();
    expect(client.send).not.toHaveBeenCalled();
  });

  test("the list never contains another student's invoice", async () => {
    register(ids.other);
    const list = await request(app).get("/api/v1/payments/invoices").set("Authorization", `Bearer ${tokens.student}`);
    expect(list.body.data.map((row) => row.id)).toContain(ids.own);
    expect(list.body.data.map((row) => row.id)).not.toContain(ids.other);
    expect(JSON.stringify(list.body)).not.toContain(inContract[0].contractInvoiceId);
  });

  test("only students can pay", async () => {
    for (const role of ["admin", "instructor"]) expect((await call("post", `${ids.own}/prepare`, { walletAddress: WALLET }, role)).status).toBe(403);
    expect((await request(app).post(`/api/v1/contract-payments/${ids.own}/submit`)).status).toBe(401);
  });
});

describe("paying", () => {
  test("the amount comes from the contract, not from the browser", async () => {
    register(ids.own);
    const response = await prepare();
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ asset: "USDC", amount: "5.0000000", maximumFee: "0.0154225", transaction: "unsigned" });
    expect(client.preparePayment).toHaveBeenCalledWith(expect.objectContaining({ amount: "5.0000000", payer: WALLET }));
    expect((await call("post", `${ids.own}/prepare`, { walletAddress: WALLET, amount: "0.01" })).status).toBe(400);
  });

  test("after a part payment, only the rest is asked", async () => {
    register(ids.own, { amountPaid: "1.5000000" });
    expect((await prepare()).body.data.amount).toBe("3.5000000");
    expect(await listed()).toMatchObject({ status: "partial", outstanding: "3.50" });
  });

  test("the signed payment is checked against what is due now, then sent", async () => {
    register(ids.own);
    const response = await submit();
    expect(response).toMatchObject({ status: 202, body: { data: { transactionHash: HASH } } });
    expect(client.checkPayment).toHaveBeenCalledWith("signed", expect.objectContaining({ asset: "USDC", amount: "5.0000000" }));
    client.checkPayment.mockImplementationOnce(() => { throw new ContractError("WRONG_TRANSACTION", "no"); });
    expect((await submit()).status).toBe(422);
    expect(client.send).toHaveBeenCalledTimes(1);
  });

  test("sending a payment does not mark the invoice paid; only the contract does", async () => {
    register(ids.own);
    await submit();
    expect(await listed()).toMatchObject({ status: "due", outstanding: "5.00", contract: { status: "registered" } });
    inContract[0].amountPaid = "5.0000000";
    expect(await listed()).toMatchObject({ status: "settled", outstanding: "0.00", contract: { status: "paid" } });
  });

  test("a paid or unregistered invoice cannot be paid", async () => {
    expect((await prepare()).body.error.code).toBe("NOT_REGISTERED");
    register(ids.own, { amountPaid: "5.0000000" });
    expect((await prepare()).body.error.code).toBe("ALREADY_PAID");
    expect((await submit()).body.error.code).toBe("ALREADY_PAID");
    expect(client.send).not.toHaveBeenCalled();
  });

  test.each(["WALLET_EMPTY", "NOT_ENOUGH_XLM", "NOT_ENOUGH_USDC", "USDC_NOT_ALLOWED"])("%s reaches the student as a clear answer", async (code) => {
    register(ids.own);
    client.preparePayment.mockRejectedValueOnce(new ContractError(code, `Message for ${code}`));
    expect(await prepare()).toMatchObject({ status: 409, body: { error: { code, message: `Message for ${code}` } } });
  });

  test("the status shows the contract and the result of the transaction", async () => {
    register(ids.own, { amountPaid: "5.0000000" });
    expect((await call("get", `${ids.own}?transaction=${HASH}`)).body.data).toMatchObject({ status: "paid", transactionStatus: "success" });
    expect((await call("get", `${ids.own}?transaction=x`)).status).toBe(400);
  });

  test("allowing USDC only sends a checked permission", async () => {
    expect((await call("post", `${ids.own}/allow-usdc/prepare`, { walletAddress: WALLET })).body.data).toMatchObject({ transaction: "unsigned" });
    expect((await call("post", `${ids.own}/allow-usdc/submit`, { signedTransaction: "signed", preparedProof: proofOf({ action: "allow-usdc" }) })).status).toBe(202);
    client.checkUsdcPermission.mockImplementationOnce(() => { throw new ContractError("WRONG_TRANSACTION", "no"); });
    expect((await call("post", `${ids.own}/allow-usdc/submit`, { signedTransaction: "signed", preparedProof: proofOf({ action: "allow-usdc" }) })).status).toBe(422);
    expect(client.send).toHaveBeenCalledTimes(1);
  });

  test("a server without the private code says so, and the invoice list still works", async () => {
    process.env.CONTRACT_INVOICE_SECRET = "";
    expect((await prepare()).body.error.code).toBe("CONTRACT_NOT_CONFIGURED");
    expect(await listed()).toMatchObject({ status: "due", contract: { status: "not_registered" } });
  });
});

describe("a payment that the watcher confirmed", () => {
  const confirmed = async (id) => {
    register(id, { amountPaid: "5.0000000" });
    await service.sync([db.prepare("SELECT * FROM invoices WHERE id = ?").get(id)]);
    store.insertPayment({ invoiceId: id, paymentId: `pay_WATCHER${id}`, foundBy: "event", payer: WALLET, txHash: HASH, ledger: 7, paidAt: "2026-12-29T00:01:00.000Z" });
    return `pay_WATCHER${id}`;
  };
  const get = (id, role) => request(app).get(`/api/v1/payments/${id}`).set("Authorization", `Bearer ${tokens[role]}`);

  test("is shown in the student's list with its transaction", async () => {
    const paymentId = await confirmed(ids.own);
    expect(await listed()).toMatchObject({ status: "settled", outstanding: "0.00", contract: { status: "paid", payment: { paymentId, transactionHash: HASH, payer: expect.stringMatching(/^G[A-Z2-7]{55}$/) } } });
  });

  test("can be looked up by its webhook ID, by an admin and the own student only", async () => {
    const paymentId = await confirmed(ids.own);
    for (const role of ["admin", "student"]) {
      expect((await get(paymentId, role)).body.data).toMatchObject({ id: paymentId, status: "completed", method: "contract", amountReceived: "5.0000000", asset: "USDC", transactionHash: HASH });
    }
    const other = await confirmed(ids.other);
    expect((await get(other, "student")).status).toBe(404);
  });

  test("cannot be refunded from the memo payment account", async () => {
    const paymentId = await confirmed(ids.own);
    const answer = await request(app).post("/api/v1/refunds").set("Authorization", `Bearer ${tokens.admin}`).send({ paymentId, amount: "1", reason: "duplicate", note: "test" });
    expect([answer.status, answer.body.error.code]).toEqual([409, "PAYMENT_NOT_REFUNDABLE"]);
    expect(answer.body.error.message).toContain("payment contract");
  });
});

describe("only exactly the transaction that this server prepared is sent", () => {
  beforeEach(() => register(ids.own));

  test("the proof from /prepare works, and the hash itself is not needed by the browser", async () => {
    const { data } = (await prepare()).body;
    expect(data).not.toHaveProperty("hash");
    proof = data.preparedProof;
    expect((await submit()).status).toBe(202);
    expect(client.send).toHaveBeenCalledTimes(1);
  });

  test("a wallet that changed anything, such as the fee, is refused", async () => {
    proof = (await prepare()).body.data.preparedProof;
    client.checkPayment.mockReturnValueOnce({ hash: "e".repeat(64), expiresAt: "2026-12-29T00:05:00.000Z" });
    expect(await submit()).toMatchObject({ status: 422, body: { error: { code: "WRONG_TRANSACTION" } } });
    expect(client.send).not.toHaveBeenCalled();
  });

  test("a proof for another invoice, student or action is refused, and so is a missing one", async () => {
    for (const changes of [{ invoiceId: ids.other }, { userId: user.id + 1 }, { action: "allow-usdc" }]) {
      proof = proofOf(changes);
      expect((await submit()).body.error.code).toBe("WRONG_TRANSACTION");
    }
    proof = preparedProof({ action: "pay", invoiceId: ids.own, userId: user.id, hash: HASH }, { secret: "x".repeat(40) });
    expect((await submit()).body.error.code).toBe("WRONG_TRANSACTION");
    for (const body of [{ signedTransaction: "signed" }, { signedTransaction: "signed", preparedProof: "" }]) expect((await call("post", `${ids.own}/submit`, body)).status).toBe(400);
    expect((await call("post", `${ids.own}/allow-usdc/submit`, { signedTransaction: "signed", preparedProof: proofOf() })).body.error.code).toBe("WRONG_TRANSACTION");
    expect(client.send).not.toHaveBeenCalled();
  });
});
