// The "Live Testnet results" box: all payments made with our contract, from the /pay page and
// from the student dashboard. Nothing here comes from our own database.
//
// Testnet's history tells which payments there were (tester-history.js). The contract's own saved
// data then confirms how many times each wallet paid each invoice.
(function (root) {
  const NEWEST = 10;
  const SHORT_LIST = 3; // Show more opens the rest.
  const MAX_LEDGERS_BEHIND = 24; // About 2 minutes. An older history is not "live" anymore.
  const IDS_PER_REQUEST = 200;
  const TRIES = 4;

  const payPageIds = (config) => [...config.testerInvoices, ...config.teamInvoices, ...config.publicInvoices];
  const shortWallet = (address) => `${address.slice(0, 4)}...${address.slice(-4)}`;

  // complete: false when the contract knows a payment that is not in the history yet.
  function countResults(payments, invoices, config) {
    const notPeople = new Set(config.notPeople);
    const payPage = new Set(payPageIds(config));
    const listed = payments.filter((payment) => !notPeople.has(payment.wallet));

    const counts = new Map(); // "invoice wallet" -> how many payments
    for (const { invoiceId, wallet } of listed) {
      const key = `${invoiceId} ${wallet}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    let complete = true;
    for (const invoice of invoices) {
      for (const payer of invoice.payers) {
        const key = `${invoice.id} ${payer.address}`;
        if (notPeople.has(payer.address) || payer.payments <= (counts.get(key) || 0)) continue;
        counts.set(key, payer.payments);
        complete = false;
      }
    }

    return {
      wallets: new Set([...counts.keys()].map((key) => key.split(" ")[1])).size,
      payments: [...counts.values()].reduce((total, count) => total + count, 0),
      complete,
      newest: [...listed].sort((a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt)).slice(0, NEWEST)
        .map(({ hash, paidAt, wallet, amount, asset, invoiceId }) => ({
          hash, paidAt, wallet: shortWallet(wallet), amount, asset, source: payPage.has(invoiceId) ? "Tester page" : "Student dashboard",
        })),
    };
  }

  // Reads everything again. Any problem is an error, so half a number is never shown.
  async function loadResults({ getPayments, getInvoices, getLatestLedger, config, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
    for (let attempt = 1; ; attempt += 1) {
      const [{ payments, ledger }, latest] = await Promise.all([getPayments(), getLatestLedger()]);
      if (!(ledger > 0) || Math.abs(latest - ledger) > MAX_LEDGERS_BEHIND) throw new Error(`The payment history is at ledger ${ledger}, but Testnet is at ${latest}`);
      const ids = [...new Set([...payPageIds(config), ...payments.map((payment) => payment.invoiceId)])];
      const invoices = [];
      for (let start = 0; start < ids.length; start += IDS_PER_REQUEST) invoices.push(...await getInvoices(ids.slice(start, start + IDS_PER_REQUEST)));
      const results = countResults(payments, invoices, config);
      // A payment from a moment ago can need a few seconds to appear in the history.
      if (results.complete || attempt === TRIES) return results;
      await wait(3000);
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { countResults, loadResults };
    return;
  }

  const app = root.TesterApp;
  const config = root.TesterConfig;
  const { formatXlm } = root.TesterStellar; // USDC has 7 decimals too.
  let newestRun = 0;
  let open = false; // Stays as the visitor left it when the numbers are updated.

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function showPayment(payment) {
    const row = document.createElement("li");
    const date = element("time", "tester-paid-date", new Date(payment.paidAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }));
    date.dateTime = payment.paidAt;
    const link = element("a", "tester-link", "View on Stellar Expert");
    link.href = `${config.explorerUrl}/tx/${payment.hash}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `View the payment from ${payment.wallet} on Stellar Expert`);
    row.append(
      element("strong", "tester-paid-amount", `${formatXlm(payment.amount)} ${payment.asset}`),
      element("span", "tester-paid-source", payment.source),
      date,
      element("span", "tester-paid-wallet", `Wallet ${payment.wallet}`),
      link,
    );
    return row;
  }

  function showList() {
    const rows = [...app.$("resultList").children];
    rows.forEach((row, index) => { row.hidden = !open && index >= SHORT_LIST; });
    app.show("resultMore", rows.length > SHORT_LIST);
    app.text("resultMore", open ? "Show less" : "Show more");
    app.$("resultMore").setAttribute("aria-expanded", String(open));
  }

  function show(wallets, payments, newest) {
    app.text("resultWallets", wallets);
    app.text("resultPayments", payments);
    app.$("resultList").replaceChildren(...newest.map(showPayment));
    app.show("resultNewest", newest.length > 0);
    showList();
  }

  async function refresh() {
    newestRun += 1;
    const run = newestRun;
    show("...", "...", []); // Old numbers never stay on the screen while new ones load.
    app.say("resultMessage", "");
    try {
      if (!root.StellarSdk) throw new Error("The Stellar library did not load");
      const results = await loadResults({
        getPayments: root.TesterHistory.createHistory(root.StellarSdk, config).getPayments,
        getInvoices: app.contract.getInvoices,
        getLatestLedger: async () => (await app.stellar.server.getLatestLedger()).sequence,
        config,
      });
      if (run !== newestRun) return; // A newer update has started meanwhile.
      show(String(results.wallets), String(results.payments), results.newest);
      const updated = `Updated at ${new Date().toLocaleTimeString()}.`;
      app.say("resultMessage", results.complete ? updated : `${updated} The totals are right, but the newest payment is not in the list yet. Click "Update numbers" in a minute.`);
    } catch (error) {
      if (run !== newestRun) return;
      console.error(error);
      show("-", "-", []);
      app.say("resultMessage", "The numbers could not load right now. Click \"Update numbers\" to try again.", "error");
    }
  }

  app.$("contractLink").href = `${config.explorerUrl}/contract/${config.contractId}`;
  app.$("resultMore").addEventListener("click", () => {
    open = !open;
    showList();
  });
  app.onClick("resultButton", "resultMessage", "Updating...", refresh);
  app.on("paid", refresh);
  refresh();
})(typeof window !== "undefined" ? window : globalThis);
