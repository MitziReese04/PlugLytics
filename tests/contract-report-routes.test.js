jest.mock("../src/contract/client", () => ({ ...jest.requireActual("../src/contract/client"), createContractClient: jest.fn() }));
const request = require("supertest");
const app = require("../src/app");
const db = require("../src/db");
const store = require("../src/contract/store");
const reports = require("../src/contract/reports");
const { compareDay } = require("../src/contract/compare");
const { hashOf } = require("../src/contract/reportFile");
const { ContractError, createContractClient } = require("../src/contract/client");
const { loadContractConfig } = require("../src/contract/config");
const { createWorld, at } = require("./helpers-contract-day");

const TX = "c".repeat(64);
const DATE = "2026-12-31";
const tokens = {};
let config;
let world;
let report;
let inContract;
const client = {
  prepareAnchor: jest.fn(async () => ({ transaction: "unsigned", hash: TX, maximumFee: "0.05" })),
  checkAnchor: jest.fn(() => ({ hash: TX })),
  send: jest.fn(async () => {}),
  getResult: jest.fn(async () => ({ status: "success", networkTime: 0 })),
  getReportHashes: jest.fn(async () => inContract),
};
const call = (method, path, { body, role = "admin" } = {}) => {
  const sent = request(app)[method](`/api/v1/contract-reports${path}`);
  if (role) sent.set("Authorization", `Bearer ${tokens[role]}`);
  return body ? sent.send(body) : sent;
};
function clean() {
  for (const table of ["contract_report_problems", "contract_demo", "contract_records_since", "contract_positions", "contract_report_anchors", "contract_report_approvals"]) db.prepare(`DELETE FROM ${table}`).run();
  db.exec("DROP TRIGGER IF EXISTS contract_reports_never_deleted; DELETE FROM contract_reports;");
  store.ensureContractTables();
}
const save = () => reports.findReport(reports.saveReport(compareDay(world), { contractId: config.contractId, madeBy: "command" }).id);

beforeAll(async () => {
  for (const role of ["admin", "student", "instructor"]) {
    tokens[role] = (await request(app).post("/api/v1/auth/login").send({ email: `${role}@pluglytics.local`, password: "Demo123!" })).body.data.token;
  }
});
beforeEach(() => {
  clean();
  process.env.CONTRACT_INVOICE_SECRET = "report-routes-".padEnd(40, "x");
  config = loadContractConfig();
  jest.clearAllMocks();
  createContractClient.mockReturnValue(client);
  inContract = [];
  world = createWorld();
  world.invoice("PL-AAAAAAAA");
  world.add("payment", "PL-AAAAAAAA", at("31T10:00"));
  report = save();
});
afterEach(() => {
  delete process.env.CONTRACT_INVOICE_SECRET;
  delete process.env.VERCEL;
  clean();
});

test("only admins can use any of it", async () => {
  const all = [["get", ""], ["get", "/hashes?date=2026-12-31"], ["post", "/run"], ["get", `/${report.id}`], ["get", `/${report.id}/report.csv`], ["post", `/${report.id}/prepare`], ["post", `/${report.id}/submit`], ["get", `/${report.id}/anchor`]];
  for (const [method, path] of all) {
    for (const role of ["student", "instructor"]) expect([path, (await call(method, path, { role })).status]).toEqual([path, 403]);
    expect([path, (await call(method, path, { role: null })).status]).toEqual([path, 401]);
  }
  expect(createContractClient).not.toHaveBeenCalled();
});

