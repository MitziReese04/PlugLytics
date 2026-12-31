// Every problem a tester can meet, in simple English: what happened, and what to do next.
(function (root) {
  const SAFE = "No money was taken.";
  const MESSAGES = {
    NO_WALLET: "We cannot find the Varial (Freighter) wallet in this browser. Do step 1 first, then reload this page.",
    WALLET_REFUSED: "You closed or refused the request in your wallet. That is okay. Click the button again when you are ready.",
    WALLET_ERROR: "Your wallet did not answer correctly. Open Varial (Freighter), unlock it with your password, then try again.",
    WRONG_NETWORK: "Your wallet is not on Testnet. Open the wallet from the puzzle icon in your browser's toolbar, click the globe icon at the top left, and choose Test Net. Then click the button again.",
    WALLET_CHANGED: `Your wallet switched to a different account. ${SAFE} Check the account in step 2, then try again.`,
    NO_TEST_XLM: "This wallet has no test XLM yet. Click \"Get free test XLM\" in step 3.",
    LOW_BALANCE: `This wallet does not have enough test XLM for the invoice and the network fee. ${SAFE} Click "Get free test XLM" in step 3, then try again.`,
    FAUCET_USED: "This wallet already got its free test XLM. If it is not enough, create a new account in Varial (Freighter) and connect that one.",
    FAUCET_BUSY: "The free test XLM service is busy. Wait one minute, then click the button again.",
    INVALID_ID: "That invoice ID does not look right. It should look like PL-7K3M9QXA. Check your link or message from us.",
    INVOICE_NOT_FOUND: "We cannot find this invoice. Check the ID, or ask the PlugLytics team for a new link.",
    ALREADY_PAID: "This invoice is already paid. Please ask the PlugLytics team for a new link.",
    INVOICE_CHANGED: `Someone else just paid part of this invoice. ${SAFE} We updated the amount. Please check it and try again.`,
    TOO_MANY_PAYERS: `Too many wallets already paid parts of this invoice. ${SAFE} Please ask the PlugLytics team for a new link.`,
    NEEDS_RENEWAL: `Our contract needs maintenance before it can take payments. ${SAFE} Please tell the PlugLytics team.`,
    FEE_TOO_HIGH: `The Testnet network fee is unusually high right now. ${SAFE} Please try again later, or tell the PlugLytics team.`,
    FEE_CHANGED: `The network fee just went up. ${SAFE} We updated the estimate. Please check it, then click the pay button again.`,
    OFFLINE: "We cannot reach Stellar Testnet. Check your internet connection, wait a moment, then try again.",
    BUSY: `Stellar Testnet is busy. ${SAFE} Wait one minute, then try again.`,
    EXPIRED: `The payment was not approved in time. ${SAFE} Click the pay button again, and approve it within 5 minutes.`,
    NOT_SENT: `Stellar Testnet did not accept the payment. ${SAFE} Please try again.`,
    PAYMENT_FAILED: "The payment failed on Stellar Testnet. The invoice was not paid, but a small network fee in test XLM may have been used. Please try again.",
    RESULT_UNKNOWN: "We sent your payment, but we do not know the result yet. Do not pay again. Click \"Check again\" in a moment.",
    LIBRARY_MISSING: "A part of this page did not load. Turn off your ad blocker for this page, then reload it.",
    // Only in the student guide.
    SIGN_IN_FIRST: "Please sign in first. Open the dashboard, click Student, then click \"Pay with Stellar\" in Payments.",
    START_AGAIN: "Your sign-in has ended. No money was taken. Tap the \"Go to the start page\" button to open it, and start again.",
    NO_STUDENT_INVOICE: "This student has no invoice to pay here. Open the dashboard, and look in Payments.",
    SERVER_BUSY: `We could not check your invoice right now. ${SAFE} Wait a moment, then try again.`,
    ALBEDO_BLOCKED: "Your browser blocked the Albedo window. Allow pop-ups for this website, then try again. If you opened this page inside another app, open it in Chrome or Safari.",
    ALBEDO_CLOSED: "You closed the Albedo window. That is okay. Click the button again when you are ready.",
    ALBEDO_REFUSED: "You refused the request in Albedo. That is okay. Click the button again when you are ready.",
    ALBEDO_ERROR: "Albedo did not answer correctly. Click the button again.",
    ALBEDO_FAUCET_USED: "This wallet already got its free test XLM. If it is not enough, create a new account in Albedo and connect that one.",
    OTHER_WALLET_ERROR: "Your wallet did not answer correctly. Open it, unlock it with your password, then try again.",
    OTHER_FAUCET_USED: "This wallet already got its free test XLM. If it is not enough, create a new account in your wallet and connect that one.",
    NOT_FOR_TESTNET: `Your wallet did not sign this payment for Testnet, so we did not send it. ${SAFE} Open your wallet, choose Testnet, then try again.`,
    // Only for invoices in USDC.
    USDC_NOT_ALLOWED: `This wallet does not accept USDC yet. ${SAFE} Click "Allow USDC" first, then try again.`,
    USDC_LOW: `This wallet does not have enough test USDC for this invoice. ${SAFE} Get free test USDC first, then try again.`,
    USDC_LOW_XLM: `This wallet does not have enough test XLM for the network fee. ${SAFE} Click "Get free test XLM", then try again.`,
    USDC_TAKEN: `Someone else already paid this invoice. ${SAFE} Open your payments in the dashboard to see your other invoices.`,
    USDC_LOST: "Someone else paid this invoice first. You did not pay for it, but a small network fee in test XLM may have been used. Open your payments in the dashboard to see your other invoices.",
    ALLOW_EXPIRED: "USDC was not allowed in time. That is okay. We made a new request. Click \"Allow USDC\", and approve it within 5 minutes.",
    ALLOW_FAILED: "Stellar Testnet did not accept the request to allow USDC. A small network fee in test XLM may have been used. We made a new request. Please try again.",
    ALLOW_UNKNOWN: "We sent your request to allow USDC, but we do not know the result yet. Wait a moment, then click \"Check again\".",
    OTHER_CURRENCY: "This invoice is in a currency that this page does not know. Please tell the PlugLytics team.",
    // Only on the phone page (phone-pay.html), after scanning a QR code.
    QR_INVALID: "This link is not complete. Go back to your laptop, click \"Pay with a QR code\", and scan the code again.",
    QR_NOT_FOUND: "We cannot find this invoice. Go back to your laptop, click \"Pay with a QR code\", and scan the code again.",
    QR_LOW_BALANCE: `This wallet does not have enough test XLM for the invoice and the network fee. ${SAFE} Tap "Get free test XLM" in step 2, then try again.`,
    QR_EXPIRED: "The time is over, and we did not see a payment. A payment works for 5 minutes. We made a new one. Please check it, then tap the pay button.",
    UNEXPECTED: "Something went wrong. Reload the page and try again. If it happens again, tell the PlugLytics team.",
  };

  class TesterError extends Error {
    constructor(code, detail) {
      super(MESSAGES[code] || MESSAGES.UNEXPECTED);
      this.code = MESSAGES[code] ? code : "UNEXPECTED";
      this.detail = detail;
    }
  }

  // Always gives a clear sentence, even for an error nobody planned for.
  function explain(error) {
    if (error instanceof TesterError) return error.message;
    const text = String((error && error.message) || error || "");
    if (/failed to fetch|networkerror|network error|load failed|timed? ?out/i.test(text)) return MESSAGES.OFFLINE;
    return MESSAGES.UNEXPECTED;
  }

  // The wallet uses code -4 when the person refuses a request.
  function walletError(error) {
    const refused = error && (error.code === -4 || /reject|declin|denied|refus/i.test(String(error.message || error)));
    return new TesterError(refused ? "WALLET_REFUSED" : "WALLET_ERROR", error);
  }

  // Albedo's problems (contract-albedo.js) have their own messages, because the others explain Varial.
  function albedoError(error) {
    const codes = { POPUP_BLOCKED: "ALBEDO_BLOCKED", WALLET_CLOSED: "ALBEDO_CLOSED", WALLET_REFUSED: "ALBEDO_REFUSED", KIT_MISSING: "LIBRARY_MISSING" };
    return new TesterError(codes[error.code] || "ALBEDO_ERROR", error);
  }

  // Turns our contract's error numbers (contracts/tuition/src/types.rs) into messages.
  // Number 10 is also the XLM token's own "not enough money" error. The page checks for
  // too many payers before this, so 10 means not enough money here.
  // currency: number 10 can also be about USDC, and 13 = the wallet does not accept USDC.
  function contractError(text, currency = "XLM") {
    const match = /Error\(Contract, #(\d+)\)/.exec(String(text || ""));
    const codes = { 6: "INVOICE_NOT_FOUND", 8: "ALREADY_PAID", 9: "INVOICE_CHANGED", 10: "LOW_BALANCE", ...(currency === "USDC" ? { 10: "USDC_LOW", 13: "USDC_NOT_ALLOWED" } : {}) };
    return new TesterError((match && codes[match[1]]) || "NOT_SENT", text);
  }

  const api = { MESSAGES, TesterError, explain, walletError, albedoError, contractError };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TesterMessages = api;
})(typeof window !== "undefined" ? window : globalThis);
