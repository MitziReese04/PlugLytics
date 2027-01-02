// Talks to the tuition contract on Stellar Testnet through Stellar RPC.
// It reads invoices, prepares transactions, and sends transactions that a wallet signed.
// It never holds a wallet's secret key and cannot sign anything.
const { toStroops, fromStroops } = require("../stellarHorizon");
const { loadStellarSdk } = require("../stellarSdk");

const SIGN_WITHIN_SECONDS = 300; // 5 minutes to approve in the wallet.
const MAX_FEE = 50000000n; // 5 XLM. A call costs about 0.02, so above this something is wrong.
const HALF_XLM = 5000000n; // Stellar keeps this locked for every entry a wallet has.
const ANSWER_WITHIN_MS = 8000;
const EVENTS_PER_PAGE = 1000;

// "5.0000000" -> "5", for messages.
const plain = (amount) => amount.replace(/\.?0+$/, "") || "0";

// definite: true means the network certainly did not accept anything.
class ContractError extends Error {
  constructor(code, message, { definite = true, cause } = {}) {
    super(message, { cause });
    this.code = code;
    this.definite = definite;
  }
}

const CONTRACT_ERRORS = {
  2: ["INVALID_INVOICE_ID", "The contract refused this invoice ID"],
  3: ["ALREADY_REGISTERED", "This invoice is already registered in the contract"],
  4: ["ASSET_NOT_ALLOWED", "The contract does not accept this asset"],
  5: ["INVALID_AMOUNT", "The contract refused this amount"],
  6: ["NOT_REGISTERED", "This invoice is not in the payment contract yet"],
  8: ["ALREADY_PAID", "This invoice is already paid"],
  9: ["INVOICE_CHANGED", "Part of this invoice was just paid. Check the new amount, then try again."],
  // Also the token's "not enough money" error, but the wallet's balance is checked before this.
  10: ["TOO_MANY_PAYERS", "Too many wallets already paid parts of this invoice. Please contact the school."],
  15: ["INVALID_DATE", "The contract refused this date"],
  16: ["ALREADY_SAVED", "The contract already has this hash as the newest one for this day"],
};

