// Step 3: show the wallet's test XLM, and offer free test XLM when it has too little.
(function () {
  const app = window.TesterApp;
  const { TesterError } = window.TesterMessages;
  const { XLM, shortXlm, createStellar } = window.TesterStellar;
  const ENOUGH = 100n * XLM; // The invoice, the network fee, and some extra in case the fee goes up.

  if (window.StellarSdk) app.stellar = createStellar(window.StellarSdk, window.TesterConfig, window.TesterMessages);

  async function refreshBalance() {
    const { address } = app.state;
    app.say("moneyMessage", "");
    app.show("balanceInfo", false);
    app.show("faucetButton", false);
    app.show("balanceButton", false);
    app.done("stepMoney", false);
    if (!address) return app.say("moneyMessage", "Connect your wallet in step 2 first.");
    app.say("moneyMessage", "Checking your test XLM...");
    try {
      if (!app.stellar) throw new TesterError("LIBRARY_MISSING");
      const balance = await app.stellar.getBalance(address);
      if (address !== app.state.address) return; // The tester switched accounts meanwhile.
      app.state.balance = balance;
      const enough = balance !== null && balance >= ENOUGH;
      app.text("balanceAmount", `${shortXlm(balance || 0n)} test XLM`);
      app.show("balanceInfo", true);
      app.show("faucetButton", !enough);
      app.done("stepMoney", enough);
      if (enough) app.say("moneyMessage", "You have enough test XLM. Go to step 4.", "good");
      else app.say("moneyMessage", "You need some test XLM first. It is free. Click the button.");
    } catch (error) {
      app.state.balance = null;
      app.fail("moneyMessage", error);
      app.show("balanceButton", true);
    }
    app.emit("balance");
  }

  app.refreshBalance = refreshBalance;
  app.hasEnough = () => app.state.balance !== null && app.state.balance >= ENOUGH;
  app.on("wallet", refreshBalance);
  app.on("lowBalance", () => app.show("faucetButton", true));
  app.onClick("balanceButton", "moneyMessage", "Checking...", refreshBalance);
  app.onClick("faucetButton", "moneyMessage", "Getting your free test XLM...", async () => {
    try {
      await app.stellar.getFreeXlm(app.state.address);
    } catch (error) {
      if (error.code === "FAUCET_USED" && app.wallet.faucetUsed) throw new TesterError(app.wallet.faucetUsed, error.detail);
      throw error;
    }
    await refreshBalance();
  });
})();
