jest.mock("../src/contract/client", () => ({ ...jest.requireActual("../src/contract/client"), createContractClient: jest.fn() }));
const db = require("../src/db");
const { cachedFinance, clearFinanceCache } = require("../src/utils/financeCache");
const store = require("../src/contract/store");
const { ContractError, createContractClient } = require("../src/contract/client");
const { loadContractConfig } = require("../src/contract/config");
const { contractInvoiceId } = require("../src/contract/invoiceId");
const service = require("../src/contract/service");
const { createWatcher, startWatcher, checkDuringVisit, paymentId } = require("../src/contract/watcher");

// A stand-in for Stellar: a list of payments, and what the contract says about each invoice.
const PAYER = `G${"A".repeat(55)}`;
const [first, second] = db.prepare("SELECT id, student_id, term_id, issued_at FROM invoices ORDER BY id DESC LIMIT 2").all();
const cursorAt = (ledger, last = 4294967295) => `${String(BigInt(ledger) << 32n).padStart(19, "0")}-${last}`;
const ledgerIn = (cursor) => Number(BigInt(cursor.split("-")[0]) >> 32n);
let config;
let network;
let client;
let logs;
const idOf = (invoice) => contractInvoiceId(invoice, config);
const register = (invoice, changes = {}) => network.invoices.set(idOf(invoice), { contractInvoiceId: idOf(invoice), asset: "XLM", amount: "12.5000000", amountPaid: "0.0000000", registeredAt: "2026-12-29T00:00:00.000Z", ...changes });
function pay(invoice, { amount = "12.5000000", ledger = network.newest, withEvent = true } = {}) {
  const saved = network.invoices.get(idOf(invoice));
  saved.amountPaid = (Number(saved.amountPaid) + Number(amount)).toFixed(7);
  const number = network.events.length + 1;
  if (withEvent) network.events.push({ id: `${String(number).padStart(10, "0")}-1`, contractInvoiceId: idOf(invoice), payer: PAYER, asset: saved.asset, amount, txHash: String(number).padStart(64, "0"), ledger, paidAt: "2026-12-29T00:01:00.000Z" });
}
const watcher = () => createWatcher({ config, client, log: (message) => logs.push(message) });
const payments = () => db.prepare("SELECT * FROM contract_payments ORDER BY invoice_id DESC").all();
const webhooks = () => db.prepare("SELECT type, payment_id, body FROM webhook_events ORDER BY rowid").all().map((row) => ({ ...row, data: JSON.parse(row.body).data }));
const offline = async () => { throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar Testnet could not be reached.", { definite: false }); };

function clean() {
  for (const table of ["contract_payments", "contract_events", "contract_positions", "contract_invoices", "webhook_deliveries", "webhook_events", "webhook_endpoints"]) db.prepare(`DELETE FROM ${table}`).run();
}

beforeEach(() => {
  clean();
  process.env.CONTRACT_INVOICE_SECRET = "watcher-test-".padEnd(40, "x");
  config = loadContractConfig();
  network = { oldest: 1000, newest: 5000, events: [], invoices: new Map(), pageSize: 1000 };
  logs = [];
  client = {
    getLedgers: jest.fn(async () => ({ oldest: network.oldest, newest: network.newest })),
    readPayments: jest.fn(async ({ cursor, startLedger }) => {
      const from = cursor ? ledgerIn(cursor) : startLedger;
      if (from < network.oldest) throw new ContractError("POSITION_TOO_OLD", "too old");
      const after = cursor ? (event) => event.ledger > from : (event) => event.ledger >= from;
      const scannedTo = Math.min(network.newest, from + network.pageSize);
      return { cursor: cursorAt(scannedTo), scannedTo, newest: network.newest, events: network.events.filter((event) => after(event) && event.ledger <= scannedTo) };
    }),
    readInvoices: jest.fn(async (ids) => ({ ledger: network.newest, invoices: ids.filter((id) => network.invoices.has(id)).map((id) => ({ ...network.invoices.get(id) })) })),
    getInvoices: jest.fn(async (ids) => (await client.readInvoices(ids)).invoices),
    getResult: jest.fn(async () => ({ status: "success", networkTime: 0 })),
  };
  createContractClient.mockReturnValue(client);
  const school = db.prepare("SELECT school_id FROM students WHERE id = ?").get(first.student_id).school_id;
  db.prepare("INSERT INTO webhook_endpoints (id, school_id, environment, url, events, secret_enc, secret_last_rotated_at, created_at) VALUES ('wh_test', ?, 'sandbox', 'http://localhost:9/', '[\"payment.completed\"]', 'v1:x', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z')").run(school);
});
afterEach(() => {
  delete process.env.CONTRACT_INVOICE_SECRET;
  clean();
});

describe("confirming payments", () => {
  test("a payment is recorded, confirmed and announced once", async () => {
    register(first, { asset: "USDC", amount: "5.0000000" });
    pay(first, { amount: "5.0000000" });
    // The finance totals are remembered for a minute, but not after a payment.
    clearFinanceCache();
    cachedFinance("total", () => "old");
    const running = watcher();
    expect(await running.check()).toBe(1);
    expect(cachedFinance("total", () => "new")).toBe("new");
    network.newest += 5;
    expect(await running.check()).toBe(0);
    const id = paymentId(config.contractId, idOf(first));
    expect(payments()).toEqual([expect.objectContaining({ invoice_id: first.id, payment_id: id, found_by: "event", payer: PAYER, tx_hash: network.events[0].txHash })]);
    expect(webhooks()).toHaveLength(1);
    expect(webhooks()[0]).toMatchObject({ type: "payment.completed", payment_id: id, data: {
      paymentId: id, invoiceId: first.id, contractInvoiceId: idOf(first), status: "completed", amount: "5.0000000", amountReceived: "5.0000000", asset: "USDC",
      assetIssuer: config.usdcIssuer, memo: null, sourceAccount: PAYER, transactionHash: network.events[0].txHash, ledger: 5000, paidAt: "2026-12-29T00:01:00.000Z",
    } });
  });

  test("a payment that did not start in the app is found, also when we never saw the invoice", async () => {
    const running = watcher();
    await running.check();
    register(first);
    network.newest += 5;
    pay(first);
    expect(store.find(first.id)).toBeUndefined();
    expect(await running.check()).toBe(1);
    expect(store.find(first.id)).toMatchObject({ status: "registered", amount_paid: "12.5000000" });
  });

  test("two payments in the same ledger are both confirmed, once each", async () => {
    register(first);
    register(second);
    pay(first);
    pay(second);
    expect(await watcher().check()).toBe(2);
    expect(payments().map((row) => [row.invoice_id, row.tx_hash])).toEqual([[first.id, network.events[0].txHash], [second.id, network.events[1].txHash]]);
    expect(webhooks()).toHaveLength(2);
  });

  test("two watchers at the same time do not confirm twice", async () => {
    register(first);
    pay(first);
    const results = await Promise.all([watcher().check(), watcher().check(), watcher().check()]);
    expect(results.sort()).toEqual([0, 0, 1]);
    expect(webhooks()).toHaveLength(1);
  });

  test("parts are confirmed only when everything is paid, with the last transaction", async () => {
    register(first);
    pay(first, { amount: "12.4999999" });
    const running = watcher();
    expect(await running.check()).toBe(0);
    network.newest += 5;
    pay(first, { amount: "0.0000001" });
    expect(await running.check()).toBe(1);
    expect(payments()[0].tx_hash).toBe(network.events[1].txHash);
  });

  test("an event alone is not enough: the contract must say that it is paid", async () => {
    register(first);
    pay(first);
    network.invoices.get(idOf(first)).amountPaid = "0.0000000";
    expect(await watcher().check()).toBe(0);
    expect(webhooks()).toHaveLength(0);
  });

  test("a payment for an invoice that is not ours is recorded but confirms nothing", async () => {
    network.events.push({ id: "1-1", contractInvoiceId: "PL-T3D89W9X", payer: PAYER, asset: "XLM", amount: "5.0000000", txHash: "f".repeat(64), ledger: 4000, paidAt: "2026-12-29T00:01:00.000Z" });
    expect(await watcher().check()).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM contract_events").get().n).toBe(1);
  });

  test("an invoice that is still shown as being registered is confirmed too", async () => {
    const running = watcher();
    await running.check();
    register(first);
    store.insertSubmitting({ invoiceId: first.id, contractInvoiceId: idOf(first), contractId: config.contractId, asset: "XLM", amount: "12.5000000", txHash: "a".repeat(64), submitExpiresAt: "2026-12-29T00:05:00.000Z", registeredBy: null, now: "2026-12-29T00:00:00.000Z" });
    network.newest += 5;
    pay(first);
    expect(await running.check()).toBe(1);
    expect(store.find(first.id).status).toBe("registered");
  });
});

describe("after a stop", () => {
  test("continues after the saved position, and finds what was paid in between", async () => {
    register(first);
    register(second);
    pay(first);
    await watcher().check();
    client.readPayments.mockClear();
    network.newest = 5200;
    pay(second);
    expect(await watcher().check()).toBe(1);
    expect(client.readPayments.mock.calls[0][0]).toEqual({ cursor: cursorAt(5000) });
    expect(webhooks()).toHaveLength(2);
  });

  test("events that are read again are recognised, and nothing is counted twice", async () => {
    register(first);
    pay(first);
    await watcher().check();
    store.forgetPosition(config.contractId);
    logs = [];
    expect(await watcher().check()).toBe(0);
    expect(logs).toEqual(["1 payment event(s) were read again. Already recorded, so nothing was counted twice."]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM contract_events").get().n).toBe(1);
    expect(webhooks()).toHaveLength(1);
  });

  test("a stop between recording and confirming loses nothing", async () => {
    register(first);
    pay(first);
    client.readInvoices.mockImplementationOnce(offline);
    await expect(watcher().check()).rejects.toMatchObject({ code: "CONTRACT_UNAVAILABLE" });
    expect(payments()).toHaveLength(0);
    expect(await watcher().check()).toBe(1);
    expect(payments()[0].found_by).toBe("event");
  });

  test("when the webhook cannot be saved, the invoice is not confirmed either", async () => {
    register(first);
    pay(first);
    db.exec("CREATE TEMP TRIGGER no_webhook BEFORE INSERT ON webhook_events BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    await expect(watcher().check()).rejects.toThrow("disk full");
    db.exec("DROP TRIGGER no_webhook");
    expect(payments()).toHaveLength(0);
    expect(await watcher().check()).toBe(1);
    expect(webhooks()).toHaveLength(1);
  });

  test("after more than 7 days it asks the contract, because the events are gone", async () => {
    await watcher().check();
    register(first);
    pay(first);
    network.oldest = 200000;
    network.newest = 320000;
    network.pageSize = 200000;
    expect(await watcher().check()).toBe(1);
    expect(payments()[0]).toMatchObject({ found_by: "contract", tx_hash: null, paid_at: null });
    expect(webhooks()[0].data).toMatchObject({ status: "completed", transactionHash: null, paidAt: null });
    expect(logs.join("\n")).toContain("older than the events that the network keeps");
  });

  test("waits for an event that is still coming", async () => {
    register(first);
    const running = watcher();
    await running.check();
    pay(first);
    network.invoices.get(idOf(first)).amountPaid = "12.5000000";
    client.readInvoices.mockImplementationOnce(async () => ({ ledger: 5003, invoices: [{ ...network.invoices.get(idOf(first)) }] }));
    network.events[0].ledger = 5003;
    expect(await running.check()).toBe(0);
    network.newest = 5003;
    expect(await running.check()).toBe(1);
    expect(payments()[0].found_by).toBe("event");
  });
});

describe("when Testnet has problems", () => {
  test("the position does not move, and an RPC server that is behind does not start a full read", async () => {
    await watcher().check();
    client.readPayments.mockImplementationOnce(offline);
    await expect(watcher().check()).rejects.toMatchObject({ code: "CONTRACT_UNAVAILABLE" });
    client.readPayments.mockImplementationOnce(async () => { throw new ContractError("POSITION_TOO_OLD", "out of range"); });
    await expect(watcher().check()).rejects.toMatchObject({ code: "CONTRACT_UNAVAILABLE" });
    expect(store.position(config.contractId)).toBe(cursorAt(5000));
  });
});

describe("starting", () => {
  test("runs next to the website, reports a problem once, and continues by itself", async () => {
    const log = (message) => logs.push(message);
    client.readPayments.mockImplementationOnce(offline).mockImplementationOnce(offline);
    const worker = startWatcher({ intervalMs: 5, log });
    expect(startWatcher({ intervalMs: 5, log })).toBe(worker);
    register(first);
    pay(first);
    for (let i = 0; i < 200 && !payments().length; i += 1) await new Promise((resolve) => { setTimeout(resolve, 10); });
    worker.stop();
    expect(payments()).toHaveLength(1);
    expect(logs[0]).toBe("Started for the first time. Reads the last 7 days.");
    expect(logs.filter((line) => line.includes("could not be reached"))).toHaveLength(1);
    expect(logs).toContain("Working again.");
  });

  test("is off without the private code, and on Vercel", () => {
    expect(startWatcher({ log: () => {}, env: {} })).toBeNull();
    expect(startWatcher({ log: () => {}, env: { ...process.env, VERCEL: "1" } })).toBeNull();
  });

  test("on Vercel a visit to a paid invoice starts one check, at most every 10 seconds, and never fails the page", async () => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    const env = { ...process.env, VERCEL: "1" };
    register(first);
    await service.sync([first]);
    await checkDuringVisit([first.id], { env, now: 1e12 });
    pay(first);
    await service.sync([first]);
    await checkDuringVisit([first.id], { env: process.env, now: 1e12 });
    expect(client.readPayments).not.toHaveBeenCalled();
    client.readPayments.mockImplementationOnce(offline);
    await Promise.all([checkDuringVisit([first.id], { env, now: 1e12 }), checkDuringVisit([first.id], { env, now: 1e12 })]);
    expect(client.readPayments).toHaveBeenCalledTimes(1);
    await checkDuringVisit([first.id], { env, now: 1e12 + 5000 });
    expect(client.readPayments).toHaveBeenCalledTimes(1);
    await checkDuringVisit([first.id], { env, now: 1e12 + 10000 });
    expect(payments()).toHaveLength(1);
    console.log.mockRestore();
  });
});

describe("refunds, and since when our records are complete", () => {
  const since = () => db.prepare("SELECT payments_since AS payments, refunds_since AS refunds FROM contract_records_since").get();
  const reset = () => { for (const table of ["contract_refund_events", "contract_records_since"]) db.prepare(`DELETE FROM ${table}`).run(); };
  beforeEach(reset);
  afterEach(reset);

  test("a refund is saved once, apart from the payments", async () => {
    const refund = { id: "0000000009-1", contractInvoiceId: idOf(first), payer: PAYER, asset: "XLM", amount: "1.0000000", txHash: "9".repeat(64), ledger: 4000, refundedAt: "2026-12-29T00:02:00.000Z" };
    const read = client.readPayments.getMockImplementation();
    client.readPayments.mockImplementation(async (from) => ({ ...await read(from), refunds: [refund] }));
    const running = watcher();
    await running.check();
    await running.check();
    expect(db.prepare("SELECT * FROM contract_refund_events").all()).toEqual([expect.objectContaining({ id: refund.id, amount: "1.0000000", payer: PAYER, refunded_at: refund.refundedAt })]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM contract_events").get().n).toBe(0);
    expect(logs.filter((line) => line.startsWith("New refund"))).toHaveLength(1);
  });

  test("a new database starts now, also when it still finds older payments", async () => {
    register(first);
    pay(first);
    const before = new Date().toISOString();
    await watcher().check();
    expect(since().payments >= before).toBe(true);
    expect(since().refunds).toBe(since().payments);
  });

  test("a new database that could not reach Stellar yet has no start", async () => {
    const read = client.readPayments.getMockImplementation();
    client.readPayments.mockImplementation(offline);
    await expect(watcher().check()).rejects.toThrow("could not be reached");
    expect(store.recordsSince(config.contractId)).toBeNull();
    db.prepare("UPDATE contract_records_since SET payments_since = '2026-01-01T00:00:00.000Z', refunds_since = '2026-01-01T00:00:00.000Z'").run();
    client.readPayments.mockImplementation(read);
    await watcher().check();
    expect(since().payments > "2026-12-01").toBe(true);
  });

  test("a database from before this feature starts at its first saved payment", async () => {
    register(first);
    pay(first);
    await watcher().check();
    reset();
    db.prepare("UPDATE contract_events SET recorded_at = '2026-12-29T00:05:00.000Z'").run();
    db.prepare("UPDATE contract_positions SET updated_at = '2026-12-30T00:00:00.000Z'").run();
    await watcher().check();
    await watcher().check();
    expect(since()).toEqual({ payments: "2026-12-29T00:05:00.000Z", refunds: "2026-12-30T00:00:00.000Z" });
  });

  test("after a gap, our records start again at the oldest events that are left", async () => {
    await watcher().check();
    Object.assign(network, { oldest: 90000, newest: 91000 });
    client.getLedgers.mockResolvedValue({ oldest: 90000, newest: 91000, oldestTime: Date.parse("2027-01-10T00:00:00Z"), newestTime: Date.parse("2027-01-10T02:00:00Z") });
    await watcher().check();
    expect(since()).toEqual({ payments: "2027-01-10T00:30:00.000Z", refunds: "2027-01-10T00:30:00.000Z" });
  });
});
