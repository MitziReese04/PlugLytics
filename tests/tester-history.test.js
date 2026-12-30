const { execFileSync } = require("child_process");
const { toPayment, createHistory, PER_PAGE, MAX_PAGES } = require("../public/tester-history");
const config = require("../public/tester-config");

// Stands in for the Stellar library: here, a value is simply itself.
const sdk = { scValToNative: (value) => value, xdr: { ScVal: { fromXDR: (value) => value } } };
const HASH = "a".repeat(64);
const entry = ({ contract = config.contractId, call = "pay", asset = config.xlmAssetId, ...changes } = {}) => ({
  type: "invoke_host_function", function: "HostFunctionTypeHostFunctionTypeInvokeContract", transaction_successful: true,
  transaction_hash: HASH, created_at: "2026-12-29T00:00:00Z", paging_token: "7",
  parameters: [contract, call, "GWALLET", "PL-TEST0001", asset, 125000000n].map((value) => ({ value })), ...changes,
});

describe("reading one entry of the history", () => {
  test("a payment with XLM or USDC", () => {
    const payment = { hash: HASH, paidAt: "2026-12-29T00:00:00Z", wallet: "GWALLET", invoiceId: "PL-TEST0001", amount: 125000000n };
    expect(toPayment(entry(), sdk, config)).toEqual({ ...payment, asset: "XLM" });
    expect(toPayment(entry({ asset: config.usdcAssetId }), sdk, config)).toEqual({ ...payment, asset: "USDC" });
  });

  test("anything else is left out: other contracts, refunds, failed calls and normal transfers", () => {
    for (const other of [{ contract: "COTHER" }, { call: "refund" }, { transaction_successful: false }, { type: "payment" }, { function: "HostFunctionTypeHostFunctionTypeUploadContractWasm" }]) {
      expect(toPayment(entry(other), sdk, config)).toBeNull();
    }
  });

  test("a payment that cannot be read is an error, so it is never silently missing", () => {
    for (const broken of [{ asset: "CUNKNOWN" }, { transaction_hash: "javascript:" }, { created_at: "soon" }]) expect(() => toPayment(entry(broken), sdk, config)).toThrow("could not be read");
  });

  test("the real Stellar library reads a real entry from Testnet", () => {
    const run = `(async () => {
      const real = { ...${JSON.stringify({ ...entry(), parameters: [] })}, parameters: ["AAAAEgAAAAF4S4r9nx9MzD66WAzgOobxkoKH3sxUVAoSIgCfq8/Xhg==", "AAAADwAAAANwYXkA", "AAAAEgAAAAAAAAAAMXiRdXq01JGXrT59HJYkslPlLZanZ9E/M3URjIEYB3Q=",
        "AAAADgAAAAtQTC1TVTdXNkc3QgA=", "AAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQ==", "AAAACgAAAAAAAAAAAAAAAAL68IA="].map((value) => ({ value })) };
      const payment = require("./public/tester-history").toPayment(real, await import("@stellar/stellar-sdk"), require("./public/tester-config"));
      console.log(JSON.stringify(payment, (key, value) => typeof value === "bigint" ? String(value) : value));
    })()`;
    const { wallet, invoiceId, asset, amount } = JSON.parse(execFileSync(process.execPath, ["-e", run], { cwd: `${__dirname}/..`, encoding: "utf8" }));
    expect({ wallet, invoiceId, asset, amount }).toEqual({ wallet: config.notPeople[2], invoiceId: "PL-SU7W6G7B", asset: "XLM", amount: "50000000" });
  });
});

describe("reading the whole history", () => {
  const answer = (records, { ok = true } = {}) => ({ ok, status: ok ? 200 : 503, json: async () => ({ _embedded: { records } }) });
  const position = answer([{ sequence: 500 }]);
  const full = Array.from({ length: PER_PAGE }, (_, index) => entry({ paging_token: String(index) }));

  test("asks only Testnet, and reads every page", async () => {
    const urls = [];
    const pages = [position, answer(full), answer([entry(), entry({ call: "refund" })])];
    const { payments, ledger } = await createHistory(sdk, config, async (url, options) => { urls.push(url); expect(options.cache).toBe("no-store"); return pages.shift(); }).getPayments();
    expect(payments).toHaveLength(PER_PAGE + 1);
    expect(ledger).toBe(500);
    expect(urls[0]).toBe("https://horizon-testnet.stellar.org/ledgers?order=desc&limit=1");
    expect(urls[1]).toBe(`https://horizon-testnet.stellar.org/accounts/${config.treasury}/payments?order=desc&limit=200`);
    expect(urls[2]).toBe(`${urls[1]}&cursor=199`);
  });

  test("a page that does not load is an error", async () => {
    for (const pages of [[answer([], { ok: false })], [position, answer([], { ok: false })], [position, answer(full), answer([], { ok: false })]]) {
      await expect(createHistory(sdk, config, async () => pages.shift()).getPayments()).rejects.toThrow("503");
    }
  });

  test("a history that is too long is an error, not a number that is too low", async () => {
    let asked = 0;
    await expect(createHistory(sdk, config, async (url) => { if (url.includes("/ledgers")) return position; asked += 1; return answer(full); }).getPayments()).rejects.toThrow("too long");
    expect(asked).toBe(MAX_PAGES);
  });
});
