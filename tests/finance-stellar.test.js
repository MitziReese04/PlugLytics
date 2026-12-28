const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");
const db = require("../src/db");
const { clearFinanceCache } = require("../src/utils/financeCache");

// Invoices paid with Stellar in the admin's finance totals.
const MERCHANT = `G${"M".repeat(55)}`;
const student = db.prepare("SELECT s.id, s.program_id FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = 'student@pluglytics.local'").get();
const term = db.prepare("SELECT id, code FROM terms WHERE is_current = 1").get();
const specialization = db.prepare("SELECT sp.name FROM programs p JOIN specializations sp ON sp.id = p.specialization_id WHERE p.id = ?").get(student.program_id).name;
const tokens = {};
const invoices = [];
let number = 0;

const get = async (url, role = "admin") => (await request(app).get(`/api/v1${url}`).set("Authorization", `Bearer ${tokens[role]}`)).body.data;
async function totals(query = "") {
  clearFinanceCache();
  const [overview] = await get(`/admin/finance/overview${query}`);
  const sum = (rows, field) => Math.round(rows.reduce((total, row) => total + row[field], 0) * 100) / 100;
  return {
    netBilled: overview.netBilled, collected: overview.collected, outstanding: sum(await get(`/admin/finance/outstanding${query}`), "outstanding"),
    income: (await get(`/admin/finance/income-by-specialization${query}`)).find((row) => row.specialization === specialization).income,
  };
}
const change = (before, after) => Object.fromEntries(Object.keys(before).map((key) => [key, Math.round((after[key] - before[key]) * 100) / 100]));

function addInvoice({ amount = 5, cash = 0 } = {}) {
  const id = Number(db.prepare("INSERT INTO invoices (student_id, term_id, amount, issued_at, due_at) VALUES (?, ?, ?, '2026-12-01T00:00:00Z', '2099-01-01T00:00:00Z')").run(student.id, term.id, amount).lastInsertRowid);
  if (cash) db.prepare("INSERT INTO payments (invoice_id, amount, method, paid_at) VALUES (?, ?, 'cash', '2026-12-02T00:00:00Z')").run(id, cash);
  invoices.push(id);
  return id;
}
function payContract(id, { asset = "XLM", amount = "12.5000000" } = {}) {
  number += 1;
  const code = `PL-FIN${String(number).padStart(5, "0")}`;
  db.prepare("INSERT INTO contract_invoices (invoice_id, contract_invoice_id, contract_id, asset, amount, amount_paid, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'registered', '2026-12-29')").run(id, code, `C${"A".repeat(55)}`, asset, amount, amount);
  db.prepare("INSERT INTO contract_payments (invoice_id, payment_id, found_by, confirmed_at) VALUES (?, ?, 'contract', '2026-12-29')").run(id, `pay_FIN${number}`);
}
function payMemo(id, { status = "completed", reason = null, invoiceAmount = "5.00" } = {}) {
  number += 1;
  const done = status === "completed";
  db.prepare(`INSERT INTO payment_requests (id, invoice_id, amount, asset, memo, destination, status, reason, tx_hash, amount_received, ledger, quoted_rate, rate_source, invoice_currency, invoice_amount, expires_at, completed_at)
    VALUES (?, ?, '12.5000000', 'XLM', ?, ?, ?, ?, ?, ?, ?, '2.5', 'manual', 'USD', ?, '2099-01-01T00:00:00Z', ?)`)
    .run(`pay_MEMO${number}`, id, `PL-MEMO${number}`, MERCHANT, status, reason, done ? String(number).padStart(64, "a") : null, done ? "12.5000000" : null, done ? 5 : null, invoiceAmount, done ? "2026-12-29T00:00:00Z" : null);
}

beforeAll(async () => {
  for (const role of ["admin", "student"]) tokens[role] = (await request(app).post("/api/v1/auth/login").send({ email: `${role}@pluglytics.local`, password: "Demo123!" })).body.data.token;
});
afterEach(() => {
  for (const id of invoices.splice(0)) {
    for (const table of ["contract_payments", "contract_invoices", "payment_requests", "payments"]) db.prepare(`DELETE FROM ${table} WHERE invoice_id = ?`).run(id);
    db.prepare("DELETE FROM invoices WHERE id = ?").run(id);
  }
  clearFinanceCache();
});