function fromSimulation(text) {
  const match = /Error\(Contract, #(\d+)\)/.exec(String(text));
  const [code, message] = (match && CONTRACT_ERRORS[match[1]]) || ["CONTRACT_REFUSED", "The contract refused this request"];
  return new ContractError(code, message, { cause: text });
}

async function loadSdk() {
  try {
    return await loadStellarSdk();
  } catch (error) {
    throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar payments are not working right now. Please try again later.", { cause: error });
  }
}

// tests/contract-client.test.js checks this file with plain Node, because Jest cannot load the SDK.
async function createContractClient(config, { sdk: givenSdk, server: givenServer } = {}) {
  const sdk = givenSdk || await loadSdk();
  const server = givenServer || new sdk.rpc.Server(config.rpcUrl);
  const { xdr, Address, Asset, Contract, Keypair, Operation, Transaction, TransactionBuilder, nativeToScVal, scValToNative } = sdk;
  const usdc = new Asset("USDC", config.usdcIssuer);
  const PAYMENT = nativeToScVal("payment_received", { type: "symbol" }).toXDR("base64");
  const REFUND = nativeToScVal("refund_issued", { type: "symbol" }).toXDR("base64");
  const assetNames = Object.fromEntries(Object.entries(config.assets).map(([name, id]) => [id, name]));

  // Every question to the network gets a time limit, and one clear error.
  async function ask(question) {
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("no answer in time")), ANSWER_WITHIN_MS);
    });
    try {
      return await Promise.race([question(), timeout]);
    } catch (error) {
      throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar Testnet could not be reached. Try again in a moment.", { definite: false, cause: error });
    } finally {
      clearTimeout(timer);
    }
  }

  // Reads up to 100 invoices with one request. Invoices that are not registered are left out.
  // ledger: the moment of the network (a ledger is a "page", one about every 5 seconds).
  async function readPage(contractInvoiceIds) {
    const keys = contractInvoiceIds.map((id) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
      contract: new Address(config.contractId).toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal("Invoice", { type: "symbol" }), nativeToScVal(id, { type: "string" })]),
      durability: xdr.ContractDataDurability.persistent,
    })));
    const { entries, latestLedger } = await ask(() => server.getLedgerEntries(...keys));
    const invoices = entries.map((entry) => {
      const { key, val } = entry.val.contractData;
      const data = scValToNative(val);
      return {
        contractInvoiceId: String(scValToNative(key)[1]),
        asset: assetNames[data.asset],
        amount: fromStroops(data.amount_due),
        amountPaid: fromStroops(data.paid),
        amountRefunded: fromStroops(data.refunded),
        registeredAt: new Date(Number(data.created_at) * 1000).toISOString(),
        ledger: latestLedger, // The totals are from this moment.
      };
    });
    return { invoices, ledger: latestLedger };
  }

  async function readInvoices(contractInvoiceIds) {
    const invoices = [];
    let ledger = 0;
    for (let start = 0; start < contractInvoiceIds.length; start += 100) {
      const page = await readPage(contractInvoiceIds.slice(start, start + 100));
      invoices.push(...page.invoices);
      ledger = Math.max(ledger, page.ledger);
    }
    return { invoices, ledger };
  }
  const getInvoices = async (contractInvoiceIds) => (await readInvoices(contractInvoiceIds)).invoices;

  // Reads payment and refund events after a saved cursor, or from a ledger the first time.
  // scannedTo: every event up to this ledger was read. newest: the network's newest ledger.
  // full: the page has no more room, so there can be more events in the last ledger.
  async function readPayments({ cursor, startLedger }) {
    const { events, cursor: next, latestLedger } = await ask(() => server.getEvents({
      ...(cursor ? { cursor } : { startLedger }),
      filters: [{ type: "contract", contractIds: [config.contractId], topics: [[PAYMENT, "*", "*"], [REFUND, "*", "*"]] }],
      limit: EVENTS_PER_PAGE,
    })).catch((error) => {
      if (/within the ledger range/i.test(String(error.cause && error.cause.message))) {
        throw new ContractError("POSITION_TOO_OLD", "The network no longer keeps events from this position");
      }
      throw error;
    });
    const read = (event) => {
      const [, contractInvoiceId, payer] = event.topic.map((item) => scValToNative(item));
      const { amount, asset } = scValToNative(event.value);
      return {
        id: event.id, contractInvoiceId: String(contractInvoiceId), payer, asset: assetNames[asset], amount: fromStroops(amount),
        txHash: event.txHash, ledger: event.ledger,
      };
    };
    const time = (event) => new Date(event.ledgerClosedAt).toISOString();
    const isRefund = (event) => scValToNative(event.topic[0]) === "refund_issued";
    return {
      cursor: next,
      scannedTo: Number(BigInt(next.split("-")[0]) >> 32n),
      newest: latestLedger,
      full: events.length >= EVENTS_PER_PAGE,
      events: events.filter((event) => !isRefund(event)).map((event) => ({ ...read(event), paidAt: time(event) })),
      refunds: events.filter(isRefund).map((event) => ({ ...read(event), refundedAt: time(event) })),
    };
  }

  // The oldest and newest ledger that the network can still tell us about, and when they closed.
  async function getLedgers() {
    const { oldestLedger, latestLedger, oldestLedgerCloseTime, latestLedgerCloseTime } = await ask(() => server.getHealth());
    return { oldest: oldestLedger, newest: latestLedger, oldestTime: Number(oldestLedgerCloseTime) * 1000, newestTime: Number(latestLedgerCloseTime) * 1000 };
  }

  // When one ledger closed.
  async function getLedgerTime(sequence) {
    const { ledgers } = await ask(() => server.getLedgers({ startLedger: sequence, pagination: { limit: 1 } }));
    if (!ledgers || !ledgers[0] || ledgers[0].sequence !== sequence) throw new ContractError("CONTRACT_UNAVAILABLE", "Stellar Testnet gave an incomplete answer. Try again in a moment.", { definite: false });
    return Number(ledgers[0].ledgerCloseTime) * 1000;
  }

  const registerCall = ({ contractInvoiceId, asset, amount }) => new Contract(config.contractId).call("register_invoice",
    nativeToScVal(contractInvoiceId, { type: "string" }),
    nativeToScVal(config.assets[asset], { type: "address" }),
    nativeToScVal(toStroops(amount), { type: "i128" }));

  const payCall = ({ contractInvoiceId, asset, amount, payer }) => new Contract(config.contractId).call("pay",
    nativeToScVal(payer, { type: "address" }),
    nativeToScVal(contractInvoiceId, { type: "string" }),
    nativeToScVal(config.assets[asset], { type: "address" }),
    nativeToScVal(toStroops(amount), { type: "i128" }));

  // "2026-12-31" -> 20261231, the way the contract writes a date.
  const contractDate = (date) => nativeToScVal(Number(date.replaceAll("-", "")), { type: "u32" });
  const anchorCall = ({ date, hash }) => new Contract(config.contractId).call("anchor_report", contractDate(date), xdr.ScVal.scvBytes(Buffer.from(hash, "hex")));

  // Every hash that the contract has for a day, oldest first: { version, hash, anchoredAt }.
  async function getReportHashes(date) {
    const key = (...parts) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
      contract: new Address(config.contractId).toScAddress(), key: xdr.ScVal.scvVec(parts), durability: xdr.ContractDataDurability.persistent,
    }));
    const name = (text) => nativeToScVal(text, { type: "symbol" });
    const number = (value) => nativeToScVal(value, { type: "u32" });
    const count = (await ask(() => server.getLedgerEntries(key(name("ReportVersions"), contractDate(date))))).entries[0];
    if (!count) return [];
    const versions = Array.from({ length: Math.min(scValToNative(count.val.contractData.val), 100) }, (_, index) => index + 1);
    const { entries } = await ask(() => server.getLedgerEntries(...versions.map((version) => key(name("Report"), contractDate(date), number(version)))));
    return entries.map((entry) => {
      const { key: saved, val } = entry.val.contractData;
      const report = scValToNative(val);
      return { version: scValToNative(saved)[2], hash: Buffer.from(report.hash).toString("hex"), anchoredAt: new Date(Number(report.anchored_at) * 1000).toISOString() };
    }).sort((a, b) => a.version - b.version);
  }

  async function getAccount(address, emptyMessage) {
    try {
      return await ask(() => server.getAccount(address));
    } catch (error) {
      if (/account not found/i.test(String(error.cause && error.cause.message))) throw new ContractError("WALLET_EMPTY", emptyMessage);
      throw error;
    }
  }

  // What a wallet can really spend. usdc is null when the wallet does not accept USDC yet.
  async function getBalances(address) {
    const accountId = Keypair.fromPublicKey(address).xdrAccountId();
    const { entries } = await ask(() => server.getLedgerEntries(
      xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId })),
      xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId, asset: usdc.toTrustLineXDRObject() })),
    ));
    let xlm = null;
    let usdcBalance = null;
    for (const { val } of entries) {
      if (val.type === "account") {
        const locked = (2n + BigInt(val.account.numSubEntries)) * HALF_XLM;
        const balance = BigInt(val.account.balance);
        xlm = balance > locked ? balance - locked : 0n;
      } else if (val.type === "trustline") {
        usdcBalance = BigInt(val.trustLine.balance);
      }
    }
    return { xlm, usdc: usdcBalance };
  }

  const hashOf = (transaction) => Buffer.from(transaction.hash()).toString("hex");
  const ready = (transaction) => ({ transaction: transaction.toXDR(), hash: hashOf(transaction), maximumFee: fromStroops(BigInt(transaction.fee)) });

  // Asks what a contract call would cost. Sends nothing.
  async function prepareCall(address, call, emptyMessage) {
    const account = await getAccount(address, emptyMessage);
    const unpriced = new TransactionBuilder(account, { fee: sdk.BASE_FEE, networkPassphrase: config.networkPassphrase })
      .addOperation(call).setTimeout(SIGN_WITHIN_SECONDS).build();
    const simulation = await ask(() => server.simulateTransaction(unpriced));
    if (sdk.rpc.Api.isSimulationError(simulation)) throw fromSimulation(simulation.error);
    if (simulation.restorePreamble) throw new ContractError("CONTRACT_NEEDS_RENEWAL", "The contract must be renewed before it can take invoices");
    const transaction = sdk.rpc.assembleTransaction(unpriced, simulation).build();
    if (BigInt(transaction.fee) > MAX_FEE) throw new ContractError("FEE_TOO_HIGH", "The Testnet network fee is unusually high right now. Try again later.");
    return ready(transaction);
  }

  const prepareRegistration = (invoice) => prepareCall(config.admin, registerCall(invoice), "The contract's admin wallet has no test XLM");

  const prepareAnchor = (report) => prepareCall(config.admin, anchorCall(report), "The contract's admin wallet has no test XLM");

  // Checks the wallet first, so the student gets a clear message instead of a contract error.
  async function preparePayment(payment) {
    const amount = toStroops(payment.amount);
    const { xlm, usdc: usdcBalance } = await getBalances(payment.payer);
    if (xlm === null) throw new ContractError("WALLET_EMPTY", "This wallet has no test XLM yet, and it needs a little for the network fee");
    if (payment.asset === "USDC") {
      if (usdcBalance === null) throw new ContractError("USDC_NOT_ALLOWED", "Your wallet does not accept USDC yet. Allow it once, then you can pay.");
      if (usdcBalance < amount) throw new ContractError("NOT_ENOUGH_USDC", `This invoice needs ${plain(payment.amount)} USDC, but your wallet has ${plain(fromStroops(usdcBalance))}`);
    }
    if (payment.asset === "XLM" && xlm < amount) {
      throw new ContractError("NOT_ENOUGH_XLM", `This invoice needs ${plain(payment.amount)} XLM and a small fee, but your wallet can spend ${plain(fromStroops(xlm))}`);
    }
    const prepared = await prepareCall(payment.payer, payCall(payment), "This wallet has no test XLM yet");
    const needed = toStroops(prepared.maximumFee) + (payment.asset === "XLM" ? amount : 0n);
    if (xlm < needed) throw new ContractError("NOT_ENOUGH_XLM", `You need ${plain(fromStroops(needed))} XLM, including the network fee, but your wallet can spend ${plain(fromStroops(xlm))}`);
    return prepared;
  }

  // A trustline: the wallet's permission to receive USDC. It locks 0.5 XLM.
  async function prepareUsdcPermission(address) {
    const account = await getAccount(address, "This wallet has no test XLM yet");
    const { xlm, usdc: usdcBalance } = await getBalances(address);
    if (usdcBalance !== null) throw new ContractError("USDC_ALREADY_ALLOWED", "Your wallet already accepts USDC");
    if (xlm < HALF_XLM + BigInt(sdk.BASE_FEE)) throw new ContractError("NOT_ENOUGH_XLM", "Your wallet needs at least 0.5 free test XLM to accept USDC");
    const transaction = new TransactionBuilder(account, { fee: sdk.BASE_FEE, networkPassphrase: config.networkPassphrase })
      .addOperation(Operation.changeTrust({ asset: usdc })).setTimeout(SIGN_WITHIN_SECONDS).build();
    return ready(transaction);
  }

  // The browser could send us anything. This accepts only the exact action we prepared, for
  // Testnet, signed by the wallet that it belongs to.
  function checkSigned(signedTransaction, { isExpected, wrongAction, wrongWallet }) {
    const refuse = (message) => { throw new ContractError("WRONG_TRANSACTION", message); };
    let transaction;
    try {
      transaction = TransactionBuilder.fromXDR(signedTransaction, config.networkPassphrase);
    } catch (error) {
      return refuse("The wallet did not return a valid signed transaction");
    }
    if (!(transaction instanceof Transaction)) return refuse("The wallet changed the transaction");
    const [operation, ...others] = transaction.operations;
    const { source } = transaction;
    if (others.length || !operation || (operation.source && operation.source !== source) || !isExpected(operation, source)) return refuse(wrongAction);
    const maxTime = Number(transaction.timeBounds && transaction.timeBounds.maxTime) * 1000;
    if (!maxTime || maxTime > Date.now() + 2 * SIGN_WITHIN_SECONDS * 1000) return refuse("The signed transaction has no valid time limit");
    if (maxTime <= Date.now()) throw new ContractError("EXPIRED", "The transaction was not approved within 5 minutes. Try again.");
    const key = Keypair.fromPublicKey(source);
    const signed = transaction.signatures.some((item) => {
      try {
        return key.verify(transaction.hash(), item.signature);
      } catch (error) {
        return false;
      }
    });
    if (!signed) throw new ContractError("WRONG_WALLET", wrongWallet);
    return { transaction, source, hash: hashOf(transaction), expiresAt: new Date(maxTime).toISOString() };
  }

  const isCall = (operation, call) => operation.type === "invokeHostFunction"
    && operation.func.toXDR("base64") === call.body.invokeHostFunctionOp.hostFunction.toXDR("base64");
  const CHANGED = "The signed transaction does not match this invoice. The invoice may have changed, so please try again.";

  const checkRegistration = (signedTransaction, invoice) => checkSigned(signedTransaction, {
    isExpected: (operation, source) => source === config.admin && isCall(operation, registerCall(invoice)),
    wrongAction: CHANGED, wrongWallet: "This was not signed with the contract's admin wallet on Testnet",
  });
  const checkAnchor = (signedTransaction, report) => checkSigned(signedTransaction, {
    isExpected: (operation, source) => source === config.admin && isCall(operation, anchorCall(report)),
    wrongAction: "The signed transaction does not match this report. Please try again.", wrongWallet: "This was not signed with the contract's admin wallet on Testnet",
  });
  const checkPayment = (signedTransaction, invoice) => checkSigned(signedTransaction, {
    isExpected: (operation, source) => isCall(operation, payCall({ ...invoice, payer: source })),
    wrongAction: CHANGED, wrongWallet: "This was not signed by the paying wallet on Testnet",
  });
  const checkUsdcPermission = (signedTransaction) => checkSigned(signedTransaction, {
    isExpected: (operation) => operation.type === "changeTrust" && operation.line.equals(usdc) && Number(operation.limit) > 0,
    wrongAction: "The signed transaction does something else than allowing USDC", wrongWallet: "This was not signed by your wallet on Testnet",
  });

  // Returns when the network has it, or may have it. Throws a definite error when it was refused.
  async function send({ transaction }) {
    let answer;
    try {
      answer = await ask(() => server.sendTransaction(transaction));
    } catch (error) {
      return; // It may have arrived, so the caller checks the result instead of failing.
    }
    if (answer.status === "TRY_AGAIN_LATER") throw new ContractError("NETWORK_BUSY", "Stellar Testnet is busy. Wait a minute, then try again.");
    if (answer.status === "ERROR") {
      const reason = JSON.stringify(answer.errorResult || "", (key, value) => (typeof value === "bigint" ? String(value) : value));
      throw new ContractError("NOT_ACCEPTED", "Stellar Testnet did not accept the transaction. Try again.", { cause: reason });
    }
  }

  // "success", "failed" or "not_found", and the time of the newest ledger the network told us about.
  async function getResult(hash) {
    const answer = await ask(() => server.getTransaction(hash));
    return { status: String(answer.status).toLowerCase(), networkTime: Number(answer.latestLedgerCloseTime) * 1000 };
  }

  return {
    getInvoices, readInvoices, readPayments, getLedgers, getLedgerTime, prepareRegistration, checkRegistration, prepareAnchor, checkAnchor, getReportHashes, preparePayment, checkPayment, prepareUsdcPermission, checkUsdcPermission, send, getResult,
  };
}

module.exports = { ContractError, createContractClient, SIGN_WITHIN_SECONDS };
