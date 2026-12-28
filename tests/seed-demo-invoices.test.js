// Runs against the seeded database (npm run seed).
const db = require("../src/db");
const { contractInvoiceId } = require("../src/contract/invoiceId");

describe("small demo invoices", () => {
  const rows = db.prepare(`
    SELECT i.*, u.email FROM invoices i JOIN students s ON s.id = i.student_id JOIN users u ON u.id = s.user_id
    WHERE i.id BETWEEN 2001 AND 2007 ORDER BY i.id
  `).all();

  test("the demo student has the old 50 USD invoice and six of 5 USD", () => {
    expect(rows.map((row) => [row.id, row.final_amount])).toEqual([[2001, 50], [2002, 5], [2003, 5], [2004, 5], [2005, 5], [2006, 5], [2007, 5]]);
    for (const row of rows) expect(row.email).toBe("student@pluglytics.local");
  });

  // If this fails, a rebuilt demo database gives other contract IDs, and paid invoices
  // would look unpaid after the next deploy.
  test("their contract IDs stay the same in every rebuild", () => {
    const settings = { secret: "a-fixed-code-only-for-this-test-1234567890", contractId: "CTEST" };
    expect(rows.map((row) => contractInvoiceId(row, settings))).toMatchInlineSnapshot(`
[
  "PL-5F5J4UDD",
  "PL-ASY7PJJ9",
  "PL-CMT4HDH4",
  "PL-T73RN5JH",
  "PL-J4D52NYW",
  "PL-M4MLSMA9",
  "PL-ZMZFCFTK",
]
`);
  });
});
