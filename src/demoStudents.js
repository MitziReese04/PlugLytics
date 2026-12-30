// The demo students that the "Student" button on the sign-in page may give to a visitor.
//
// Never add these: student@ and student2@ to student12@ were given to people personally,
// student30@ and student31@ are already paid, and student32@ and student33@ are for our own tests.
const db = require("./db");
const service = require("./contract/service");
const { toStroops } = require("./stellarHorizon");

const FIRST = 13;
const LAST = 29;
const EMAILS = Array.from({ length: LAST - FIRST + 1 }, (_, index) => `student${FIRST + index}@pluglytics.local`);
const SAMPLE_EMAILS = new Set(["student@pluglytics.local", ...EMAILS]);
const KEEP_FOR_MS = 30 * 60 * 1000; // An account goes to somebody else only after this, if we can avoid it.

const marks = EMAILS.map(() => "?").join(", ");
const findAccounts = db.prepare(`SELECT id, email, role, name FROM users WHERE email IN (${marks}) AND role = 'student' AND is_active = 1`);
const findInvoices = db.prepare(`
  SELECT i.id, i.student_id, i.term_id, i.issued_at, s.user_id FROM invoices i JOIN students s ON s.id = i.student_id
  JOIN users u ON u.id = s.user_id WHERE u.email IN (${marks}) AND i.final_amount = 5
`);

const givenAt = new Map(); // user ID -> when. On Vercel every copy of the site has its own.

// A random account. Accounts that nobody got recently go first.
function choose(accounts, now, random) {
  const resting = accounts.filter((account) => !(now - givenAt.get(account.id) < KEEP_FOR_MS));
  const oldest = [...accounts].sort((a, b) => givenAt.get(a.id) - givenAt.get(b.id)).slice(0, 1);
  const from = resting.length ? resting : oldest;
  const account = from[Math.floor(random() * from.length)];
  givenAt.set(account.id, now);
  return account;
}

const isReady = ({ status, asset, amountPaid }) => status === "registered" && asset === "XLM" && toStroops(amountPaid) === 0n;

// testInvoice: "ready" = this student has an invoice that nobody paid any part of, says the contract.
// "none_left" = all are paid. "unknown" = we could not ask the contract. In both cases the visitor
// still gets one of these accounts, to look around.
async function giveDemoStudent({ now = Date.now(), random = Math.random } = {}) {
  const accounts = findAccounts.all(...EMAILS);
  if (accounts.length === 0) return null;
  const invoices = findInvoices.all(...EMAILS);
  const { available } = await service.sync(invoices);
  const ready = new Set(available ? invoices.filter((invoice) => isReady(service.find(invoice.id))).map((invoice) => invoice.user_id) : []);
  const free = accounts.filter((account) => ready.has(account.id));
  const user = choose(free.length ? free : accounts, now, random);
  return { user, testInvoice: free.length ? "ready" : available ? "none_left" : "unknown" };
}

module.exports = { EMAILS, giveDemoStudent, isDemoStudent: (email) => EMAILS.includes(email), hasSampleData: (email) => SAMPLE_EMAILS.has(email) };