describe("finance totals with Stellar payments", () => {
  test.each([
    ["12.5 XLM through the contract", (id) => payContract(id)],
    ["5 USDC through the contract", (id) => payContract(id, { asset: "USDC", amount: "5.0000000" })],
    ["12.5 XLM with a memo", (id) => payMemo(id)],
  ])("%s for a 5 USD invoice counts as 5 USD", async (name, pay) => {
    const id = addInvoice();
    const before = await totals();
    pay(id);
    expect(change(before, await totals())).toEqual({ netBilled: 0, collected: 5, outstanding: -5, income: 5 });
  });

  test("an invoice that has both kinds of payment counts once", async () => {
    const id = addInvoice();
    const before = await totals();
    payMemo(id);
    payContract(id);
    payMemo(id);
    expect(change(before, await totals())).toMatchObject({ collected: 5, outstanding: -5 });
  });

  test("after a part in cash, only the rest is added", async () => {
    const id = addInvoice({ cash: 2 });
    const before = await totals();
    payContract(id, { amount: "7.5000000" });
    expect(change(before, await totals())).toMatchObject({ collected: 3, outstanding: -3 });
  });

  test("an invoice that was already paid in cash adds nothing", async () => {
    const id = addInvoice({ cash: 5 });
    const before = await totals();
    payMemo(id);
    expect(change(before, await totals())).toMatchObject({ collected: 0, outstanding: 0 });
  });

  test("requests that are not completed do not count", async () => {
    const id = addInvoice();
    const before = await totals();
    payMemo(id, { status: "pending" });
    payMemo(id, { status: "failed", reason: "expired" });
    expect(change(before, await totals())).toMatchObject({ collected: 0, outstanding: 0 });
  });

  test("the term filter includes the payment only in its own term", async () => {
    const id = addInvoice();
    const other = db.prepare("SELECT code FROM terms WHERE id <> ? LIMIT 1").get(term.id).code;
    const before = [await totals(`?term=${term.code}`), await totals(`?term=${other}`)];
    payContract(id);
    expect(change(before[0], await totals(`?term=${term.code}`))).toMatchObject({ collected: 5, outstanding: -5 });
    expect(change(before[1], await totals(`?term=${other}`))).toMatchObject({ collected: 0, outstanding: 0 });
  });
});

describe("what must not change", () => {
  test("students are asked for the same amounts as before", async () => {
    addInvoice({ amount: 9 });
    addInvoice({ amount: 8, cash: 3 });
    const paid = addInvoice({ amount: 7 });
    const asked = async () => Object.fromEntries((await get("/payments/invoices", "student")).map((row) => [row.id, row.outstanding]));
    const before = await asked();
    expect([before[invoices[0]], before[invoices[1]], before[paid]]).toEqual(["9.00", "5.00", "7.00"]);
    payMemo(paid, { invoiceAmount: "7.00" });
    expect(await asked()).toEqual({ ...before, [paid]: "0.00" });
  });

  test("the refund total stays the same", async () => {
    const before = await get("/admin/finance/refunds");
    payContract(addInvoice());
    payMemo(addInvoice());
    expect(await get("/admin/finance/refunds")).toEqual(before);
  });

  // Prices, refunds and reconciliation must keep using the original records.
  test("only the finance pages read the combined view", () => {
    const files = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(path.join(folder, entry.name)) : [path.join(folder, entry.name)]));
    const src = path.join(__dirname, "../src");
    const readers = files(src).filter((file) => file.endsWith(".js") && /(FROM|JOIN)\s+invoice_income/.test(fs.readFileSync(file, "utf8")));
    expect(readers.map((file) => path.relative(src, file).replace(/\\/g, "/"))).toEqual(["routes/admin.js"]);
  });

  test("a view is never written to, so no payment is copied", () => {
    expect(db.prepare("SELECT type FROM sqlite_master WHERE name = 'invoice_income'").get().type).toBe("view");
  });
});