describe("reading reports", () => {
  test("the list shows the result of each day, and the day's details are complete", async () => {
    const list = (await call("get", "")).body;
    expect(list.data.find((day) => day.date === DATE).report).toMatchObject({ headline: "Everything matches", hash: report.hash, anchor: null });
    expect(list.meta.problem).toBeNull();
    const one = (await call("get", `/${report.id}`)).body.data;
    expect(one.lines).toHaveLength(1);
    expect(one).not.toHaveProperty("csv");
    expect((await call("get", "/999999")).status).toBe(404);
  });

  test("the downloaded file has every line, and its hash is the report's hash", async () => {
    const response = await call("get", `/${report.id}/report.csv`).buffer(true).parse((res, done) => {
      const parts = [];
      res.on("data", (part) => parts.push(part)).on("end", () => done(null, Buffer.concat(parts)));
    });
    expect(response.headers["content-disposition"]).toBe(`attachment; filename="contract-report-${DATE}-v1.csv"`);
    expect(hashOf(response.body)).toBe(report.hash);
    expect(response.body.toString().trim().split("\n")).toHaveLength(2 + report.lines.length);
  });

  test("on the live website it says why there are no reports", async () => {
    clean();
    process.env.VERCEL = "1";
    const list = (await call("get", "")).body;
    expect(list.data).toEqual([]);
    expect(list.meta.problem).toMatchObject({ code: "TEMPORARY_DATABASE", message: expect.stringContaining("temporary database") });
    expect((await call("post", "/run", { body: { date: DATE } })).body.error.code).toBe("TEMPORARY_DATABASE");
  });

  test("a wrong day is refused with a clear message", async () => {
    expect((await call("post", "/run", { body: { date: "yesterday" } })).status).toBe(400);
    expect((await call("post", "/run", { body: { date: "2026-02-30" } })).status).toBe(400);
    expect((await call("post", "/run", { body: { date: "2999-01-01" } })).body.error.code).toBe("DAY_NOT_OVER");
  });

  test("gives the hashes of the contract, also on the live website", async () => {
    process.env.VERCEL = "1";
    inContract = [{ version: 1, hash: report.hash, anchoredAt: at("31T20:00") }];
    expect((await call("get", `/hashes?date=${DATE}`)).body.data).toEqual(inContract);
    expect((await call("get", "/hashes?date=x")).status).toBe(400);
  });
});

describe("approving the hash in the admin's wallet", () => {
  const prepare = (walletAddress = config.admin) => call("post", `/${report.id}/prepare`, { body: { walletAddress } });
  const submit = () => call("post", `/${report.id}/submit`, { body: { signedTransaction: "signed" } });
  const check = () => call("get", `/${report.id}/anchor?transaction=${TX}`);

  test("prepares, sends, and shows it as saved only when the contract has it", async () => {
    expect((await prepare()).body.data).toMatchObject({ transaction: "unsigned", date: DATE, reportHash: report.hash });
    expect(client.prepareAnchor.mock.calls[0][0]).toMatchObject({ date: DATE, hash: report.hash });
    expect((await submit()).status).toBe(202);
    expect(client.checkAnchor.mock.calls[0]).toEqual(["signed", expect.objectContaining({ date: DATE, hash: report.hash })]);
    client.getResult.mockResolvedValueOnce({ status: "not_found" });
    expect((await check()).body.data).toMatchObject({ anchor: null, transactionStatus: "not_found" });
    expect(reports.findReport(report.id).anchor).toBeNull();
    inContract = [{ version: 1, hash: report.hash, anchoredAt: "2027-01-02T00:00:00.000Z" }];
    const anchor = { version: 1, anchoredAt: "2027-01-02T00:00:00.000Z", transactionHash: TX };
    expect((await check()).body.data).toMatchObject({ anchor, isNewest: true, otherHashes: 0 });
    expect(reports.findReport(report.id).anchor).toEqual(anchor);
  });

  test("another wallet, or a transaction for something else, is refused", async () => {
    expect((await prepare(config.treasury)).body.error).toMatchObject({ code: "WRONG_ADMIN_WALLET", details: { adminWallet: config.admin } });
    client.checkAnchor.mockImplementationOnce(() => { throw new ContractError("WRONG_TRANSACTION", "no"); });
    expect((await submit()).status).toBe(422);
    expect(client.send).not.toHaveBeenCalled();
    expect((await call("post", `/${report.id}/prepare`, { body: { walletAddress: config.admin, date: DATE } })).status).toBe(400);
  });

  test("only the newest version can be approved", async () => {
    world.saved[0].amount = "1.0000000";
    save();
    for (const response of [await prepare(), await submit()]) expect(response.body.error.code).toBe("NEWER_REPORT");
  });

  test("another hash in the contract is never shown as ours", async () => {
    inContract = [{ version: 1, hash: "d".repeat(64), anchoredAt: "2027-01-02T00:00:00.000Z" }];
    expect((await check()).body.data).toMatchObject({ anchor: null, otherHashes: 1, isNewest: false });
  });

  test("a demo report can never be approved", async () => {
    db.prepare("INSERT INTO contract_demo VALUES (1)").run();
    for (const response of [await prepare(), await submit()]) expect(response.body.error.code).toBe("DEMO_DATABASE");
    expect(client.prepareAnchor).not.toHaveBeenCalled();
    expect(client.send).not.toHaveBeenCalled();
  });

  test("the answers never contain the private code", async () => {
    for (const response of [await prepare(), await submit(), await check(), await call("get", "")]) expect(response.text).not.toContain(process.env.CONTRACT_INVOICE_SECRET);
  });
});
