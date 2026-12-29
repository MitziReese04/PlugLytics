const fs = require("fs");
const path = require("path");
const script = require("../contracts/tuition/scripts/tester-invoices");
const { contractInvoiceId } = require("../src/contract/invoiceId");
const { loadPaymentPolicy } = require("../src/paymentPolicy");
const { loadContractConfig } = require("../src/contract/config");

// The plan of contracts/tuition/scripts/tester-invoices.js. A made-up code, and no network.
const config = loadContractConfig({ CONTRACT_INVOICE_SECRET: "test-only-code-".padEnd(40, "x") });
const policy = loadPaymentPolicy({});
const db = script.openDemoDatabase();
const plan = script.planRegistrations(db, config, policy);
afterAll(() => db.close());

const answer = (item, changes) => ({ contractInvoiceId: item.id, asset: "XLM", amount: item.amount, ...changes });

test("plans only the first invoice of student2@ to student31@, 12.5 XLM each", () => {
  const byNumber = [...plan].sort((a, b) => a.number - b.number);
  expect(byNumber.map((item) => item.number)).toEqual(Array.from({ length: 30 }, (_, i) => 2008 + i * 2));
  expect(byNumber.map((item) => item.account)).toEqual(Array.from({ length: 30 }, (_, i) => `student${i + 2}@`));
  expect(new Set(plan.map((item) => item.amount))).toEqual(new Set(["12.5000000"]));
  expect(new Set(plan.map((item) => item.id)).size).toBe(30);
});

test("the order on the blockchain does not follow the invoice numbers", () => {
  expect(plan.map((item) => item.id)).toEqual(plan.map((item) => item.id).sort());
  expect(plan.map((item) => item.number)).not.toEqual(plan.map((item) => item.number).sort((a, b) => a - b));
});

test("stops when the known IDs are different or missing", () => {
  const known = Object.fromEntries([2006, 2007].map((id) => [id, contractInvoiceId(db.prepare("SELECT * FROM invoices WHERE id = ?").get(id), config)]));
  expect(() => script.checkKnownIds(db, config, known)).not.toThrow();
  expect(() => script.checkKnownIds(db, { ...config, secret: "another-code-".padEnd(40, "y") }, known)).toThrow("STOPPED");
  expect(() => script.checkKnownIds(db, config, { 2006: known[2006] })).toThrow("#2007");
});

test("stops when the price is not 12.5 XLM", () => {
  expect(() => script.planRegistrations(db, config, loadPaymentPolicy({ PAYMENT_MANUAL_RATE_USD_XLM: "3" }))).toThrow("STOPPED");
});

test("skips registered invoices, and stops when one has another price", () => {
  const { registered, missing } = script.splitByContract(plan, [answer(plan[0]), answer(plan[4])]);
  expect(registered).toEqual([plan[0], plan[4]]);
  expect(missing).toHaveLength(28);
  expect(script.splitByContract(plan, plan.map((item) => answer(item))).missing).toEqual([]);
  expect(() => script.splitByContract(plan, [answer(plan[0], { asset: "USDC" })])).toThrow("STOPPED");
  expect(() => script.splitByContract(plan, [answer(plan[0], { amount: "5.0000000" })])).toThrow("STOPPED");
});

test("stops above 5 test XLM, or when the wallet has too little", () => {
  expect(() => script.requireAffordable(5, 100)).not.toThrow();
  expect(() => script.requireAffordable(5.01, 100)).toThrow("more than 5");
  expect(() => script.requireAffordable(1, 10)).toThrow("not have enough");
});

test("the script contains no real invoice IDs, because the repository is public", () => {
  const code = fs.readFileSync(path.join(__dirname, "../contracts/tuition/scripts/tester-invoices.js"), "utf8");
  expect(code).not.toMatch(/PL-[A-HJ-NP-Z2-9]{8}/);
});
