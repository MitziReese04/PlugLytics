const { execFileSync } = require("child_process");
const path = require("path");
const Database = require("better-sqlite3");
const request = require("supertest");
const app = require("../src/app");
const db = require("../src/db");

// The demo database with wrong records on purpose.
describe("npm run demo:reports", () => {
  const target = path.join(process.env.TEST_DATABASE_FOLDER, `report-demo-${process.pid}.db`);
  let demo;
  beforeAll(() => {
    execFileSync(process.execPath, [path.join(__dirname, "../scripts/report-demo.js"), "build", target], { env: { ...process.env } });
    demo = new Database(target, { readonly: true });
  });
  afterAll(() => demo.close());

  test("shows every kind of difference, a clean day, and a day that cannot be made", () => {
    const rows = demo.prepare("SELECT date, counts, lines FROM contract_reports ORDER BY date").all();
    expect(rows.map((row) => [row.date, JSON.parse(row.counts)])).toEqual([
      ["2026-12-22", { missing: 0, extra: 0, mismatch: 1, duplicate: 0, matched: 1 }],
      ["2026-12-28", { missing: 1, extra: 1, mismatch: 2, duplicate: 1, matched: 2 }],
      ["2026-12-31", { missing: 0, extra: 0, mismatch: 0, duplicate: 0, matched: 1 }],
    ]);
    expect(rows.flatMap((row) => JSON.parse(row.lines)).map((line) => `${line.kind} ${line.detail}`)).toEqual(expect.arrayContaining(["refund Wrong amount", "payment Wrong amount", "payment Wrong currency"]));
    expect(demo.prepare("SELECT date FROM contract_report_problems").all()).toEqual([{ date: "2026-12-30" }]);
  });

  test("every row of every file says DEMO", () => {
    for (const { csv } of demo.prepare("SELECT csv FROM contract_reports").all()) {
      for (const row of csv.trim().split("\n").slice(1)) expect(row.startsWith("DEMO - WRONG RECORDS ON PURPOSE - NOT A REAL REPORT,")).toBe(true);
    }
  });
});

describe("a website with the demo database", () => {
  const LABEL = "DEMO – WRONG RECORDS ON PURPOSE";
  const pages = ["index.html", "dashboard.html", "curriculum.html", "pay.html", "student-pay.html", "phone-pay.html"];
  const setDemo = (on) => db.exec(on ? "INSERT OR IGNORE INTO contract_demo VALUES (1)" : "DELETE FROM contract_demo");
  afterEach(() => setDemo(false));

  test("every page has the large label, and a normal website has none", async () => {
    const files = require("fs").readdirSync(path.join(__dirname, "../public")).filter((name) => name.endsWith(".html"));
    expect(pages).toEqual(expect.arrayContaining(files));
    for (const page of [...pages.map((name) => `/public/${name}`), "/public/", "/docs/"]) {
      setDemo(false);
      expect([page, (await request(app).get(page)).text.includes(LABEL)]).toEqual([page, false]);
      setDemo(true);
      const response = await request(app).get(page);
      expect([page, response.status, response.text.includes(LABEL)]).toEqual([page, 200, true]);
    }
  });

  test("nothing can be paid, registered, changed or approved, but signing in works", async () => {
    setDemo(true);
    const login = await request(app).post("/api/v1/auth/login").send({ email: "admin@pluglytics.local", password: "Demo123!" });
    expect(login.status).toBe(200);
    const auth = { Authorization: `Bearer ${login.body.data.token}` };
    for (const url of ["/contract-invoices/2002/prepare", "/contract-invoices/2002/submit", "/contract-payments/2002/prepare", "/payments", "/refunds", "/contract-reports/run", "/contract-reports/1/submit"]) {
      const response = await request(app).post(`/api/v1${url}`).set(auth).send({});
      expect([url, response.status, response.body.error.code]).toEqual([url, 409, "DEMO_DATABASE"]);
    }
    expect((await request(app).get("/api/v1/contract-reports").set(auth)).body.meta.problem.code).toBe("DEMO_DATABASE");
  });
});
