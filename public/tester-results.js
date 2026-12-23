// The "Live Testnet results" box. The numbers come from the contract itself, not from our
// own database. Testers and the PlugLytics team are counted together,
// for the private links and the public link.
(function (root) {
  const allIds = (config) => [...config.testerInvoices, ...config.teamInvoices, ...config.publicInvoices];

  function countResults(invoices, config) {
    const notPeople = new Set(config.notPeople);
    const counted = new Set(allIds(config));
    const wallets = new Set();
    let payments = 0;
    for (const invoice of invoices) {
      if (!counted.has(invoice.id)) continue;
      for (const payer of invoice.payers) {
        if (notPeople.has(payer.address)) continue;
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
      const ids = allIds(config);
      const invoices = await app.contract.getInvoices(ids);
      if (invoices.length !== ids.length) throw new Error("Some invoices are missing");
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
