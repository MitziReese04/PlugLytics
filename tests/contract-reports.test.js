const db = require("../src/db");
const store = require("../src/contract/store");
const { ContractError } = require("../src/contract/client");
const { loadContractConfig } = require("../src/contract/config");
const { createWorld, at } = require("./helpers-contract-day");
const reports = require("../src/contract/reports");
const { hashOf, reportCsv } = require("../src/contract/reportFile");
const { compareDay } = require("../src/contract/compare");

// A stand-in for Stellar, made from the same pretend world. Our database gets its own records.
const A = "PL-AAAAAAAA";
const DATE = "2026-12-31";
const NOW = Date.parse("2027-01-02T05:00:00.000Z");
const cursorAt = (ledger) => `${String(BigInt(ledger) << 32n).padStart(19, "0")}-4294967295`;
const ledgerIn = (cursor) => Number(BigInt(cursor.split("-")[0]) >> 32n);
let config;
let world;
let client;
let hidden; // Events that Stellar leaves out of its answers.
const TABLES = ["contract_payments", "contract_events", "contract_refund_events", "contract_positions", "contract_records_since", "contract_invoices", "contract_report_problems", "contract_demo"];

function clean() {
  for (const table of TABLES) db.prepare(`DELETE FROM ${table}`).run();
  db.exec("DROP TRIGGER IF EXISTS contract_reports_never_deleted; DELETE FROM contract_reports;");
  store.ensureContractTables();
}
function saveWorld() {
  const split = (kind, field) => world.saved.filter((item) => item.kind === kind).map((item) => ({ ...item, [field]: item.time }));
  store.recordEvents({ contractId: config.contractId, events: split("payment", "paidAt"), refunds: split("refund", "refundedAt"), cursor: cursorAt(6000) });
  db.prepare("INSERT OR REPLACE INTO contract_records_since VALUES (?, ?, ?)").run(config.contractId, world.since.payments, world.since.refunds);
}
const make = (changes = {}) => reports.makeReports({ dates: [DATE], madeBy: "command", now: NOW, client, pause: async () => {}, ...changes });
const makeOne = async (changes) => (await make(changes))[0];

beforeEach(() => {
  clean();
  process.env.CONTRACT_INVOICE_SECRET = "reports-test-".padEnd(40, "x");
  config = loadContractConfig();
  world = createWorld();
  world.invoice(A);
  world.add("payment", A, at("31T10:00"), { amount: "5.0000000" });
  world.add("refund", A, at("31T11:00"), { amount: "1.0000000" });
  saveWorld();
  hidden = () => false;
  client = {
    getLedgers: jest.fn(async () => ({ oldest: 1000, newest: 9000, oldestTime: world.windowStart - 500000, newestTime: NOW })),
    getLedgerTime: jest.fn(async () => world.windowStart),
    readPayments: jest.fn(async ({ cursor, startLedger }) => {
      const from = cursor ? ledgerIn(cursor) + 1 : startLedger;
      const scannedTo = Math.min(9000, from + 3999);
      const found = world.network.filter((event) => event.ledger >= from && event.ledger <= scannedTo && !hidden(event));
      return {
        cursor: cursorAt(Math.max(scannedTo, from - 1)), scannedTo: Math.max(scannedTo, from - 1), newest: 9000, full: false,
        events: found.filter((event) => event.kind === "payment").map(({ kind, time, ...event }) => ({ ...event, paidAt: time })),
        refunds: found.filter((event) => event.kind === "refund").map(({ kind, time, ...event }) => ({ ...event, refundedAt: time })),
      };
    }),
    readInvoices: jest.fn(async (ids) => ({ ledger: 9000, invoices: world.states.filter((state) => ids.includes(state.contractInvoiceId)).map((state) => ({ ...state, ledger: 9000 })) })),
    getInvoices: jest.fn(async () => []),
  };
});
afterEach(() => {
  delete process.env.CONTRACT_INVOICE_SECRET;
  clean();
});

