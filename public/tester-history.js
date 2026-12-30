// Finds every payment that was ever made with our contract, in the public history of Testnet.
//
// The contract has no list of its payments, and its events are only kept for about 7 days. But
// each payment sends money to the school's test wallet, so that wallet's history has them all.
(function (root) {
  const PER_PAGE = 200; // The most that Testnet gives at once.
  const MAX_PAGES = 50; // Above this we stop with an error, instead of showing a number that is too low.
  const CALL = "HostFunctionTypeHostFunctionTypeInvokeContract";

  // One entry of the history as a payment. null when it is anything else, such as a refund.
  function toPayment(entry, sdk, config) {
    if (entry.type !== "invoke_host_function" || entry.function !== CALL || entry.transaction_successful !== true) return null;
    const read = (index) => sdk.scValToNative(sdk.xdr.ScVal.fromXDR(entry.parameters[index].value, "base64"));
    if (read(0) !== config.contractId || read(1) !== "pay") return null;
    const assets = { [config.xlmAssetId]: "XLM", [config.usdcAssetId]: "USDC" };
    const payment = { hash: entry.transaction_hash, paidAt: entry.created_at, wallet: read(2), invoiceId: String(read(3)), asset: assets[read(4)], amount: read(5) };
    if (!payment.asset || !/^[0-9a-f]{64}$/.test(payment.hash) || Number.isNaN(Date.parse(payment.paidAt))) throw new Error("A payment in the history could not be read");
    return payment;
  }

  function createHistory(sdk, config, fetcher = (...args) => root.fetch(...args)) {
    async function getRecords(path) {
      const response = await fetcher(`${config.horizonUrl}${path}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`The payment history answered ${response.status}`);
      return (await response.json())._embedded.records;
    }

    // All payments, newest first. ledger: the history is complete up to at least this one.
    async function getPayments() {
      const [{ sequence: ledger }] = await getRecords("/ledgers?order=desc&limit=1");
      const payments = [];
      let cursor = "";
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const records = await getRecords(`/accounts/${config.treasury}/payments?order=desc&limit=${PER_PAGE}${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
        for (const entry of records) {
          const payment = toPayment(entry, sdk, config);
          if (payment) payments.push(payment);
        }
        if (records.length < PER_PAGE) return { payments, ledger };
        cursor = records[records.length - 1].paging_token;
      }
      throw new Error("The payment history is too long to read completely");
    }

    return { getPayments };
  }

  const api = { PER_PAGE, MAX_PAGES, toPayment, createHistory };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TesterHistory = api;
})(typeof window !== "undefined" ? window : globalThis);
