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
    POPUP_BLOCKED: "Your browser blocked the Albedo window, so nothing was sent. Allow pop-ups for this website, then tap the button again. If you opened this page inside another app, open it in Chrome or Safari.",
    FAUCET_BUSY: "The free test XLM service did not answer. Wait a minute, then try again.",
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
  let loading = null;
  function loadKitScript() {
    if (root.StellarWallets) return Promise.resolve(root.StellarWallets);
    loading = loading || new Promise((resolve, reject) => {
      const script = root.document.createElement("script");
      script.src = "./vendor/stellar-wallets-kit.js?v=3";
      script.onload = () => resolve(root.StellarWallets);
      script.onerror = () => {
        script.remove(); // So a second click can try again.
        loading = null;
        reject(new WalletError("KIT_MISSING"));
      };
      root.document.head.appendChild(script);
    });
    return loading;
  }

  // Stellar's own service gives every new Testnet wallet free test money, once.
  async function getFreeXlm(address, ask = root.fetch.bind(root)) {
    let answer;
    try {
      answer = await ask(`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`);
    } catch (error) {
      throw new WalletError("FAUCET_BUSY", error);
    }
    if (answer.ok) return;
    // The wallet already has money: nothing is wrong, and the payment can continue.
    if (answer.status === 400 && /already|exist/i.test(await answer.text().catch(() => ""))) return;
    throw new WalletError("FAUCET_BUSY");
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

  const api = { MESSAGES, WalletError, toWalletError, loadKitScript, getFreeXlm, createWallet, TESTNET };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractWallet = api;
})(typeof window !== "undefined" ? window : globalThis);
