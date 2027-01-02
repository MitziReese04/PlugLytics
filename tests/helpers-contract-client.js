// Run by tests/contract-client.test.js with plain Node, because Jest cannot load the Stellar SDK.
// Uses throwaway keys and a stand-in network, so nothing is sent anywhere.
const assert = require("node:assert");
const { loadStellarSdk } = require("../src/stellarSdk");
const { createContractClient } = require("../src/contract/client");
const { loadContractConfig } = require("../src/contract/config");

(async () => {
const sdk = await loadStellarSdk();
const admin = sdk.Keypair.random();
const stranger = sdk.Keypair.random();
const real = loadContractConfig({ CONTRACT_INVOICE_SECRET: "x".repeat(40) });
const config = { ...real, admin: admin.publicKey() };
const invoice = { contractInvoiceId: "PL-7K3M9QXA", asset: "XLM", amount: "12.5000000" };
const answers = {};
const client = await createContractClient(config, {
  sdk,
  server: {
    getAccount: async (address) => new sdk.Account(address, "1"),
    simulateTransaction: async () => ({ error: "HostError: Error(Contract, #3)" }),
    sendTransaction: async () => answers.send(),
    getTransaction: async () => answers.result(),
    getLedgerEntries: async (...keys) => answers.entries(keys),
    getEvents: async (question) => answers.events(question),
    getHealth: async () => ({ oldestLedger: 10, latestLedger: 900, oldestLedgerCloseTime: "1800000000", latestLedgerCloseTime: "1800004450" }),
    getLedgers: async (question) => answers.ledgers(question),
  },
});

// Builds what a wallet would sign, with optional changes.
function signed({ changes = {}, signer = admin, source = admin.publicKey(), contractId = config.contractId, name = "register_invoice", seconds = 300, network = config.networkPassphrase, twice = false } = {}) {
  const wanted = { ...invoice, ...changes };
  const call = new sdk.Contract(contractId).call(name,
    sdk.nativeToScVal(wanted.contractInvoiceId, { type: "string" }),
    sdk.nativeToScVal(config.assets[wanted.asset], { type: "address" }),
    sdk.nativeToScVal(BigInt(wanted.amount.replace(".", "")), { type: "i128" }));
  const builder = new sdk.TransactionBuilder(new sdk.Account(source, "1"), { fee: "100000", networkPassphrase: network }).addOperation(call);
  if (twice) builder.addOperation(call);
  const transaction = builder.setTimeout(seconds).build();
  if (signer) transaction.sign(signer);
  return transaction;
}
const check = (options) => client.checkRegistration(signed(options).toXDR(), invoice);
const refuses = (options, code) => assert.throws(() => check(options), (error) => error.code === code && error.definite, JSON.stringify(options));

// What the student's wallet would sign.
const inFiveMinutes = Math.floor(Date.now() / 1000) + 300;
function signedPayment({ payer = stranger, from = payer.publicKey(), source = payer.publicKey(), changes = {}, signer = payer, network = config.networkPassphrase, fee = "100000" } = {}) {
  const wanted = { ...invoice, ...changes };
  const call = new sdk.Contract(config.contractId).call("pay", sdk.nativeToScVal(from, { type: "address" }), sdk.nativeToScVal(wanted.contractInvoiceId, { type: "string" }),
    sdk.nativeToScVal(config.assets[wanted.asset], { type: "address" }), sdk.nativeToScVal(BigInt(wanted.amount.replace(".", "")), { type: "i128" }));
  const transaction = new sdk.TransactionBuilder(new sdk.Account(source, "1"), { fee, networkPassphrase: network }).addOperation(call).setTimebounds(0, inFiveMinutes).build();
  transaction.sign(signer);
  return transaction.toXDR();
}
function signedTrust({ code = "USDC", issuer = config.usdcIssuer, limit } = {}) {
  const transaction = new sdk.TransactionBuilder(new sdk.Account(stranger.publicKey(), "1"), { fee: "100", networkPassphrase: config.networkPassphrase })
    .addOperation(sdk.Operation.changeTrust({ asset: new sdk.Asset(code, issuer), limit })).setTimeout(300).build();
  transaction.sign(stranger);
  return transaction.toXDR();
}

const tests = {
  "accepts a payment of exactly this invoice, from the wallet that signed it"() {
    assert.equal(client.checkPayment(signedPayment(), invoice).source, stranger.publicKey());
  },
  "refuses a payment with another amount, invoice, asset, payer or signature"() {
    const refused = (options, code = "WRONG_TRANSACTION") => assert.throws(() => client.checkPayment(signedPayment(options), invoice), (error) => error.code === code);
    refused({ changes: { amount: "12.4999999" } });
    refused({ changes: { contractInvoiceId: "PL-ZZZZZZZZ" } });
    refused({ changes: { asset: "USDC" } });
    refused({ from: admin.publicKey() });
    refused({ signer: admin }, "WRONG_WALLET");
    assert.throws(() => client.checkPayment(signed().toXDR(), invoice), (error) => error.code === "WRONG_TRANSACTION");
    assert.throws(() => client.checkRegistration(signedPayment(), invoice), (error) => error.code === "WRONG_TRANSACTION");
  },
  "refuses a payment signed for Mainnet, or with another wallet than the one that pays"() {
    const refused = (options) => assert.throws(() => client.checkPayment(signedPayment(options), invoice), (error) => error.code === "WRONG_WALLET");
    refused({ network: sdk.Networks.PUBLIC });
    refused({ signer: sdk.Keypair.random() });
    // Another fee gives another hash, so the proof from /prepare does not match (src/contract/proof.js).
    const hash = (options) => client.checkPayment(signedPayment(options), invoice).hash;
    assert.equal(hash(), hash());
    assert.notEqual(hash(), hash({ fee: "100001" }));
  },
  "accepts only the permission for the real test USDC"() {
    assert.ok(client.checkUsdcPermission(signedTrust()).hash);
    for (const options of [{ issuer: stranger.publicKey() === config.usdcIssuer ? "" : admin.publicKey() }, { code: "USDX" }, { limit: "0" }]) {
      assert.throws(() => client.checkUsdcPermission(signedTrust(options)), (error) => error.code === "WRONG_TRANSACTION");
    }
    assert.throws(() => client.checkUsdcPermission(signedPayment()), (error) => error.code === "WRONG_TRANSACTION");
  },
  async "checks the wallet's money before anything is signed"() {
    const wallet = (xlm, usdc) => {
      const entries = xlm === null ? [] : [{ val: { type: "account", account: { balance: xlm, numSubEntries: 1 } } }];
      if (usdc !== null) entries.push({ val: { type: "trustline", trustLine: { balance: usdc } } });
      answers.entries = () => ({ entries });
    };
    const refused = (asset, code) => assert.rejects(client.preparePayment({ ...invoice, asset, payer: stranger.publicKey() }), (error) => error.code === code);
    wallet(null, null);
    await refused("XLM", "WALLET_EMPTY");
    wallet(1000000000n, null);
    await refused("USDC", "USDC_NOT_ALLOWED");
    wallet(1000000000n, 124999999n);
    await refused("USDC", "NOT_ENOUGH_USDC");
    wallet(139999999n, null); // 14 XLM, but 1.5 is locked, so 12.4999999 can be spent
    await refused("XLM", "NOT_ENOUGH_XLM");
    await assert.rejects(client.prepareUsdcPermission(stranger.publicKey()).then(() => { throw new Error("allowed"); }), /allowed/);
    wallet(1000000000n, 0n);
    await assert.rejects(client.prepareUsdcPermission(stranger.publicKey()), (error) => error.code === "USDC_ALREADY_ALLOWED");
  },
  "accepts exactly the registration we asked for"() {
    const transaction = signed();
    const result = client.checkRegistration(transaction.toXDR(), invoice);
    assert.equal(result.hash, Buffer.from(transaction.hash()).toString("hex"));
    assert.ok(Date.parse(result.expiresAt) > Date.now());
  },
  "refuses another invoice, asset, amount, contract or function"() {
    refuses({ changes: { contractInvoiceId: "PL-ZZZZZZZZ" } }, "WRONG_TRANSACTION");
    refuses({ changes: { asset: "USDC" } }, "WRONG_TRANSACTION");
    refuses({ changes: { amount: "0.0000001" } }, "WRONG_TRANSACTION");
    refuses({ contractId: config.assets.XLM }, "WRONG_TRANSACTION");
    refuses({ name: "upgrade" }, "WRONG_TRANSACTION");
    refuses({ twice: true }, "WRONG_TRANSACTION");
    assert.throws(() => client.checkRegistration("not a transaction", invoice), (error) => error.code === "WRONG_TRANSACTION");
  },
  "refuses another wallet, a missing signature or another network"() {
    refuses({ source: stranger.publicKey(), signer: stranger }, "WRONG_TRANSACTION");
    refuses({ signer: stranger }, "WRONG_WALLET");
    refuses({ signer: null }, "WRONG_WALLET");
    refuses({ network: sdk.Networks.PUBLIC }, "WRONG_WALLET");
  },
  "refuses a transaction without a short time limit"() {
    refuses({ seconds: 0 }, "WRONG_TRANSACTION");
    refuses({ seconds: 86400 }, "WRONG_TRANSACTION");
  },
  "accepts only the exact date and hash of a report, signed by the admin wallet"() {
    const report = { date: "2026-12-31", hash: "ab".repeat(32) };
    const build = ({ date = 20261231, hash = report.hash, source = admin, signer = admin, name = "anchor_report", network = config.networkPassphrase } = {}) => {
      const call = new sdk.Contract(config.contractId).call(name, sdk.nativeToScVal(date, { type: "u32" }), sdk.xdr.ScVal.scvBytes(Buffer.from(hash, "hex")));
      const transaction = new sdk.TransactionBuilder(new sdk.Account(source.publicKey(), "1"), { fee: "100000", networkPassphrase: network }).addOperation(call).setTimeout(300).build();
      transaction.sign(signer);
      return transaction.toXDR();
    };
    assert.match(client.checkAnchor(build(), report).hash, /^[0-9a-f]{64}$/);
    const refused = (options, code) => assert.throws(() => client.checkAnchor(build(options), report), (error) => error.code === code);
    refused({ date: 20261230 }, "WRONG_TRANSACTION");
    refused({ hash: "cd".repeat(32) }, "WRONG_TRANSACTION");
    refused({ name: "upgrade" }, "WRONG_TRANSACTION");
    refused({ source: stranger, signer: stranger }, "WRONG_TRANSACTION");
    refused({ signer: stranger }, "WRONG_WALLET");
    refused({ network: sdk.Networks.PUBLIC }, "WRONG_WALLET");
    assert.throws(() => client.checkAnchor(signed().toXDR(), report), (error) => error.code === "WRONG_TRANSACTION");
  },
  async "reads every hash of a day from the contract"() {
    const { xdr, nativeToScVal } = sdk;
    const asked = [];
    answers.entries = (keys) => {
      asked.push(keys.map((key) => sdk.scValToNative(key.contractData.key)));
      if (asked.length === 1) return { entries: [{ val: { contractData: { val: nativeToScVal(2, { type: "u32" }) } } }] };
      return { entries: keys.map((key, index) => ({ val: { contractData: { key: key.contractData.key,
        val: nativeToScVal({ hash: Buffer.from(`${index + 1}`.repeat(64), "hex"), anchored_at: 1800000000n }) } } })).reverse() };
    };
    const saved = (version) => ({ version, hash: `${version}`.repeat(64), anchoredAt: "2027-01-15T08:00:00.000Z" });
    assert.deepEqual(await client.getReportHashes("2026-12-31"), [saved(1), saved(2)]);
    assert.deepEqual(asked, [[["ReportVersions", 20261231]], [["Report", 20261231, 1], ["Report", 20261231, 2]]]);
    assert.ok(xdr);
    answers.entries = () => ({ entries: [] });
    assert.deepEqual(await client.getReportHashes("2026-12-30"), []);
  },
  async "explains when the contract already has the invoice"() {
    await assert.rejects(client.prepareRegistration(invoice), (error) => error.code === "ALREADY_REGISTERED");
  },
  async "a refused transaction is certain, a lost connection is not an error"() {
    const ready = client.checkRegistration(signed().toXDR(), invoice);
    answers.send = () => ({ status: "ERROR", errorResult: { big: 1n } });
    await assert.rejects(client.send(ready), (error) => error.code === "NOT_ACCEPTED" && error.definite);
    answers.send = () => ({ status: "TRY_AGAIN_LATER" });
    await assert.rejects(client.send(ready), (error) => error.code === "NETWORK_BUSY");
    answers.send = () => { throw new Error("connection lost"); };
    await client.send(ready);
    answers.send = () => ({ status: "PENDING" });
    await client.send(ready);
  },
  async "reads the result of a transaction"() {
    answers.result = () => ({ status: "NOT_FOUND", latestLedgerCloseTime: "1800000000" });
    assert.deepEqual(await client.getResult("a"), { status: "not_found", networkTime: 1800000000000 });
  },
  async "reads invoices from the contract, and reports an unreachable network"() {
    const { xdr, nativeToScVal, Address } = sdk;
    const val = nativeToScVal({ amount_due: 125000000n, asset: new Address(config.assets.USDC), created_at: 1800000000n, paid: 10000000n, payers: {}, refunded: 2500000n });
    const key = xdr.ScVal.scvVec([nativeToScVal("Invoice", { type: "symbol" }), nativeToScVal(invoice.contractInvoiceId, { type: "string" })]);
    answers.entries = () => ({ latestLedger: 77, entries: [{ val: { contractData: { key, val } } }] });
    assert.deepEqual(await client.getInvoices([invoice.contractInvoiceId]), [{
      contractInvoiceId: "PL-7K3M9QXA", asset: "USDC", amount: "12.5000000", amountPaid: "1.0000000", amountRefunded: "0.2500000", registeredAt: "2027-01-15T08:00:00.000Z", ledger: 77,
    }]);
    answers.entries = () => { throw new Error("offline"); };
    await assert.rejects(client.getInvoices(["PL-7K3M9QXA"]), (error) => error.code === "CONTRACT_UNAVAILABLE" && !error.definite);
    assert.deepEqual(await client.getInvoices([]), []);
  },
  async "asks for at most 100 invoices at a time, and tells the newest ledger"() {
    const sizes = [];
    answers.entries = (keys) => { sizes.push(keys.length); return { entries: [], latestLedger: 500 + sizes.length }; };
    assert.deepEqual(await client.readInvoices(Array(230).fill("PL-7K3M9QXA")), { invoices: [], ledger: 503 });
    assert.deepEqual(sizes, [100, 100, 30]);
  },
  async "reads payment events, only of our contract"() {
    const { nativeToScVal, Address } = sdk;
    let question;
    answers.events = (asked) => {
      question = asked;
      return { latestLedger: 900, cursor: String(800n << 32n) + "-0000000001", events: [{
        id: "7-1", ledger: 799, ledgerClosedAt: "2026-12-28T18:09:36Z", txHash: "a".repeat(64),
        topic: [nativeToScVal("payment_received", { type: "symbol" }), nativeToScVal("PL-7K3M9QXA", { type: "string" }), new Address(stranger.publicKey()).toScVal()],
        value: nativeToScVal({ amount: 50000000n, asset: new Address(config.assets.USDC) }),
      }, {
        id: "7-2", ledger: 799, ledgerClosedAt: "2026-12-28T18:09:36Z", txHash: "b".repeat(64),
        topic: [nativeToScVal("refund_issued", { type: "symbol" }), nativeToScVal("PL-7K3M9QXA", { type: "string" }), new Address(stranger.publicKey()).toScVal()],
        value: nativeToScVal({ amount: 10000000n, asset: new Address(config.assets.USDC) }),
      }] };
    };
    assert.deepEqual(await client.readPayments({ startLedger: 20 }), { scannedTo: 800, newest: 900, full: false, cursor: String(800n << 32n) + "-0000000001", refunds: [{
      id: "7-2", contractInvoiceId: "PL-7K3M9QXA", payer: stranger.publicKey(), asset: "USDC", amount: "1.0000000", txHash: "b".repeat(64), ledger: 799, refundedAt: "2026-12-28T18:09:36.000Z",
    }], events: [{
      id: "7-1", contractInvoiceId: "PL-7K3M9QXA", payer: stranger.publicKey(), asset: "USDC", amount: "5.0000000", txHash: "a".repeat(64), ledger: 799, paidAt: "2026-12-28T18:09:36.000Z",
    }] });
    assert.equal(question.startLedger, 20);
    assert.deepEqual(question.filters[0].contractIds, [config.contractId]);
    await client.readPayments({ cursor: "5-1" });
    assert.equal(question.cursor, "5-1");
    assert.ok(!("startLedger" in question)); // The network refuses both together.
    answers.events = () => { throw Object.assign(new Error("startLedger must be within the ledger range: 10 - 900"), { code: -32600 }); };
    await assert.rejects(client.readPayments({ cursor: "5-1" }), (error) => error.code === "POSITION_TOO_OLD");
    answers.events = () => { throw new Error("offline"); };
    await assert.rejects(client.readPayments({ cursor: "5-1" }), (error) => error.code === "CONTRACT_UNAVAILABLE");
    assert.deepEqual(await client.getLedgers(), { oldest: 10, newest: 900, oldestTime: 1800000000000, newestTime: 1800004450000 });
  },
  async "tells when a ledger closed, and never guesses"() {
    answers.ledgers = ({ startLedger }) => ({ ledgers: [{ sequence: startLedger, ledgerCloseTime: "1800000500" }] });
    assert.equal(await client.getLedgerTime(110), 1800000500000);
    for (const wrong of [() => ({ ledgers: [] }), () => ({}), () => ({ ledgers: [{ sequence: 111, ledgerCloseTime: "1800000500" }] }), () => { throw new Error("offline"); }]) {
      answers.ledgers = wrong;
      await assert.rejects(client.getLedgerTime(110), (error) => error.code === "CONTRACT_UNAVAILABLE");
    }
  },
};

const results = [];
for (const [name, run] of Object.entries(tests)) {
  try {
    await run();
    results.push({ name, error: null });
  } catch (error) {
    results.push({ name, error: error.stack });
  }
}
console.log(JSON.stringify(results));
})();