describe("making a report", () => {
  test("clean data: everything matches, and the file is saved with its hash", async () => {
    const { id, isNew } = await makeOne();
    const report = reports.findReport(id);
    expect(isNew).toBe(true);
    expect(report).toMatchObject({ date: DATE, version: 1, headline: "Everything matches", differences: 0, payments: 1, refunds: 1 });
    expect(report.hash).toBe(hashOf(report.csv));
    expect(report.csv).toContain("Everything matches");
  });

  test("the same data gives the same file and hash, also days later with new payments in between", async () => {
    const first = await makeOne();
    const before = reports.findReport(first.id);
    world.add("payment", A, "2027-01-01T10:00:00.000Z", { amount: "7.5000000" });
    saveWorld();
    const second = await makeOne({ now: NOW + 3 * 86400000 });
    expect(second).toMatchObject({ id: first.id, isNew: false });
    expect(reports.findReport(second.id)).toEqual(before);
    expect(db.prepare("SELECT COUNT(*) AS n FROM contract_reports").get().n).toBe(1);
  });

  test("the order in which we saved the payments does not change the hash", () => {
    world.add("payment", A, at("31T12:00"), { amount: "2.0000000" });
    const hash = (input) => hashOf(reportCsv(compareDay(input), { contractId: config.contractId }));
    expect(hash({ ...world, saved: [...world.saved].reverse(), network: [...world.network].reverse(), states: [...world.states].reverse() })).toBe(hash(world));
  });

  test("a correction is a new version, and the old one stays", async () => {
    db.prepare("UPDATE contract_events SET amount = '4.0000000'").run();
    const wrong = await makeOne();
    expect(reports.findReport(wrong.id)).toMatchObject({ version: 1, headline: "1 difference found" });
    db.prepare("UPDATE contract_events SET amount = '5.0000000'").run();
    const right = await makeOne();
    expect(reports.findReport(right.id)).toMatchObject({ version: 2, headline: "Everything matches", versions: [{ version: 2 }, { version: 1 }] });
    expect(reports.findReport(wrong.id).version).toBe(1);
  });

  test("a saved report can never be changed or deleted", async () => {
    await makeOne();
    expect(() => db.prepare("UPDATE contract_reports SET differences = 0").run()).toThrow("never changes");
    expect(() => db.prepare("DELETE FROM contract_reports").run()).toThrow("never deleted");
  });

  test("a payment that we did not save is found, even when the watcher passed it", async () => {
    db.prepare("DELETE FROM contract_events").run();
    const { id } = await makeOne();
    expect(reports.findReport(id)).toMatchObject({ headline: "1 difference found", counts: { missing: 1, matched: 1 } });
  });

  test("the file shows no name and none of our invoice numbers, only public data", async () => {
    const { id } = await makeOne();
    const rows = reports.findReport(id).csv.trim().split("\n");
    expect(rows[0]).toBe("label,date_utc,result,type,invoice_id,what_is_different,our_amount,our_currency,contract_amount,contract_currency,our_wallet,contract_wallet,time_utc,ledger,transaction,link,note");
    expect(rows).toHaveLength(4);
    for (const row of rows.slice(1)) expect(row.startsWith("TESTNET - no real money,2026-12-31,")).toBe(true);
    expect(rows[2]).toContain(`https://stellar.expert/explorer/testnet/tx/${world.network[0].txHash}`);
  });
});

describe("it says 'cannot be made', and never 0 differences by mistake", () => {
  const cannot = async (code, changes) => {
    expect((await makeOne(changes)).problem.code).toBe(code);
    expect(db.prepare("SELECT COUNT(*) AS n FROM contract_reports").get().n).toBe(0);
    expect(reports.listDays({ now: NOW }).find((day) => day.date === DATE).problem.code).toBe(code);
  };

  test.each(["getLedgers", "getLedgerTime", "readPayments", "readInvoices"])("when Stellar does not answer %s", async (question) => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    client[question].mockRejectedValue(new ContractError("CONTRACT_UNAVAILABLE", "offline", { definite: false }));
    await cannot("STELLAR_UNAVAILABLE");
    console.error.mockRestore();
  });

  test("when Stellar stops in the middle of the events", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const read = client.readPayments.getMockImplementation();
    client.readPayments.mockImplementationOnce(read).mockRejectedValue(new ContractError("CONTRACT_UNAVAILABLE", "offline", { definite: false }));
    await cannot("STELLAR_UNAVAILABLE");
    console.error.mockRestore();
  });

  test("when Stellar leaves out every event, or only one", async () => {
    hidden = () => true;
    await cannot("EVENTS_INCOMPLETE");
    hidden = (event) => event.kind === "refund";
    await cannot("EVENTS_INCOMPLETE");
  });

  test("when two answers are not the same", async () => {
    // An old invoice, so its total alone cannot show that an event is missing.
    world.states[0].registeredAt = at("20T00:00");
    world.states[0].amountPaid = "9.0000000";
    let asked = 0;
    const read = client.readPayments.getMockImplementation();
    client.readPayments.mockImplementation(async (from) => {
      if (from.startLedger) asked += 1;
      const answer = await read(from);
      return asked === 2 ? { ...answer, events: [] } : answer;
    });
    await cannot("EVENTS_INCOMPLETE");
  });

  test("when an answer has the wrong form, or never gets to the end", async () => {
    const read = client.readPayments.getMockImplementation();
    client.readPayments.mockImplementation(async (from) => ({ ...await read(from), refunds: undefined }));
    await cannot("EVENTS_INCOMPLETE");
    client.readPayments.mockImplementation(async (from) => ({ ...await read(from), cursor: cursorAt(5000), scannedTo: 5000 }));
    await cannot("EVENTS_INCOMPLETE");
  });

  test("when the contract does not tell the totals", async () => {
    client.readInvoices.mockResolvedValue({ invoices: [], ledger: 9000 });
    await cannot("EVENTS_INCOMPLETE");
  });

  test("when the oldest events disappeared while we were reading", async () => {
    const answer = await client.getLedgers();
    client.getLedgers.mockResolvedValueOnce(answer).mockResolvedValue({ ...answer, oldest: 1200 });
    await cannot("EVENTS_INCOMPLETE");
  });

  test("when the day is too old for Stellar", async () => {
    client.getLedgerTime.mockResolvedValue(Date.parse(at("31T00:10")));
    await cannot("EVENTS_GONE");
  });

  test("when Stellar is behind and did not finish the day", async () => {
    client.getLedgers.mockResolvedValue({ oldest: 1000, newest: 9000, oldestTime: 1, newestTime: Date.parse(at("31T23:59")) });
    await cannot("DAY_NOT_OVER");
  });

  test("when our records started later", async () => {
    db.prepare("UPDATE contract_records_since SET payments_since = ?").run(at("31T08:00"));
    await cannot("RECORDS_START_LATER");
    expect(client.readPayments).not.toHaveBeenCalled();
  });

  test("on a new database that copied the older payments just now", async () => {
    for (const table of TABLES) db.prepare(`DELETE FROM ${table}`).run();
    await cannot("RECORDS_START_LATER");
  });

  test("a failed attempt does not touch the report that we already have", async () => {
    const { id } = await makeOne();
    hidden = () => true;
    expect((await makeOne()).problem.code).toBe("EVENTS_INCOMPLETE");
    expect(reports.listDays({ now: NOW }).find((day) => day.date === DATE).report.id).toBe(id);
  });

  test("a server that is a few ledgers behind is asked again", async () => {
    const read = client.readPayments.getMockImplementation();
    let behind = 3;
    client.readPayments.mockImplementation(async (from) => {
      const answer = await read(from);
      if (answer.scannedTo < 9000 || behind === 0) return answer;
      behind -= 1;
      return { ...answer, scannedTo: 8990, newest: 8990, cursor: cursorAt(8990) };
    });
    expect((await makeOne()).id).toBeGreaterThan(0);
  });
});

