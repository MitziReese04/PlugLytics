// Connects a Stellar wallet through Stellar Wallets Kit, and asks it to sign.
// The wallet never gives us its secret key. We only see the public address.
(function (root) {
  const TESTNET = "Test SDF Network ; September 2015";
  const MESSAGES = {
    NO_WALLET: "We cannot find the Varial wallet in this browser. Install it from varialwallet.com, then reload this page.",
    WALLET_CLOSED: "You closed the wallet window. Click the button again when you are ready.",
    WALLET_REFUSED: "You refused the request in your wallet, so nothing was sent. Click the button again when you are ready.",
    WALLET_ERROR: "Your wallet did not answer correctly. Open it, unlock it with your password, then try again.",
    WRONG_NETWORK: "Your wallet is not on Testnet. Open the wallet, choose Test Net as the network, then click the button again.",
    WALLET_CHANGED: "Your wallet switched to a different account, so nothing was sent. Check the account, then try again.",
    PHONE_NO_ANSWER: "Your phone did not answer in time, so nothing was paid. Please try again.",
    PHONE_ERROR: "The connection to your phone did not work, so nothing was paid. Please try again, or pay with a wallet in your browser.",
    KIT_MISSING: "The wallet window did not load. Check your internet connection, then reload this page.",
  };

  class WalletError extends Error {
    constructor(code, cause) {
      super(MESSAGES[code], { cause });
      this.code = code;
    }
  }

  // Turns every wallet problem into one of the messages above.
  function toWalletError(error) {
    if (error instanceof WalletError) return error;
    const text = String((error && error.message) || error || "");
    if (/closed the modal/i.test(text)) return new WalletError("WALLET_CLOSED", error);
    if ((error && error.code === -4) || /reject|declin|denied|refus/i.test(text)) return new WalletError("WALLET_REFUSED", error);
    if (/is not connected/i.test(text)) return new WalletError("NO_WALLET", error);
    return new WalletError("WALLET_ERROR", error);
  }

  // Loaded only when somebody connects a wallet, because most visitors never need it.
  function loadKitScript() {
    if (root.StellarWallets) return Promise.resolve(root.StellarWallets);
    return new Promise((resolve, reject) => {
      const script = root.document.createElement("script");
      script.src = "./vendor/stellar-wallets-kit.js?v=1";
      script.onload = () => resolve(root.StellarWallets);
      script.onerror = () => {
        script.remove(); // So a second click can try again.
        reject(new WalletError("KIT_MISSING"));
      };
      root.document.head.appendChild(script);
    });
  }

  function createWallet(loadKit = loadKitScript) {
    let kit = null;

    async function getKit() {
      if (kit) return kit;
      const { StellarWalletsKit, VarialModule } = await loadKit();
      const varial = new VarialModule();
      varial.productIcon = "./vendor/varial.png"; // Our own copy, so no other server is asked.
      StellarWalletsKit.init({ modules: [varial], network: TESTNET });
      kit = StellarWalletsKit;
      return kit;
    }

    async function checkNetwork() {
      const { networkPassphrase } = await kit.getNetwork();
      if (networkPassphrase !== TESTNET) throw new WalletError("WRONG_NETWORK");
    }

    // Opens the wallet window. Returns the public address.
    async function connect() {
      try {
        const { address } = await (await getKit()).authModal();
        await checkNetwork();
        return address;
      } catch (error) {
        throw toWalletError(error);
      }
    }

    // The account and network can change at any time, so both are checked again here.
    async function sign(transaction, address) {
      try {
        await checkNetwork();
        const current = await kit.fetchAddress();
        if (current.address !== address) throw new WalletError("WALLET_CHANGED");
        const { signedTxXdr } = await kit.signTransaction(transaction, { address, networkPassphrase: TESTNET });
        if (!signedTxXdr) throw new WalletError("WALLET_REFUSED");
        return signedTxXdr;
      } catch (error) {
        throw toWalletError(error);
      }
    }

    return { connect, sign };
  }

  const api = { MESSAGES, WalletError, toWalletError, createWallet, TESTNET };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractWallet = api;
})(typeof window !== "undefined" ? window : globalThis);
