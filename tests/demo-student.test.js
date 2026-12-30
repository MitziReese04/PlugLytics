jest.mock("../src/contract/client", () => ({ ...jest.requireActual("../src/contract/client"), createContractClient: jest.fn() }));
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const request = require("supertest");
const app = require("../src/app");
const db = require("../src/db");
const { createContractClient } = require("../src/contract/client");
const { contractInvoiceId } = require("../src/contract/invoiceId");
const { loadContractConfig } = require("../src/contract/config");
const { EMAILS, giveDemoStudent } = require("../src/demoStudents");

const SECRET = "demo-student-test-".padEnd(40, "x"); // Not our private code: these PL- IDs are not real.
const name = (number) => `student${number}@pluglytics.local`;
const firstInvoice = (email, from = db) => from.prepare(`SELECT i.id, i.student_id, i.term_id, i.issued_at FROM invoices i JOIN students s ON s.id = i.student_id
  JOIN users u ON u.id = s.user_id WHERE u.email = ? AND i.final_amount = 5 ORDER BY i.id LIMIT 1`).get(email);
const saved = { ...process.env };
const REMEMBERED = `FROM contract_invoices WHERE invoice_id IN (SELECT i.id FROM invoices i JOIN students s ON s.id = i.student_id
  JOIN users u ON u.id = s.user_id WHERE u.email IN (${EMAILS.map(() => "?").join(", ")}))`;
let remembered; // What this computer already knew about these invoices. Put back at the end.
let paid; // Emails whose first invoice is paid, says the contract.
let partly;
let down;

beforeAll(() => { remembered = db.prepare(`SELECT * ${REMEMBERED}`).all(...EMAILS); });
afterAll(() => {
  db.prepare(`DELETE ${REMEMBERED}`).run(...EMAILS);
  for (const row of remembered) db.prepare(`INSERT INTO contract_invoices (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map((key) => `@${key}`).join(", ")})`).run(row);
});
beforeEach(() => {
  db.prepare(`DELETE ${REMEMBERED}`).run(...EMAILS);
  process.env.CONTRACT_INVOICE_SECRET = SECRET;
  paid = new Set();
  partly = new Set();
  down = false;
  const config = loadContractConfig();
  const inContract = new Map(EMAILS.map((email) => [contractInvoiceId(firstInvoice(email), config), email]));
  createContractClient.mockResolvedValue({
    getInvoices: async (ids) => {
      if (down) throw new Error("no network in this test");
      return ids.filter((id) => inContract.has(id)).map((id) => {
        const email = inContract.get(id);
        return { contractInvoiceId: id, asset: "XLM", amount: "12.5000000", amountPaid: paid.has(email) ? "12.5000000" : partly.has(email) ? "0.0000001" : "0.0000000", registeredAt: "2026-12-29T01:15:00.000Z" };
      });
    },
  });
});
afterEach(() => {
  process.env = { ...saved };
});
const click = () => request(app).post("/api/v1/auth/demo-student");

describe("the Student button", () => {
  test("only knows the 17 free demo students", () => {
    expect(EMAILS).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29].map(name));
  });

  test("signs in as a student, never as an admin", async () => {
    const { status, body } = await click().send({ email: "admin@pluglytics.local", role: "admin" });
    expect(status).toBe(200);
    expect(EMAILS).toContain(body.data.user.email);
    expect(body.data.testInvoice).toBe("ready");
    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${body.data.token}`);
    expect(me.body.data).toMatchObject({ role: "student", demoStudent: true, sampleData: true });
  });

  test("different visitors get different students", async () => {
    const later = Date.now() + 24 * 3600 * 1000; // Nobody got one recently.
    const given = [];
    for (let visitor = 0; visitor < 17; visitor += 1) given.push((await giveDemoStudent({ now: later + visitor })).user.email);
    expect(new Set(given).size).toBe(17);
    expect((await giveDemoStudent({ now: later + 100 })).user.email).toBe(given[0]); // Then the one that was given first.
  });

  test("skips students whose invoice is paid or partly paid", async () => {
    for (const email of EMAILS) if (email !== name(20) && email !== name(21)) paid.add(email);
    partly.add(name(21));
    for (let visitor = 0; visitor < 5; visitor += 1) expect((await click()).body.data).toMatchObject({ testInvoice: "ready", user: { email: name(20) } });
  });

  test("when none are left, says so, and still gives one of the 17 to look around", async () => {
    EMAILS.forEach((email) => paid.add(email));
    const { data } = (await click()).body;
    expect(data.testInvoice).toBe("none_left");
    expect(EMAILS).toContain(data.user.email);
  });

  test("never says that an invoice is ready when the contract cannot be asked", async () => {
    await click(); // Our database now remembers unpaid invoices. That is not a sure answer.
    down = true;
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect((await click()).body.data.testInvoice).toBe("unknown");
    process.env.CONTRACT_INVOICE_SECRET = "";
    expect((await click()).body.data.testInvoice).toBe("unknown");
    console.error.mockRestore();
  });

  test("the accounts that were given to people are not demo students", async () => {
    for (const email of ["student@pluglytics.local", name(2), name(12), name(30), name(33)]) {
      const { body } = await request(app).post("/api/v1/auth/login").send({ email, password: "Demo123!" });
      const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${body.data.token}`);
      expect(me.body.data).toMatchObject({ demoStudent: false, sampleData: email === "student@pluglytics.local" });
    }
  });
});

// The sample curriculum and calendar are only drawn by the page. If this fingerprint changes, the
// PL- IDs of the registered invoices change too, and nobody can pay them anymore.
test("the demo students keep their student number, invoices, amounts and PL- IDs", () => {
  const live = new Database(fs.readFileSync(path.join(__dirname, "../data/pluglytics.db"))); // A copy in memory.
  const facts = live.prepare(`SELECT u.email, s.student_number, i.id, i.student_id, i.term_id, i.issued_at, i.final_amount, i.currency FROM invoices i
    JOIN students s ON s.id = i.student_id JOIN users u ON u.id = s.user_id WHERE u.email IN (${EMAILS.map(() => "?").join(", ")}) ORDER BY i.id`).all(...EMAILS);
  live.close();
  const config = { ...loadContractConfig(), secret: SECRET };
  const rows = facts.map((invoice) => [...Object.values(invoice), contractInvoiceId(invoice, config)]);
  expect(rows).toHaveLength(17 * 6);
  expect(crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe("1b053b8f0d22e8d107644c14fe4322d87d13d80a1a7b85ae61650151cedf5b04");
});

test("the sign-in page gives nobody student@ by accident", async () => {
  const { text } = await request(app).get("/public/dashboard.html");
  expect(text).toContain('<button id="demoStudentButton" type="button">Student</button>');
  expect(text).not.toContain("student@pluglytics.local");
});
