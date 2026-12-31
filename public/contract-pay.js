// Student: pay an own invoice through the tuition contract, from the student's own wallet.
(function (root) {
  const { createSteps, escape, shortAmount } = typeof module !== "undefined" && module.exports ? require("./contract-panel") : root.ContractPanel;
  const EXPLORER = "https://stellar.expert/explorer/testnet/tx/";
  const USDC_FAUCET = "https://faucet.circle.com";
  const XLM_FAUCET = "https://friendbot.stellar.org/?addr=";
  const LINK_WAIT_MS = 315000; // A payment link works for 5 minutes. Then a little time to arrive.
  const PAGE_WAIT_MS = 1800000; // The short QR code has no end. After 30 minutes this page stops asking.

  // What a student can do with an unpaid invoice. null = the contract has nothing to say, so
  // the memo payment is offered as before.
  // isPhone: a phone cannot scan its own screen, so the QR code is only offered on a laptop.
  function actionHtml(invoice, state, { isPhone = false } = {}) {
    const contract = invoice.contract || {};
    if (contract.status === "registered") {
      return `<button type="button" data-pay-contract="${escape(invoice.id)}" aria-label="Pay invoice ${escape(invoice.id)} with Stellar">Pay with Stellar</button>${isPhone ? "" : `<button type="button" class="qr-link" data-pay-qr="${escape(invoice.id)}" aria-label="Pay invoice ${escape(invoice.id)} with a QR code">Pay with a QR code</button>`}`;
    }
    if (contract.status === "submitting") return `<span class="muted-cell">Opening for payment… Reload in a moment.</span>`;
    // Without an answer from the contract we do not offer a memo payment: it could pay twice.
    if (state && state.enabled && !state.available) return `<span class="muted-cell">Could not check. Reload in a moment.</span>`;
    return null;
  }

  // The step-by-step guide (student-pay.html) and the phone page know XLM and USDC. The panel below
  // shows the QR codes. Its own wallet buttons are only a backup, and WalletConnect has no button now.
  const opensGuide = (invoice) => Boolean(invoice.contract) && ["XLM", "USDC"].includes(invoice.contract.asset);

  // Shown above the list when the contract could not be checked. "" = no message.
  function noticeText(state) {
    return state && state.enabled && !state.available
      ? "Stellar payments cannot be checked right now. A recent payment may not show yet, and new payments are paused. Please try again in a few minutes." : "";
  }

  // For a paid invoice: a link to the payment, when the watcher found it.
  function paidHtml(invoice) {
    const hash = invoice.contract && invoice.contract.payment && invoice.contract.payment.transactionHash;
    return hash ? `<a href="${EXPLORER}${escape(hash)}" target="_blank" rel="noopener noreferrer" aria-label="View the payment of invoice ${escape(invoice.id)} (opens a new tab)">View payment</a>` : null;
  }

  function remaining(contract) {
    const units = (amount) => BigInt(amount.replace(".", ""));
    const left = String(units(contract.amount) - units(contract.amountPaid)).padStart(8, "0");
    return shortAmount(`${left.slice(0, -7)}.${left.slice(-7)}`);
  }

  // wallet: Varial in the browser. albedo: a website that is a wallet. phone: SEP-7 and WalletConnect.
  // isPhone: this page is open on a phone, so Albedo comes first. website: our address, for the short QR code.
  // copy: copies a text, and says so on the button.
  function createPanel({ api, wallet, albedo, getFreeXlm, phone, isPhone = false, website = "", element, reload, pause, copy }) {
    let invoice = null;
    let projectId = null; // WalletConnect. null = off.
    let signer = wallet; // The wallet in the browser, Albedo, or the connected phone.
    let phoneWallet = null;
    let address = null;
    let linkFor = null; // The phone wallet that a payment link is made for.
    let qrOnly = false; // Opened with "Pay with a QR code": only a QR code, and no wallet in this browser.
    let shortCode = false; // The QR code that opens our phone page. Otherwise the payment link (SEP-7).
    let next = null; // What the main button does now.
    let paidWallet = null; // For the feedback form.
    const { say, show, restart, step, waitFor } = createSteps({
      element, pause, onError: explain,
      ids: { message: "contractPayMessage", details: "contractPayDetails", buttons: ["contractPayConnect", "contractPayAlbedo", "contractPaySubmit", "contractPayPhone", "contractPayPhoneConnect", "contractPayPhoneShow", "contractPayQrOther"] },
    });

    const path = (action = "") => `/contract-payments/${invoice.id}${action}`;
    const post = (action, body) => api(path(action), { method: "POST", body: JSON.stringify(body) });

    function mainButton(label, run) {
      next = run || null;
      element("contractPaySubmit").hidden = !run;
      if (run) element("contractPaySubmit").textContent = label;
    }

    const price = () => ["You pay", `${remaining(invoice.contract)} ${invoice.contract.asset}`];
    const payerNow = () => linkFor || (qrOnly ? null : address);
    const walletRow = () => (payerNow() ? [["Your wallet", payerNow()]] : []);
    // The QR view never writes the ID in the contract next to our invoice number.
    const idRow = (id) => (qrOnly ? [] : [["Invoice ID in the contract", id]]);

    // code: { text, link, linkText, label }, or null to hide it.
    async function showCode(code) {
      element("contractPayCode").hidden = !code;
      element("contractPayQr").innerHTML = code ? await phone.qrSvg(code.text, code.label) : "";
      if (!code) return;
      element("contractPayCodeLink").hidden = !code.link;
      if (!code.link) return;
      element("contractPayCodeLink").setAttribute("href", code.link);
      element("contractPayCodeLink").textContent = code.linkText;
    }

    // After a payment: the feedback form, and the wallet address that it asks for.
    function askFeedback(paidWith) {
      element("contractPayFeedback").hidden = false;
      element("contractPayCopyWallet").hidden = !paidWith;
      element("contractPayFeedbackHelp").textContent = paidWith ? "The form asks for your public wallet address, so copy it first."
        : "The form asks for your public wallet address. You can copy it on the phone or in the wallet that paid.";
      paidWallet = paidWith || null;
    }

    // Which window the student must look at now.
    const lookAt = (request) => (signer === wallet ? `Look at your wallet, and approve the ${request}.`
      : signer === albedo ? `Look at the Albedo window, and approve the ${request}.`
        : `Look at your phone, and approve the ${request} in your wallet app.`);

    function hideChoices() {
      for (const id of ["contractPayConnect", "contractPayAlbedo", "contractPayPhone"]) element(id).hidden = true;
    }

    // One button stands out: Albedo on a phone, the wallet in this browser on a laptop. They step
    // back when there is another choice.
    function labelConnect() {
      const usesPhone = !element("contractPayPhoneArea").hidden;
      element("contractPayConnect").textContent = usesPhone ? "Use a wallet in this browser" : address ? "Use another wallet" : "Connect wallet";
      element("contractPayConnect").classList.toggle("outline-button", isPhone || usesPhone || Boolean(address));
      element("contractPayAlbedo").textContent = address && signer === albedo ? "Use another Albedo account" : "Pay with Albedo";
      element("contractPayAlbedo").classList.toggle("outline-button", !isPhone || usesPhone || Boolean(address));
    }

    function showPhoneArea(visible) {
      element("contractPayPhoneArea").hidden = !visible;
      labelConnect();
      element("contractPayPhone").hidden = visible;
      element("contractPayPhoneConnectArea").hidden = !projectId || qrOnly;
      element("contractPayQrNote").hidden = !visible || !qrOnly;
    }

    function clear() {
      mainButton();
      element("contractPayFeedback").hidden = true;
      showCode(null);
      show([price(), ...idRow(invoice.contract.contractInvoiceId), ...walletRow()]);
      if (qrOnly) {
        hideChoices();
        return;
      }
      element("contractPayConnect").hidden = false;
      element("contractPayAlbedo").hidden = false;
      if (element("contractPayPhoneArea").hidden) element("contractPayPhone").hidden = false;
      labelConnect();
    }

    function open(chosen, options = {}) {
      restart();
      invoice = chosen;
      qrOnly = Boolean(options.qrOnly);
      projectId = options.walletConnectProjectId || null;
      linkFor = null;
      shortCode = false;
      showPhoneArea(qrOnly);
      element("contractPayQrSteps").hidden = true;
      element("contractPayQrOther").hidden = !qrOnly || !opensGuide(invoice);
      element("contractPayHeading").textContent = qrOnly && opensGuide(invoice) ? "Pay with a QR code" : `Pay invoice #${invoice.id}`;
      element("contractPayPanel").hidden = false;
      clear();
      if (qrOnly) {
        const shown = opensGuide(invoice) ? showShortCode() : askForAddress();
        element("contractPayPanel").scrollIntoView({ block: "start" });
        return shown;
      }
      albedo.preload().catch(() => {}); // Without it, a tap on the button tries again.
      say(address ? "" : isPhone ? "Tap Pay with Albedo. It opens in a new window, and you do not need an app. Nothing is paid until you approve it there."
        : "Choose how you want to pay. Connect your wallet to see the network fee. Nothing is paid until you approve it in your wallet.");
      element("contractPayPanel").scrollIntoView({ block: "start" });
      return address ? prepare() : undefined;
    }

    // The QR code for a normal phone camera. It opens our phone page, where the student pays with Albedo.
    function showShortCode() {
      restart();
      shortCode = true;
      linkFor = null;
      showPhoneArea(false);
      element("contractPayQrSteps").hidden = false;
      element("contractPayQrOther").textContent = "Use another wallet app";
      return step("Making the QR code…", async (current) => {
        clear();
        await showCode({ text: phone.phonePageLink(website, invoice.contract.contractInvoiceId), label: "QR code that opens the payment page on your phone" });
        if (!current()) return;
        say("Waiting for your payment. This page shows the result by itself.");
        waitForPhone(current).catch(() => {});
      });
    }

    // The payment link (SEP-7) in a QR code. It holds a whole payment, so it needs the wallet's address.
    function askForAddress() {
      restart();
      shortCode = false;
      element("contractPayQrSteps").hidden = true;
      element("contractPayQrOther").textContent = "Back to the QR code for your phone's camera";
      showPhoneArea(true);
      clear();
      say("Paste the public address of your phone wallet, then click Show QR code. Nothing is paid until you approve it in your wallet app.");
    }

    // The payment is done, or not possible: no QR code, no choices.
    function hideQrView() {
      hideChoices();
      for (const id of ["contractPayPhoneArea", "contractPayQrSteps", "contractPayQrOther"]) element(id).hidden = true;
    }

    function close() {
      restart();
      showCode(null);
      if (phoneWallet && signer === phoneWallet) {
        phoneWallet.disconnect();
        signer = wallet;
        address = null;
      }
      element("contractPayPanel").hidden = true;
    }

    // Every problem says what happened, and leaves one clear thing to do next.
    async function explain(error) {
      clear();
      say(error.message, true);
      if (error.code === "ALREADY_PAID") {
        hideQrView();
        await reload();
        return;
      }
      if (shortCode) mainButton("Try again", showShortCode);
      const payer = payerNow();
      if (!payer) return;
      if (error.code === "USDC_NOT_ALLOWED" && linkFor) {
        say(`This wallet does not accept USDC yet. Add test USDC in your wallet app first, or ${qrOnly ? "use Pay with Stellar instead" : "connect the wallet here so we can ask it for you"}.`, true);
        return;
      }
      if (error.code === "USDC_NOT_ALLOWED") {
        say("Your wallet does not accept USDC yet. Click Allow USDC and approve it once. Stellar locks 0.5 test XLM in your wallet for this.", true);
        mainButton("Allow USDC", allowUsdc);
        return;
      }
      if (error.code === "NOT_ENOUGH_USDC") show([price(), ...walletRow(), ["Free test USDC", "faucet.circle.com (choose Stellar Testnet)", USDC_FAUCET]]);
      if (error.code === "WALLET_EMPTY") show([price(), ...walletRow(), ["Free test XLM", "Get test XLM for this wallet", XLM_FAUCET + encodeURIComponent(payer)]]);
      if (linkFor) return;
      if (error.code === "WALLET_EMPTY") mainButton("Get free test XLM", fund);
      else mainButton("Check again", prepare);
    }

    const fund = () => step("Getting free test XLM. This takes a few seconds…", async (current) => {
      await getFreeXlm(address);
      // Our server can see the new money a few seconds later.
      await waitFor(() => post("/prepare", { walletAddress: address }), () => true, current, 15000);
      if (current()) await prepare();
    });

    const prepare = () => step("Checking the invoice, your balance and the fee…", async (current) => {
      clear();
      const { data } = await post("/prepare", { walletAddress: address });
      if (!current()) return;
      const amount = `${shortAmount(data.amount)} ${data.asset}`;
      show([
        ["You pay", amount],
        ["Estimated network fee", `${shortAmount(data.maximumFee)} XLM or less`],
        ["Invoice ID in the contract", data.contractInvoiceId],
        ["Your wallet", address],
      ]);
      mainButton(`Pay ${amount}`, () => pay(data));
      say("Check the amount and the fee. Then approve the payment in your wallet within 5 minutes.");
    });

    // chosen: the browser wallet, Albedo or the phone. It counts only after it is connected.
    async function connectTo(chosen, current, options) {
      const connected = await chosen.connect(options);
      if (!current()) return;
      if (signer === phoneWallet && chosen !== phoneWallet && phoneWallet) phoneWallet.disconnect();
      signer = chosen;
      address = connected;
      linkFor = null;
      showPhoneArea(false);
      await prepare();
    }

    function connect(chosen, text) {
      restart(); // Stops waiting for a payment link.
      linkFor = null;
      showCode(null);
      return step(text, (current) => connectTo(chosen, current));
    }

    function connectPhone() {
      restart();
      linkFor = null;
      return step("Making the QR code…", async (current) => {
        phoneWallet = phoneWallet || phone.createPhoneWallet({ projectId });
        await connectTo(phoneWallet, current, {
          onCode: async (code) => {
            if (!current()) return;
            await showCode(code && { text: code.uri, link: code.link, linkText: "On this phone? Open the Varial app", label: "QR code to connect your phone wallet" });
            if (code) say("On your phone, open your wallet app, choose Test Net, and scan this code. Then approve the connection. Nothing is paid yet.");
          },
        });
      });
    }

    // A payment link for one phone wallet. The wallet app sends the payment itself.
    function makeLink() {
      restart();
      showCode(null);
      return step("Checking the invoice, the wallet's balance and the fee…", async (current) => {
        const typed = element("contractPayPhoneAddress").value.trim();
        linkFor = null;
        mainButton();
        if (!phone.isPublicAddress(typed)) {
          say("Paste the public address of your phone wallet. It starts with G and has 56 characters. Never paste a secret key (it starts with S).", true);
          return;
        }
        linkFor = typed;
        const { data } = await post("/prepare", { walletAddress: typed });
        if (!current()) return;
        const amount = `${shortAmount(data.amount)} ${data.asset}`;
        show([["You pay", amount], ["Estimated network fee", `${shortAmount(data.maximumFee)} XLM or less`], ...idRow(data.contractInvoiceId), ["Your wallet", typed]]);
        await showCode({ text: phone.paymentLink(data), link: phone.paymentLink(data), linkText: qrOnly ? "Or open the payment link in a wallet app" : "On this phone? Open the payment in your wallet app", label: "QR code with the payment" });
        say("Scan this code with your wallet app within 5 minutes, and approve the payment there. This page then shows the result by itself.");
        waitForPhone(current).catch(() => {});
      });
    }

    async function waitForPhone(current) {
      const isPaid = ({ data }) => data.status === "paid";
      const answer = await waitFor(() => api(path()), isPaid, current, shortCode ? PAGE_WAIT_MS : LINK_WAIT_MS);
      if (!current()) return;
      await showCode(null);
      if (!answer && shortCode) {
        say("We stopped waiting, and we did not see a payment. Click Show the QR code again.");
        mainButton("Show the QR code again", showShortCode);
        return;
      }
      if (!answer) {
        say("The code has expired and we did not see a payment. Click Show QR code to make a new one.", true);
        return;
      }
      hideQrView();
      const { transactionHash: hash, payer } = answer.data.payment || {};
      show([["Paid", price()[1]], ...(payer ? [["Wallet that paid", payer]] : []), ...(hash ? [["Transaction", hash, EXPLORER + hash]] : [])]);
      element("contractPayHeading").textContent = "Payment successful!";
      say("Thank you. The contract confirmed your payment.");
      askFeedback(payer);
      await reload();
    }

    // Signs and sends one prepared transaction. Returns what is needed to follow it.
    async function signAndSend(ready, action, current) {
      const signedTransaction = await signer.sign(ready.transaction, ready.walletAddress);
      if (!current()) return null;
      say("Sending to Stellar Testnet…");
      const { data } = await post(action, { signedTransaction, preparedProof: ready.preparedProof });
      if (!current()) return null;
      mainButton();
      hideChoices();
      say("Sent. Waiting for Stellar Testnet, usually about 5 seconds. Please do not close this page.");
      return data;
    }

    // "success", "failed", "expired", or null when the network did not tell us.
    async function follow(sent, current) {
      const outcome = ({ data }) => {
        if (data.transactionStatus === "success" || data.transactionStatus === "failed") return data.transactionStatus;
        return Date.parse(data.networkTime) > Date.parse(sent.expiresAt) ? "expired" : null;
      };
      const answer = await waitFor(() => api(path(`?transaction=${sent.transactionHash}`)), outcome, current);
      return { outcome: answer && outcome(answer), contract: answer && answer.data };
    }

    const pay = (ready) => step(lookAt("payment"), async (current) => {
      const sent = await signAndSend(ready, "/submit", current);
      if (sent) await showResult(sent, current);
    });

    async function showResult(sent, current) {
      const { outcome, contract } = await follow(sent, current);
      if (!current()) return;
      const link = ["Transaction", sent.transactionHash, EXPLORER + sent.transactionHash];
      if (!outcome) {
        show([price(), link]);
        say("We sent your payment, but we do not know the result yet. Do not pay again. Click Check again.", true);
        mainButton("Check again", () => step("Asking Stellar Testnet again…", (stillCurrent) => showResult(sent, stillCurrent)));
        return;
      }
      if (outcome === "success") {
        show([["You paid", price()[1]], ["Your wallet", address], link]);
        say(`Thank you. Invoice #${invoice.id}: your payment is confirmed by the contract.`);
        askFeedback(address);
        await reload();
        return;
      }
      if (contract.status === "paid") {
        show([link]);
        say("Someone else paid this invoice first. Your payment was refused, so only the small network fee was used.", true);
        await reload();
        return;
      }
      clear();
      say(outcome === "expired"
        ? "The payment did not reach Stellar Testnet in time, so nothing was paid. Please try again."
        : "Stellar Testnet refused the payment. The invoice was not paid, but the small network fee was used. Please try again.", true);
      mainButton("Check again", prepare);
    }

    const allowUsdc = () => step(lookAt("request"), async (current) => {
      const { data } = await post("/allow-usdc/prepare", { walletAddress: address });
      if (!current()) return;
      if (signer !== albedo) {
        await sendPermission(data, current);
        return;
      }
      // A phone opens Albedo's window only directly after a tap, so this needs one more tap.
      say("Ready. Tap Approve in Albedo to allow USDC.");
      mainButton("Approve in Albedo", () => step(lookAt("request"), (stillCurrent) => sendPermission(data, stillCurrent)));
    });

    async function sendPermission(data, current) {
      const sent = await signAndSend(data, "/allow-usdc/submit", current);
      if (!sent) return;
      const { outcome } = await follow(sent, current);
      if (!current()) return;
      if (outcome === "success") {
        await prepare();
        return;
      }
      clear();
      say(outcome ? "Your wallet could not allow USDC. Please try again." : "We do not know yet if this worked. Click Check again.", true);
      mainButton("Check again", prepare);
    }

    if (isPhone) element("contractPayConnect").before(element("contractPaySubmit"), element("contractPayAlbedo"));
    // Albedo's file catches clicks on every payment link in the page, opens Albedo for it, and does
    // not say "Testnet". This link is for other wallet apps, so the click stops here.
    element("contractPayCodeLink").addEventListener("click", (event) => event.stopPropagation());
    element("contractPayClose").addEventListener("click", close);
    element("contractPayCopyWallet").addEventListener("click", () => paidWallet && copy(paidWallet, element("contractPayCopyWallet")));
    element("contractPayConnect").addEventListener("click", () => connect(wallet, "Look at your wallet…"));
    element("contractPayAlbedo").addEventListener("click", () => connect(albedo, "Look at the Albedo window…"));
    element("contractPayPhone").addEventListener("click", () => {
      restart();
      showPhoneArea(true);
      say("Use the wallet app on your phone. Nothing is paid until you approve it there.");
    });
    element("contractPayPhoneConnect").addEventListener("click", connectPhone);
    element("contractPayPhoneShow").addEventListener("click", makeLink);
    element("contractPayQrOther").addEventListener("click", () => (shortCode ? askForAddress() : showShortCode()));
    element("contractPaySubmit").addEventListener("click", () => next && next());
    return { open, close };
  }

  const api = { actionHtml, opensGuide, noticeText, paidHtml, remaining, createPanel };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractPay = api;
})(typeof window !== "undefined" ? window : globalThis);
