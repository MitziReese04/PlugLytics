// Pays with Albedo (albedo.link), a wallet that is a website. It opens in its own window, so a
// phone needs no app. It uses AlbedoModule from Stellar Wallets Kit.
//
// Albedo cannot tell us its network, so there is no check here like the one for Varial.
// Instead we ask it to sign for Testnet, and our server accepts only the payment that it
// prepared itself, signed for Testnet by the wallet that pays (src/contract/client.js).
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const { WalletError, toWalletError, loadKitScript, TESTNET } = isNode ? require("./contract-wallet") : root.ContractWallet;
  const LOOK_EVERY_MS = 500;
  const ANSWER_MAY_TAKE_MS = 1000; // Albedo's answer can arrive just after its window closes.

  // Albedo waits forever when its window is blocked or closed. So while it opens the window we
  // look at the result, and afterwards we notice when the student closes it.
  function askInWindow(ask) {
    const realOpen = root.open;
    let opened = null;
    let answer;
    root.open = (...options) => {
      opened = realOpen.apply(root, options);
      if (!opened) throw new WalletError("POPUP_BLOCKED");
      return opened;
    };
    try {
      answer = ask(); // Opens the window right away, before this line is finished.
    } finally {
      root.open = realOpen;
    }
    if (!opened) return answer;
    let timer;
    const closed = new Promise((resolve, reject) => {
      timer = setInterval(() => {
        if (!opened.closed) return;
        clearInterval(timer);
        timer = setTimeout(() => reject(new WalletError("WALLET_CLOSED")), ANSWER_MAY_TAKE_MS);
      }, LOOK_EVERY_MS);
    });
    return Promise.race([answer, closed]).finally(() => { clearInterval(timer); clearTimeout(timer); });
  }

  // The kit passes on only the text of an error, so a blocked window is recognised by its text.
  function toAlbedoError(error) {
    const blocked = new WalletError("POPUP_BLOCKED");
    return error && error.message === blocked.message ? blocked : toWalletError(error);
  }

  function createAlbedoWallet(loadKit = loadKitScript) {
    let albedo = null;

    // Call this before the student taps. A phone opens a window only directly after a tap, so
    // there is no time to load a file then.
    async function preload() {
      const { AlbedoModule } = await loadKit();
      albedo = albedo || new AlbedoModule();
    }

    // Nothing may wait before askInWindow, or the phone blocks the window.
    async function ask(question) {
      try {
        if (!albedo) await preload();
        return await askInWindow(question);
      } catch (error) {
        throw toAlbedoError(error);
      }
    }

    const connect = async () => (await ask(() => albedo.getAddress())).address;

    // Asking for the address again would open a second window. Albedo is told which address must
    // sign, and our server checks the signature.
    async function sign(transaction, address) {
      const { signedTxXdr } = await ask(() => albedo.signTransaction(transaction, { address, networkPassphrase: TESTNET }));
      if (!signedTxXdr) throw new WalletError("WALLET_REFUSED");
      return signedTxXdr;
    }

    return { preload, connect, sign };
  }

  const api = { createAlbedoWallet };
  if (isNode) module.exports = api;
  else root.ContractAlbedo = api;
})(typeof window !== "undefined" ? window : globalThis);