describe("where and when reports are possible", () => {
  const refused = (code, changes) => expect(make(changes)).rejects.toMatchObject({ code });

  test("not on Vercel, where the database is temporary", async () => {
    await refused("TEMPORARY_DATABASE", { env: { ...process.env, VERCEL: "1" } });
    expect(client.readPayments).not.toHaveBeenCalled();
  });

  test("not without the contract's settings, and not in the demo database", async () => {
    await refused("NOT_SET_UP", { env: {} });
    db.prepare("INSERT INTO contract_demo VALUES (1)").run();
    await refused("DEMO_DATABASE");
  });

  test("not for a day that is not over, or that does not exist", async () => {
    await refused("DAY_NOT_OVER", { dates: ["2027-01-02"] });
    await refused("VALIDATION_ERROR", { dates: ["2026-02-30"] });
  });
});

describe("the daily job", () => {
  test("makes yesterday and every missed day once, and does not ask Stellar again", async () => {
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    const lines = [];
    const worker = reports.startReportWorker({ client, pause: async () => {}, log: (line) => lines.push(line) });
    try {
      await worker.firstRun;
      // Records are complete since December 28, and January 1 is the last finished day.
      expect(db.prepare("SELECT date FROM contract_reports ORDER BY date").all().map((row) => row.date)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
      expect(lines).toContain("2026-12-31: Everything matches.");
      client.readPayments.mockClear();
      await worker.run();
      expect(client.readPayments).not.toHaveBeenCalled();
      jest.setSystemTime(Date.parse("2027-01-03T00:10:00.000Z"));
      client.getLedgers.mockResolvedValue({ oldest: 1000, newest: 9000, oldestTime: 1, newestTime: Date.now() });
      await worker.run();
      expect(reports.listDays()[0]).toMatchObject({ date: "2027-01-02", report: { headline: "Everything matches", payments: 0 } });
    } finally {
      worker.stop();
      jest.useRealTimers();
    }
  });

  test("is off on Vercel, in the demo, without settings, and before the watcher ever ran", () => {
    expect(reports.startReportWorker({ env: { ...process.env, VERCEL: "1" } })).toBeNull();
    expect(reports.startReportWorker({ env: {} })).toBeNull();
    for (const table of TABLES) db.prepare(`DELETE FROM ${table}`).run();
    expect(reports.openDays({ contractId: config.contractId, now: NOW })).toEqual([]);
    db.prepare("INSERT INTO contract_demo VALUES (1)").run();
    expect(reports.startReportWorker({})).toBeNull();
  });

  test("stays apart from the older memo reports", async () => {
    await makeOne();
    expect(db.prepare("SELECT COUNT(*) AS n FROM settlement_reports").get().n).toBe(0);
  });
});
