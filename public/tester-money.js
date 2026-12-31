// Step 3: show the wallet's test XLM, and offer free test XLM when it has too little. For an invoice
// in USDC it also reads the wallet's USDC, for the two steps after this one (tester-usdc.js).
(function () {
  const app = window.TesterApp;
  const { TesterError } = window.TesterMessages;
  const { XLM, shortXlm, createStellar } = window.TesterStellar;
  const { createUsdc } = window.TesterUsdc;
  const ENOUGH = 100n * XLM; // The invoice, the network fee, and some extra in case the fee goes up.

  const USDC_ENOUGH = 5n * XLM; // The price is in USDC. XLM is only for the fees, and to allow USDC.
  const USDC_ALLOWED = XLM; // 0.5 XLM is then already locked. The fee is about 0.01 XLM.
  let request = 0;

  if (window.StellarSdk) {
    app.stellar = createStellar(window.StellarSdk, window.TesterConfig, window.TesterMessages);
    app.usdc = createUsdc(window.StellarSdk, window.TesterConfig, app.stellar.server);
  }

  const isUsdc = () => app.state.currency === "USDC";

  function hasEnough() {
    const { balance, usdc } = app.state;
    if (balance === null) return false;
    if (!isUsdc()) return balance >= ENOUGH;
    return balance >= (usdc === null || usdc === undefined ? USDC_ENOUGH : USDC_ALLOWED);
  }

  async function refreshBalance() {
    const { address } = app.state;
    const mine = ++request;
    app.state.usdc = undefined; // Not known. null = this wallet does not accept USDC yet.
    app.say("moneyMessage", "");
    app.show("balanceInfo", false);
    app.show("faucetButton", false);
    app.show("balanceButton", false);
    app.done("stepMoney", false);
    if (!address) return app.say("moneyMessage", "Connect your wallet in step 2 first.");
    app.say("moneyMessage", "Checking your test XLM...");
    try {
      if (!app.stellar) throw new TesterError("LIBRARY_MISSING");
      const [balance, usdc] = await Promise.all([app.stellar.getBalance(address), isUsdc() ? app.usdc.getBalance(address) : undefined]);
      if (mine !== request || address !== app.state.address) return; // The tester switched accounts meanwhile.
      Object.assign(app.state, { balance, usdc });
      const enough = hasEnough();
      app.text("balanceAmount", `${shortXlm(balance || 0n)} test XLM`);
      app.show("balanceInfo", true);
      app.show("faucetButton", !enough);
      app.done("stepMoney", enough);
      if (enough) app.say("moneyMessage", "You have enough test XLM. Go to step 4.", "good");
      else app.say("moneyMessage", "You need some test XLM first. It is free. Click the button.");
    } catch (error) {
      if (mine !== request) return;
      app.state.balance = null;
      app.fail("moneyMessage", error);
      app.show("balanceButton", true);
    }
    app.emit("balance");
  }

  app.refreshBalance = refreshBalance;
  app.hasEnough = hasEnough;
  app.on("wallet", refreshBalance);
  // The contract told us the currency. An invoice in USDC needs other steps.
  app.on("currency", () => {
    app.text("moneyIntro", isUsdc()
      ? "Your invoice is in USDC. You need only a little test XLM: for the network fee, and to allow USDC. We ask for 5. It is free and is not real money."
      : "You need test XLM to pay the invoice and a network fee. It is free and is not real money.");
    if (app.state.address) refreshBalance();
  });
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
