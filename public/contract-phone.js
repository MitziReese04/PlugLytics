// Paying with a wallet app on a phone. Two ways:
// - a SEP-7 link, also as a QR code: it holds the whole payment. The wallet app signs it and
//   sends it to Stellar itself, and our page sees the result in the contract.
//   https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0007.md
// - WalletConnect: it connects this page to the wallet app, which then signs like a wallet
//   in the browser. Only when the server has a WalletConnect project ID.
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const { WalletError, TESTNET } = isNode ? require("./contract-wallet") : root.ContractWallet;
  const CHAIN = "stellar:testnet";
  const SIGN = "stellar_signXDR";
  // Opens the Varial app when the student is already on the phone. The app keeps its old name
  // (Freighter) in this link, see DEVELOPMENT.md and Info.plist in stellar/freighter-mobile.
  const VARIAL_LINK = "freighterwallet://wc";

  const CONNECT_WITHIN_MS = 20000;

  // WalletConnect waits forever when its server refuses us, so we stop waiting ourselves.
  function inTime(promise, limitMs) {
    let timer;
    const limit = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new WalletError("PHONE_ERROR")), limitMs); });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
  }

  const isPublicAddress = (text) => /^G[A-Z2-7]{55}$/.test(text);

  // payment: the answer of /prepare. No signature or secret is inside, only the request to pay.
  function paymentLink({ transaction, contractInvoiceId }) {
    return `web+stellar:tx?${[
      ["xdr", transaction], ["network_passphrase", TESTNET], ["msg", `PlugLytics test invoice ${contractInvoiceId}`],
    ].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&")}`;
  }

  // The short QR code: only the address of our phone page and the ID in the contract. No name, no
  // invoice number and no wallet address, so anyone may see it.
  const phonePageLink = (website, contractInvoiceId) => `${website}/qr?invoice=${encodeURIComponent(contractInvoiceId)}`;

  // Opens a payment link in Albedo, which signs it and sends it. Albedo's own camera scanner adds
  // "wallet_redirect=/" to our link and then refuses it, so we open this address ourselves.
  const albedoLink = (link) => `https://albedo.link/web-stellar-handler?sep0007link=${encodeURIComponent(link)}`;

  function loadScript(src, name) {
    if (root[name]) return Promise.resolve(root[name]);
    return new Promise((resolve, reject) => {
      const script = root.document.createElement("script");
      script.src = src;
      script.onload = () => resolve(root[name]);
      script.onerror = () => {
        script.remove(); // So a second click can try again.
        reject(new WalletError("KIT_MISSING"));
      };
      root.document.head.appendChild(script);
    });
  }
  const loadQr = () => (isNode ? Promise.resolve(require("./vendor/qrcode-generator")) : loadScript("./vendor/qrcode-generator.js?v=1", "qrcode"));
  const loadWalletConnect = () => loadScript("./vendor/walletconnect/walletconnect.js?v=1", "WalletConnectClient");

  // A picture of the text. Always black on white with a white edge, also in dark mode,
  // because many cameras cannot read other colours.
  async function qrSvg(text, label) {
    const qr = (await loadQr())(0, "L"); // 0: as small as possible. L: our link is long.
    qr.addData(text);
    qr.make();
    const size = qr.getModuleCount();
    let path = "";
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) if (qr.isDark(row, column)) path += `M${column + 4} ${row + 4}h1v1h-1z`;
    }
    // Every square is a whole number of pixels. With uneven squares, readers often fail.
    const box = size + 8;
    const width = box * Math.max(4, Math.floor(400 / box));
    return `<svg width="${width}" height="${width}" viewBox="0 0 ${box} ${box}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${box}v${box}H0z"/><path fill="#000" d="${path}"/></svg>`;
  }

  function toPhoneError(error) {
    if (error instanceof WalletError) return error;
    const text = String((error && error.message) || error || "");
    if (error && (error.code === 5000 || error.code === 5001 || error.code === 4001)) return new WalletError("WALLET_REFUSED", error);
    if (/reject|declin|denied|cancel/i.test(text)) return new WalletError("WALLET_REFUSED", error);
    if (/expired|timeout|timed out/i.test(text)) return new WalletError("PHONE_NO_ANSWER", error);
    return new WalletError("PHONE_ERROR", error);
  }

  // The same two actions as the browser wallet: connect and sign.
  // onCode gets the QR code's text, and null when the code is not needed anymore.
  function createPhoneWallet({ projectId, load = loadWalletConnect, limitMs = CONNECT_WITHIN_MS }) {
    let client = null;
    let session = null;

    async function connect({ onCode }) {
      try {
        const SignClient = await load();
        client = client || await SignClient.init({
          projectId, telemetryEnabled: false,
          metadata: { name: "PlugLytics (Testnet)", description: "Pay a test invoice", url: root.location.origin, icons: [`${root.location.origin}/public/pluglytics-logo-mark.png`] },
        });
        await disconnect(); // One phone at a time.
        const { uri, approval } = await inTime(client.connect({ requiredNamespaces: { stellar: { methods: [SIGN], chains: [CHAIN], events: [] } } }), limitMs);
        await onCode({ uri, link: `${VARIAL_LINK}?uri=${encodeURIComponent(uri)}` });
        const approved = await approval();
        const account = approved.namespaces.stellar.accounts.find((item) => item.startsWith(`${CHAIN}:`));
        session = approved;
        if (!account) throw new WalletError("WRONG_NETWORK");
        return account.slice(CHAIN.length + 1);
      } catch (error) {
        throw toPhoneError(error);
      } finally {
        await onCode(null);
      }
    }

    async function sign(transaction, address) {
      try {
        if (!session || !session.namespaces.stellar.accounts.includes(`${CHAIN}:${address}`)) throw new WalletError("WALLET_CHANGED");
        const answer = await client.request({ topic: session.topic, chainId: CHAIN, request: { method: SIGN, params: { xdr: transaction } } });
        if (!answer || !answer.signedXDR) throw new WalletError("PHONE_ERROR");
        return answer.signedXDR;
      } catch (error) {
        throw toPhoneError(error);
      }
    }

    async function disconnect() {
      const old = session;
      session = null;
      if (old) await client.disconnect({ topic: old.topic, reason: { code: 6000, message: "Finished" } }).catch(() => {});
    }

    return { connect, sign, disconnect };
  }

  const api = { isPublicAddress, paymentLink, phonePageLink, albedoLink, qrSvg, createPhoneWallet, toPhoneError };
  if (isNode) module.exports = api;
  else root.ContractPhone = api;
})(typeof window !== "undefined" ? window : globalThis);
