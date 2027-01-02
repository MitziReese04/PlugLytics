const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3");

const root = path.join(__dirname, "..");
const DEMO = path.join(root, "data/pluglytics.db");

// data/pluglytics.db is saved in Git and used by the live website. These tests stop a commit
// that contains somebody's own test data.
describe("the shared demo database", () => {
  let db;
  let folder;
  beforeAll(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "pluglytics-test-"));
    fs.copyFileSync(DEMO, path.join(folder, "demo.db"));
    db = new Database(path.join(folder, "demo.db"));
  });
  afterAll(() => {
    db.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test("contains no payments, keys, webhooks or contract records from tests", () => {
    const existing = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
    const mustBeEmpty = existing.filter((name) => /^(payment_requests|stellar_refunds|settlement_|reconciliation_|webhook_|api_keys|contract_)/.test(name));
    expect(mustBeEmpty.length).toBeGreaterThan(5);
    for (const name of mustBeEmpty) expect([name, db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get().n]).toEqual([name, 0]);
  });

  test("has the newest tables, and the small invoices for testers", () => {
    const wanted = [...fs.readFileSync(path.join(root, "src/schema.sql"), "utf8").matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((match) => match[1]);
    const existing = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
    expect(wanted.filter((name) => !existing.includes(name))).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n, MIN(id) AS first, MAX(id) AS last FROM invoices WHERE final_amount = 5").get()).toEqual({ n: 78, first: 2002, last: 2079 });
  });

  test("contains only demo accounts", () => {
    expect(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email NOT LIKE '%@pluglytics.local'").get().n).toBe(0);
  });
});

describe("local work", () => {
  test("the tests themselves use a temporary copy, never your own database", () => {
    const used = path.resolve(require("../src/db").name);
    expect(used.startsWith(path.resolve(process.env.TEST_DATABASE_FOLDER))).toBe(true);
    expect(used.startsWith(path.join(root, "data"))).toBe(false);
  });

  const load = (settings) => spawnSync(process.execPath, ["-e", "require('./src/db'); console.log(require('./src/config').databasePath)"], {
    cwd: root, encoding: "utf8", env: { ...process.env, DATABASE_PATH: "", VERCEL: "", ...settings },
  });

  test("cannot open the shared demo database", () => {
    const result = load({ DATABASE_PATH: "./data/pluglytics.db" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("shared demo database");
  });

  test("uses an own copy that Git ignores", () => {
    expect(load({}).stdout.trim()).toBe("./data/local.db");
    expect(spawnSync("git", ["check-ignore", "data/local.db"], { cwd: root, encoding: "utf8" }).stdout.trim()).toBe("data/local.db");
  });
});
