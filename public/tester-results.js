// The "Live Testnet results" box. The numbers come from the contract itself, not from our
// own database. Wallets and invoices of the PlugLytics team are not counted.
(function (root) {
  function countResults(invoices, config) {
    const ours = new Set([...config.projectWallets, ...config.teamWallets]);
    const testerInvoices = new Set(config.testerInvoices);
    const wallets = new Set();
    let payments = 0;
    for (const invoice of invoices) {
      if (!testerInvoices.has(invoice.id)) continue;
      for (const payer of invoice.payers) {
        if (ours.has(payer.address)) continue;
        wallets.add(payer.address);
        payments += payer.payments;
      }
    }
    return { wallets: wallets.size, payments };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { countResults };
    return;
  }

  const app = root.TesterApp;
  const config = root.TesterConfig;

  async function refresh() {
    app.text("resultWallets", "...");
    app.text("resultPayments", "...");
    app.say("resultMessage", "");
    try {
      const invoices = await app.contract.getInvoices(config.testerInvoices);
      if (invoices.length !== config.testerInvoices.length) throw new Error("Some invoices are missing");
      const results = countResults(invoices, config);
      app.text("resultWallets", String(results.wallets));
      app.text("resultPayments", String(results.payments));
      app.say("resultMessage", `Updated at ${new Date().toLocaleTimeString()}.`);
    } catch (error) {
      console.error(error);
      app.text("resultWallets", "-");
      app.text("resultPayments", "-");
      app.say("resultMessage", "The numbers could not load right now. Click \"Update numbers\" to try again.", "error");
    }
  }

  app.$("contractLink").href = `${config.explorerUrl}/contract/${config.contractId}`;
  app.onClick("resultButton", "resultMessage", "Updating...", refresh);
  app.on("paid", refresh);
  refresh();
})(typeof window !== "undefined" ? window : globalThis);
