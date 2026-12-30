// Step 2: connect the Varial (formerly Freighter) wallet, and check that it is on Testnet.
// The wallet never gives us the secret key. It only shares the public address.
(function () {
  const app = window.TesterApp;
  const { TesterError, walletError, explain } = window.TesterMessages;
  const { networkPassphrase } = window.TesterConfig;
  let watcher = null;
  const varial = { checkBeforePaying, sign };

  function setAddress(address) {
    if (address === app.state.address) return;
    Object.assign(app.state, { address, balance: null });
    app.show("walletInfo", Boolean(address));
    app.text("walletAddress", address || "");
    app.done("stepConnect", Boolean(address));
    app.emit("wallet");
  }

  async function checkNetwork() {
    const details = await window.freighterApi.getNetworkDetails();
    if (details.error) throw walletError(details.error);
    if (details.networkPassphrase !== networkPassphrase) throw new TesterError("WRONG_NETWORK");
  }

  async function connect() {
    const wallet = window.freighterApi;
    if (!wallet) throw new TesterError("LIBRARY_MISSING");
    const status = await wallet.isConnected();
    if (status.error || !status.isConnected) throw new TesterError("NO_WALLET");
    const access = await wallet.requestAccess();
    if (access.error || !access.address) throw walletError(access.error || "refused");
    await checkNetwork();
    app.wallet = varial;
    setAddress(access.address);
    app.say("walletMessage", "Connected, and on Testnet.", "good");
    watch();
  }

  // Notices when the tester changes the account or network inside the wallet.
  function watch() {
    if (watcher) return;
    watcher = new window.freighterApi.WatchWalletChanges(2000);
    watcher.watch((now) => {
      if (now.error || app.wallet !== varial) return; // The student may use Albedo now.
      if (now.networkPassphrase !== networkPassphrase || !now.address) {
        setAddress(null);
        app.say("walletMessage", explain(new TesterError(now.address ? "WRONG_NETWORK" : "WALLET_ERROR")), "error");
      } else if (now.address !== app.state.address) {
        setAddress(now.address);
        app.say("walletMessage", "Connected, and on Testnet.", "good");
      }
    });
  }

  // Asked again just before paying, because the wallet can change at any time.
  async function checkBeforePaying() {
    await checkNetwork();
    const current = await window.freighterApi.getAddress();
    if (current.error || !current.address) throw walletError(current.error);
    if (current.address !== app.state.address) {
      setAddress(current.address);
      throw new TesterError("WALLET_CHANGED");
    }
  }

  async function sign(transactionXdr) {
    const signed = await window.freighterApi.signTransaction(transactionXdr, {
      networkPassphrase, address: app.state.address,
    });
    if (signed.error || !signed.signedTxXdr) throw walletError(signed.error || "refused");
    return signed.signedTxXdr;
  }

  app.wallet = varial;
  app.setAddress = setAddress;
  app.onClick("connectButton", "walletMessage", "Look at your wallet...", connect);
})();
