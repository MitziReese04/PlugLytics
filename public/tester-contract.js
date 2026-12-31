// Talks to our tuition contract on Stellar Testnet: read invoices, prepare a payment, send it.
(function (root) {
  const INVOICE_ID = /^PL-[A-Z0-9]{8}$/;
  const PAY_WITHIN_SECONDS = 300; // The tester has 5 minutes to approve.
  const MAX_FEE = 3000000000n; // 300 XLM. Above this, something is wrong, so we stop.
  const MAX_PAYERS = 10; // Same as in the contract.

  // " pl-7k3m9qxa " -> "PL-7K3M9QXA". null when it does not look like an invoice ID.
  function cleanInvoiceId(text) {
    const id = String(text || "").trim().toUpperCase();
    return INVOICE_ID.test(id) ? id : null;
  }

  // The invoice's currency, as the contract says. null for a token that we do not know.
  function currencyOf(invoice, config) {
    return { [config.xlmAssetId]: "XLM", [config.usdcAssetId]: "USDC" }[invoice.asset] || null;
  }

  // The contract's data in a simpler shape.
  function toInvoice(id, data) {
    const payers = Object.entries(data.payers || {}).map(([address, record]) => ({
      address, paid: record.paid, refunded: record.refunded, payments: Number(record.payments),
    }));
    return { id, asset: data.asset, due: data.amount_due, paid: data.paid, refunded: data.refunded, remaining: data.amount_due - data.paid, payers };
  }

  // Problems we can see before asking the wallet. null means the invoice can be paid.
  function paymentProblem(invoice, address) {
    if (!invoice) return "INVOICE_NOT_FOUND";
    if (invoice.remaining <= 0n) return "ALREADY_PAID";
    if (invoice.payers.length >= MAX_PAYERS && !invoice.payers.some((payer) => payer.address === address)) return "TOO_MANY_PAYERS";
    return null;
  }

  // For a paid invoice: did this wallet pay it? "unknown" until a wallet is connected.
  function whoPaid(invoice, address) {
    if (!address) return "unknown";
    return invoice.payers.some((payer) => payer.address === address) ? "me" : "someone else";
  }

  function createContract(sdk, config, { TesterError, contractError }, server) {
    const { xdr, Address, nativeToScVal, scValToNative } = sdk;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    // Reads many invoices with one request. Unknown IDs are left out.
    async function getInvoices(ids) {
      const keys = ids.map((id) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
        contract: new Address(config.contractId).toScAddress(),
        key: xdr.ScVal.scvVec([nativeToScVal("Invoice", { type: "symbol" }), nativeToScVal(id, { type: "string" })]),
        durability: xdr.ContractDataDurability.persistent,
      })));
      const { entries } = await server.getLedgerEntries(...keys);
      return entries.map((entry) => {
        const { key, val } = entry.val.contractData;
        return toInvoice(String(scValToNative(key)[1]), scValToNative(val));
      });
    }

    const getInvoice = async (id) => (await getInvoices([id]))[0] || null;

    // Asks Testnet what paying the full remaining amount would cost. Sends nothing.
    async function preparePayment(invoice, address) {
      const problem = paymentProblem(invoice, address);
      if (problem) throw new TesterError(problem);
      const currency = currencyOf(invoice, config);
      if (!currency) throw new TesterError("OTHER_CURRENCY", invoice.asset);
      const account = await server.getAccount(address);
      const unpriced = new sdk.TransactionBuilder(account, { fee: sdk.BASE_FEE, networkPassphrase: config.networkPassphrase })
        .addOperation(new sdk.Contract(config.contractId).call("pay",
          nativeToScVal(address, { type: "address" }), nativeToScVal(invoice.id, { type: "string" }),
          nativeToScVal(invoice.asset, { type: "address" }), nativeToScVal(invoice.remaining, { type: "i128" })))
        .setTimeout(PAY_WITHIN_SECONDS)
        .build();
      const simulation = await server.simulateTransaction(unpriced);
      if (sdk.rpc.Api.isSimulationError(simulation)) throw contractError(simulation.error, currency);
      if (simulation.restorePreamble) throw new TesterError("NEEDS_RENEWAL");
      if (BigInt(simulation.minResourceFee) > MAX_FEE) throw new TesterError("FEE_TOO_HIGH", simulation.minResourceFee);
      const transaction = sdk.rpc.assembleTransaction(unpriced, simulation).build();
      return { transaction, currency, amount: invoice.remaining, fee: BigInt(transaction.fee) };
    }

    // Checks that the wallet signed exactly what we prepared, then sends it.
    async function send(payment, signedXdr) {
      const signed = sdk.TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase);
      const hashOf = (transaction) => Array.from(transaction.hash(), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const hash = hashOf(signed);
      if (hash !== hashOf(payment.transaction)) throw new TesterError("NOT_SENT", "The wallet signed a different transaction");
      const sent = { hash, expiresAt: Number(payment.transaction.timeBounds.maxTime) * 1000 };
      if (Date.now() > sent.expiresAt) throw new TesterError("EXPIRED");
      let answer;
      try {
        answer = await server.sendTransaction(signed);
      } catch (error) {
        console.error(error); // It may have arrived, so we check the result instead of failing.
        return sent;
      }
      if (answer.status === "TRY_AGAIN_LATER") throw new TesterError("BUSY");
      if (answer.status === "ERROR") {
        const reason = JSON.stringify(answer.errorResult || "", (key, value) => (typeof value === "bigint" ? String(value) : value));
        if (/toolate/i.test(reason)) throw new TesterError("EXPIRED", reason);
        if (/insufficientbalance/i.test(reason)) throw new TesterError(payment.currency === "USDC" ? "USDC_LOW_XLM" : "LOW_BALANCE", reason);
        throw new TesterError("NOT_SENT", reason);
      }
      return sent;
    }

    // Waits for the result. Never guesses: if Testnet does not say, the result is unknown.
    async function waitForResult({ hash, expiresAt }, seconds = 60) {
      const stopAt = Date.now() + seconds * 1000;
      do {
        const askedAt = Date.now();
        const answer = await server.getTransaction(hash).catch(() => null);
        if (answer && answer.status === "SUCCESS") return;
        if (answer && answer.status === "FAILED") throw new TesterError("PAYMENT_FAILED", hash);
        // Too old to be accepted anymore, and Testnet does not have it: it never happened.
        if (answer && answer.status === "NOT_FOUND" && askedAt > expiresAt + 60000) throw new TesterError("EXPIRED", hash);
        await wait(2000);
      } while (Date.now() < stopAt);
      throw new TesterError("RESULT_UNKNOWN", hash);
    }

    return { getInvoices, getInvoice, preparePayment, send, waitForResult };
  }

  const api = { cleanInvoiceId, toInvoice, currencyOf, paymentProblem, whoPaid, createContract };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TesterContract = api;
})(typeof window !== "undefined" ? window : globalThis);
