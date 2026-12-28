const { contractInvoiceId } = require("../src/contract/invoiceId");
const { loadContractConfig, contractConfigOrNull } = require("../src/contract/config");
const deployed = require("../contracts/tuition/testnet.json");

const secret = "test-only-code-".padEnd(40, "x");
const settings = { secret, contractId: deployed.contractId };
const invoice = { id: 2002, student_id: 1, term_id: 3, issued_at: "2025-01-10T09:00:00Z", amount: 5, final_amount: 5 };

describe("calculated contract invoice ID", () => {
  test("has the format the contract accepts, and is always the same for one invoice", () => {
    const id = contractInvoiceId(invoice, settings);
    expect(id).toMatch(/^PL-[A-HJ-NP-Z2-9]{8}$/);
    expect(contractInvoiceId({ ...invoice }, settings)).toBe(id);
  });

  test("a price change never gives a second ID", () => {
    expect(contractInvoiceId({ ...invoice, amount: 99, final_amount: 99 }, settings)).toBe(contractInvoiceId(invoice, settings));
  });

  test("another code, contract, student or invoice gives another ID", () => {
    const ids = [
      contractInvoiceId(invoice, settings),
      contractInvoiceId(invoice, { ...settings, secret: `${secret}y` }),
      contractInvoiceId(invoice, { ...settings, contractId: "COTHER" }),
      contractInvoiceId({ ...invoice, id: 2003 }, settings),
      contractInvoiceId({ ...invoice, student_id: 2 }, settings),
      contractInvoiceId({ ...invoice, issued_at: "2025-01-10T09:00:01Z" }, settings),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("20,000 invoices get 20,000 different IDs", () => {
    const ids = new Set(Array.from({ length: 20000 }, (_, id) => contractInvoiceId({ ...invoice, id: id + 1 }, settings)));
    expect(ids.size).toBe(20000);
  });

  test("an incomplete invoice is refused instead of getting a wrong ID", () => {
    expect(() => contractInvoiceId({ ...invoice, issued_at: undefined }, settings)).toThrow(/missing a detail/);
  });
});

describe("contract settings", () => {
  test("need a long private code", () => {
    for (const value of [undefined, "", "   ", "short"]) {
      expect(contractConfigOrNull({ CONTRACT_INVOICE_SECRET: value })).toBeNull();
    }
    expect(loadContractConfig({ CONTRACT_INVOICE_SECRET: secret })).toMatchObject({ contractId: deployed.contractId, admin: deployed.admin });
  });

  test("an error never shows the private code", () => {
    expect(() => loadContractConfig({ CONTRACT_INVOICE_SECRET: "my-short-code" })).toThrow(expect.not.objectContaining({ message: expect.stringContaining("my-short-code") }));
  });

  test("are refused outside Testnet", () => {
    expect(contractConfigOrNull({ CONTRACT_INVOICE_SECRET: secret, STELLAR_ENV: "production" })).toBeNull();
  });
});
