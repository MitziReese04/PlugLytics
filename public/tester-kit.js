// Connects the wallets of the student guide through Stellar Wallets Kit: Varial, and the ones behind
// "More wallets". Albedo also uses the kit (contract-albedo.js). On /pay, nothing in this file runs.
(function (root) {
  const app = root.TesterApp;
  const { TesterError, walletError } = root.TesterMessages;
  const { networkPassphrase } = root.TesterConfig;
  if (!app.student) return;

  const wallets = root.TesterWalletList.filter((wallet) => wallet.on);
  const onPhone = root.DeviceCheck.isPhone(root.navigator);
  let ready = null;

  function getKit() {
    if (!ready) {
      ready = root.ContractWallet.loadKitScript().then((parts) => {
        const modules = ["VarialModule", ...wallets.map((wallet) => wallet.module)].map((name) => new parts[name]());
        parts.StellarWalletsKit.init({ modules, network: networkPassphrase });
        return parts.StellarWalletsKit;
      }).catch((error) => {
        ready = null; // So a second click can try again.
        throw new TesterError("LIBRARY_MISSING", error);
      });
    }
    return ready;
  }

  // The kit works with one wallet at a time. So we choose it right before each question.
  async function ask(id, question) {
    const kit = await getKit();
    kit.setWallet(id);
    return question(kit);
  }

  const isInstalled = (id) => ask(id, (kit) => kit.selectedModule.isAvailable());

  // tester-wallet.js talks to Varial. Here it gets the same functions, but they go through the kit.
  // So the steps, words and checks stay the same. The kit cannot notice a changed account, so that
  // part still comes from Varial's own library.
  function varialThroughKit({ WatchWalletChanges }) {
    const answer = (question) => ask("varial", question).catch((error) => {
      if (error instanceof TesterError) throw error;
      return { error };
    });
    return {
      WatchWalletChanges,
      isConnected: async () => ({ isConnected: await isInstalled("varial") }),
      requestAccess: () => answer((kit) => kit.fetchAddress()),
      getAddress: () => answer((kit) => kit.selectedModule.getAddress({ skipRequestAccess: true })),
      getNetworkDetails: () => answer((kit) => kit.getNetwork()),
      signTransaction: (transactionXdr, options) => answer((kit) => kit.signTransaction(transactionXdr, options)),
    };
  }

  // True only when this address signed exactly this payment, for Testnet. A signature for another
  // network does not fit, because the network's name is part of what a wallet signs.
  function isSignedForTestnet(transactionXdr, signedXdr, address) {
    try {
      const { TransactionBuilder, Keypair } = root.StellarSdk;
      const hash = TransactionBuilder.fromXDR(transactionXdr, networkPassphrase).hash();
      const { signatures } = TransactionBuilder.fromXDR(signedXdr, networkPassphrase);
      return signatures.some(({ signature }) => Keypair.fromPublicKey(address).verify(hash, signature));
    } catch {
      return false;
    }
  }

  // The messages for Varial name Varial, so these wallets have their own.
  function explained(error) {
    if (error instanceof TesterError) return error;
    if (/cancel/i.test(String(error && error.message))) return new TesterError("WALLET_REFUSED", error);
    const known = walletError(error);
    return known.code === "WALLET_ERROR" ? new TesterError("OTHER_WALLET_ERROR", error) : known;
  }

  // These wallets may not tell us their network. So we ask them to sign for Testnet, and check
  // the signature before anything is sent.
  function createOtherWallet({ id }) {
    const question = (work) => ask(id, work).catch((error) => { throw explained(error); });

    async function getAddress() {
      const { address } = await question((kit) => kit.fetchAddress());
      if (!address) throw new TesterError("OTHER_WALLET_ERROR");
      return address;
    }

    return {
      faucetUsed: "OTHER_FAUCET_USED",
      getAddress,
      async checkBeforePaying() {
        const address = await getAddress();
        if (address === app.state.address) return;
        app.setAddress(address);
        const changed = new TesterError("WALLET_CHANGED");
        app.say("walletMessage", changed.message, "error"); // Step 4 clears its own message for the new price.
        throw changed;
      },
      async sign(transactionXdr) {
        const { address } = app.state;
        const { signedTxXdr } = await question((kit) => kit.signTransaction(transactionXdr, { address, networkPassphrase }));
        if (!signedTxXdr) throw new TesterError("WALLET_REFUSED");
        if (!isSignedForTestnet(transactionXdr, signedTxXdr, address)) throw new TesterError("NOT_FOR_TESTNET");
        return signedTxXdr;
      },
    };
  }

  function addToList(details) {
    const { id, name, icon, website } = details;
    const wallet = createOtherWallet(details);
    const row = root.document.createElement("div");
    const image = root.document.createElement("img");
    const button = root.document.createElement("button");
    row.className = "tester-wallet";
    Object.assign(image, { src: icon, alt: "", width: 40, height: 40 });
    Object.assign(button, { id: `${id}Button`, type: "button", className: "tester-button light small", textContent: `Connect with ${name}` });
    row.append(image, button);
    app.$("moreWalletsList").append(row);

    app.onClick(button.id, "walletMessage", "Look at your wallet...", async () => {
      app.show("walletMissing", false);
      if (!(await isInstalled(id))) {
        app.text("walletMissingName", name);
        app.text("walletMissingLink", `Open the official ${name} website`);
        app.$("walletMissingLink").href = website;
        app.show("walletMissing", true);
        return;
      }
      const address = await wallet.getAddress();
      app.wallet = wallet;
      app.setAddress(address);
      app.say("walletMessage", `Connected with ${name}.`, "good");
    });
  }

  async function showMoreWallets() {
    // A phone cannot install these wallets in its browser. So it shows only the ones it already has.
    const found = onPhone ? await Promise.all(wallets.map(({ id }) => isInstalled(id))) : wallets.map(() => true);
    const usable = wallets.filter((wallet, index) => found[index]);
    if (!usable.length) return;
    usable.forEach(addToList);
    app.show("moreWallets", true);
    const button = app.$("moreWalletsButton");
    button.addEventListener("click", () => {
      const open = app.$("moreWalletsList").hidden;
      app.show("moreWalletsList", open);
      if (!open) app.show("walletMissing", false);
      button.setAttribute("aria-expanded", String(open));
    });
    app.on("wallet", () => app.show("walletMissing", false));
  }

  if (root.freighterApi) root.freighterApi = varialThroughKit(root.freighterApi);
  if (wallets.length) showMoreWallets().catch((error) => console.error(error));
})(window);
