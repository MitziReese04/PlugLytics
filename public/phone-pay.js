// The page behind the short QR code: /qr?invoice=PL-7K3M9QXA. No login. It only knows the ID in the
// contract, and it reads everything else from Stellar Testnet.
//
// We prepare a payment for the connected wallet, and open it in Albedo as a SEP-7 link in a new tab.
// Albedo signs it and sends it, and tells us nothing. So we ask the contract if the invoice is paid.
(function (root) {
  const app = root.TesterApp;
  const { TesterError, albedoError } = root.TesterMessages;
  const { XLM, formatXlm, shortXlm, createStellar } = root.TesterStellar;
  const { createUsdc, createUsdcSteps } = root.TesterUsdc;
  const { cleanInvoiceId, currencyOf, paymentProblem, whoPaid, createContract } = root.TesterContract;
  const { paymentLink, albedoLink } = root.ContractPhone;
  const config = root.TesterConfig;

  const MEMORY = "pluglytics_qr_payment"; // Only in this tab. A phone may reload the page while Albedo is open.
  const LOOK_EVERY_MS = 3000;
  const MUST_BE_LEFT_MS = 180000; // Somebody who taps Pay has at least 3 of the 5 minutes.
  const RENEW_BELOW_MS = 210000; // So we make a new payment a little earlier, while nobody taps.
  const MAY_ARRIVE_LATE_MS = 10000;
  const APPROVE = "Approve the payment in the Albedo tab, then come back here. We check it by ourselves.";
  const ANSWER_LIMIT_MS = 12000; // A phone that slept may never get an answer. Then we ask again.
  const FOR_THE_FEE = XLM; // Far more than the fee, which is about 0.01 XLM.
  const TO_ALLOW_USDC = 5n * XLM; // For an invoice in USDC, before USDC is allowed.

  const id = cleanInvoiceId(new URLSearchParams(root.location.search).get("invoice"));
  const stellar = root.StellarSdk ? createStellar(root.StellarSdk, config, root.TesterMessages) : null;
  const contract = stellar && createContract(root.StellarSdk, config, root.TesterMessages, stellar.server);
  const usdc = stellar && createUsdc(root.StellarSdk, config, stellar.server);
  const albedo = root.ContractAlbedo.createAlbedoWallet();
  const wait = (ms) => new Promise((resolve) => root.setTimeout(resolve, ms));

  // Stops waiting after a while. The message then says that we cannot reach Testnet.
  function inTime(work) {
    let timer;
    const limit = new Promise((resolve, reject) => { timer = root.setTimeout(() => reject(new Error("timed out")), ANSWER_LIMIT_MS); });
    return Promise.race([work, limit]).finally(() => root.clearTimeout(timer));
  }

  let invoice = null;
  let currency = null; // "XLM" or "USDC", as the contract says.
  let address = null;
  let sent = []; // The payments that were opened in Albedo: { hash, address }.
  let ready = null; // The payment behind the Pay button: { href, hash, expiresAt }.
  let opened = null; // The payment that was opened in Albedo last.
  let finished = false;
  let turn = 0; // Goes up with every new payment that we prepare, so a late answer is ignored.
  let looking = null;
  let balanceRequest = 0;
  let checkedAddress = null;

  // An invoice in USDC has two more steps. Allowing USDC uses Albedo's small window, so the student
  // comes back by themselves, and our page sends it.
  const usdcSteps = contract && createUsdcSteps({
    app, usdc, contract, messages: root.TesterMessages, inTime,
    getAddress: () => address,
    refresh: () => checkBalance(),
    sign: (transactionXdr) => albedo.sign(transactionXdr, address).catch((error) => { throw albedoError(error); }),
  });

  function remember() {
    try {
      root.sessionStorage.setItem(MEMORY, JSON.stringify({ id, address, sent, opened }));
    } catch { /* Private mode without storage: the page still works. */ }
  }

  function recall() {
    try {
      const saved = JSON.parse(root.sessionStorage.getItem(MEMORY));
      if (saved && saved.id === id) ({ address, sent, opened } = saved);
    } catch { /* Nothing saved. */ }
  }

  function showAddress() {
    app.show("walletInfo", Boolean(address));
    app.text("walletAddress", address || "");
    app.done("stepConnect", Boolean(address));
    app.text("albedoButton", address ? "Use another Albedo account" : "Connect with Albedo");
    app.$("albedoButton").classList.toggle("light", Boolean(address));
  }

  // Nothing can be paid here. Says why.
  function stop(text, type) {
    finished = true;
    app.show("payFlow", false);
    app.show("invoiceInfo", false);
    app.say("pageMessage", text, type);
  }

  // The contract says that the invoice is paid. By this wallet, or by somebody else?
  async function showPaid() {
    // Also a wallet that was used here before, when the student changed the wallet after paying.
    const mine = [address, ...sent.map((payment) => payment.address)].find((wallet) => whoPaid(invoice, wallet) === "me");
    if (!mine) {
      return stop(!address ? "This invoice is already paid. You do not need to pay it again."
        : "Somebody else already paid this invoice, so it cannot be paid again. Check your laptop for other invoices.", "good");
    }
    stop("");
    app.text("paidWallet", mine);
    app.show("stepSuccess", true);
    app.$("stepSuccess").focus();
    app.$("stepSuccess").scrollIntoView({ behavior: "smooth", block: "start" });
    // A link to the payment, only when Testnet confirms that it is the one we prepared.
    for (const { hash } of sent) {
      const answer = await stellar.server.getTransaction(hash).catch(() => null);
      if (!answer || answer.status !== "SUCCESS") continue;
      app.$("successLink").href = `${config.explorerUrl}/tx/${hash}`;
      app.show("successLink", true);
    }
    return undefined;
  }

  // Reads the invoice again. Gives back true when it can still be paid.
  async function readInvoice() {
    const answer = await inTime(contract.getInvoice(id));
    if (finished) return false;
    if (!answer) throw new TesterError("QR_NOT_FOUND");
    currency = currencyOf(answer, config);
    if (!currency) throw new TesterError("OTHER_CURRENCY", answer.asset);
    invoice = answer;
    if (invoice.remaining <= 0n) {
      await showPaid();
      return false;
    }
    app.text("invoiceAmount", `${formatXlm(invoice.remaining)} test ${currency}`);
    app.show("invoiceInfo", true);
    return true;
  }

  function hidePayment() {
    turn += 1;
    ready = null;
    app.show("payArea", false);
    app.show("priceButton", false);
  }

  // Makes a fresh payment for this wallet. note: something the student should know.
  async function preparePayment(note = "") {
    const mine = ++turn;
    app.show("priceButton", false);
    if (!ready) app.say("payMessage", "Checking the network fee...");
    try {
      if (!(await readInvoice()) || mine !== turn) return;
      const problem = paymentProblem(invoice, address);
      if (problem) throw new TesterError(problem);
      const payment = await inTime(contract.preparePayment(invoice, address));
      if (finished || mine !== turn) return;
      const link = paymentLink({ transaction: payment.transaction.toXDR(), contractInvoiceId: id });
      ready = {
        href: albedoLink(link), expiresAt: Number(payment.transaction.timeBounds.maxTime) * 1000,
        hash: Array.from(payment.transaction.hash(), (byte) => byte.toString(16).padStart(2, "0")).join(""),
      };
      app.$("payLink").href = ready.href;
      app.text("payLink", `Pay ${formatXlm(payment.amount)} test ${currency}`);
      app.text("feeAmount", `about ${shortXlm(payment.fee, { up: true })} test XLM`);
      app.show("payArea", true);
      app.say("payMessage", note);
    } catch (error) {
      if (finished || mine !== turn) return;
      hidePayment();
      app.fail("payMessage", error && error.code === "LOW_BALANCE" ? new TesterError("QR_LOW_BALANCE", error.detail) : error);
      if (error && ["LOW_BALANCE", "USDC_LOW_XLM"].includes(error.code)) app.show("faucetButton", true);
      app.show("priceButton", true);
    }
  }

  // Step 2: enough test XLM? For an invoice in USDC, also: is USDC allowed, and is there enough?
  // Then the pay step is ready.
  async function checkBalance(note) {
    const asked = address;
    const mine = ++balanceRequest;
    const isUsdc = currency === "USDC";
    const updateSteps = (enoughXlm, usdcBalance) => usdcSteps.update(isUsdc ? { address: asked, needed: invoice.remaining, enoughXlm, balance: usdcBalance } : null);
    if (!opened) hidePayment();
    if (asked !== checkedAddress) updateSteps(false, undefined); // Nothing of the wallet before may stay.
    checkedAddress = asked;
    app.show("balanceButton", false);
    app.show("faucetButton", false);
    app.say("moneyMessage", "Checking your test XLM...");
    let balance;
    let usdcBalance;
    try {
      [balance, usdcBalance] = await inTime(Promise.all([stellar.getBalance(asked), isUsdc ? usdc.getBalance(asked) : undefined]));
    } catch (error) {
      if (mine !== balanceRequest) return;
      updateSteps(false, undefined);
      app.fail("moneyMessage", error);
      app.show("balanceButton", true);
      return;
    }
    if (finished || asked !== address || mine !== balanceRequest) return;
    const neededXlm = !isUsdc ? invoice.remaining + FOR_THE_FEE : usdcBalance === null ? TO_ALLOW_USDC : FOR_THE_FEE;
    const enough = balance !== null && balance >= neededXlm;
    app.text("balanceAmount", `${shortXlm(balance || 0n)} test XLM`);
    app.show("balanceInfo", true);
    app.show("faucetButton", !enough);
    app.done("stepMoney", enough);
    app.say("moneyMessage", enough ? "You have enough test XLM. Go to step 3." : "You need some test XLM first. It is free. Tap the button.", enough ? "good" : "info");
    updateSteps(enough, usdcBalance);
    if (!enough) app.say("payMessage", "Do step 2 first.");
    else if (isUsdc && usdcBalance === null) app.say("payMessage", "First allow USDC, in step 3.");
    else if (isUsdc && usdcBalance < invoice.remaining) app.say("payMessage", "First get free test USDC, in step 4.");
    else await preparePayment(note);
  }

  // Asks the contract if the invoice is paid. One question at a time, but again: true does not wait
  // for an older question, because that one may be lost.
  function look({ again = false } = {}) {
    if (finished || !invoice) return Promise.resolve();
    if (looking && !again) return looking;
    const mine = (async () => {
      if (!(await readInvoice())) return;
      if (!opened || Date.now() < opened.expiresAt + MAY_ARRIVE_LATE_MS) return;
      opened = null; // Too late: Stellar does not accept it anymore.
      remember();
      app.show("checkButton", false);
      await preparePayment(new TesterError("QR_EXPIRED").message);
    })().finally(() => { if (looking === mine) looking = null; });
    looking = mine;
    return mine;
  }

  // Runs all the time. After the tap it looks for the payment. Before it, it keeps the payment fresh.
  let renewing = false;
  async function tick() {
    if (finished || root.document.hidden) return;
    if (opened) {
      await look().catch(() => {}); // No answer this time. We ask again.
    } else if (ready && !renewing && ready.expiresAt - Date.now() < RENEW_BELOW_MS) {
      renewing = true;
      await preparePayment(app.$("payMessage").textContent);
      renewing = false;
    }
  }

  // Back from Albedo: look right away, also when the phone kept this tab asleep.
  function comeBack() {
    if (!root.document.hidden && opened) look({ again: true }).catch(() => {});
  }

  async function start() {
    app.show("retryButton", false);
    try {
      if (!id) throw new TesterError("QR_INVALID");
      if (!contract) throw new TesterError("LIBRARY_MISSING");
      if (!(await readInvoice())) return;
      app.say("pageMessage", "");
      app.show("payFlow", true);
      if (currency === "USDC") {
        app.text("moneyIntro", "This invoice is in USDC. You need only a little test XLM: for the network fee, and to allow USDC. We ask for 5.");
        app.show("moneyIntro", true);
        usdcSteps.update({ address: null, needed: invoice.remaining, enoughXlm: false, balance: undefined });
        if (!address) app.say("payMessage", "Do the steps above first.");
      }
      showAddress();
      const wasOpened = Boolean(opened);
      if (wasOpened) {
        app.show("checkButton", true);
        await look();
        if (finished) return;
      }
      if (address) await checkBalance(opened ? APPROVE : wasOpened ? new TesterError("QR_EXPIRED").message : "");
    } catch (error) {
      app.show("payFlow", false);
      app.fail("pageMessage", error);
      const hopeless = ["QR_INVALID", "QR_NOT_FOUND", "OTHER_CURRENCY"].includes(error && error.code);
      app.show("retryButton", !hopeless);
      if (hopeless) app.show("invoiceInfo", false);
    }
  }

  // A browser opens Albedo's window only directly after a tap, so nothing may wait before connect().
  app.onClick("albedoButton", "walletMessage", "Look at the Albedo window...", async () => {
    let chosen;
    try {
      chosen = await albedo.connect();
    } catch (error) {
      throw albedoError(error);
    }
    if (chosen !== address) opened = null;
    address = chosen;
    app.show("checkButton", Boolean(opened));
    remember();
    app.say("walletMessage", "Connected with Albedo.", "good");
    // After the button has its own text back.
    root.setTimeout(() => { showAddress(); checkBalance(); }, 0);
  });

  app.onClick("faucetButton", "moneyMessage", "Getting your free test XLM...", async () => {
    const before = await stellar.getBalance(address);
    try {
      await stellar.getFreeXlm(address);
    } catch (error) {
      throw error.code === "FAUCET_USED" ? new TesterError("ALBEDO_FAUCET_USED", error.detail) : error;
    }
    // Our Testnet server can see the new money a few seconds later.
    for (let i = 0; i < 5 && (await stellar.getBalance(address)) === before; i += 1) await wait(2000);
    await checkBalance();
  });
  app.onClick("balanceButton", "moneyMessage", "Checking...", () => checkBalance());
  app.onClick("priceButton", "payMessage", "Checking...", () => (currency === "USDC" ? checkBalance() : preparePayment()));
  app.onClick("retryButton", "pageMessage", "Checking...", start);

  // A normal link, so no browser blocks the new tab. It opens only a payment with enough time left.
  app.$("payLink").addEventListener("click", (event) => {
    if (!ready || ready.expiresAt - Date.now() < MUST_BE_LEFT_MS) {
      event.preventDefault();
      preparePayment("We checked the amount and fee again. Please tap the pay button now.");
      return;
    }
    opened = ready;
    if (!sent.some((payment) => payment.hash === ready.hash)) sent.push({ hash: ready.hash, address });
    remember();
    app.show("checkButton", true);
    app.say("payMessage", APPROVE);
  });

  app.onClick("checkButton", "payMessage", "Checking...", async () => {
    await look({ again: true });
    if (!finished && opened) app.say("payMessage", "We do not see your payment yet. Did you approve it in the Albedo tab? It can take a few seconds. Then check again.");
  });

  app.onClick("copyWalletButton", "copyWalletMessage", "Copying...", async () => {
    try {
      await root.navigator.clipboard.writeText(app.$("paidWallet").textContent);
      app.say("copyWalletMessage", "Copied.", "good");
    } catch {
      app.say("copyWalletMessage", "We could not copy it. Select the address above and copy it yourself.", "error");
    }
  });

  root.document.addEventListener("visibilitychange", comeBack);
  root.addEventListener("focus", comeBack);
  root.addEventListener("pageshow", comeBack);
  root.setInterval(tick, LOOK_EVERY_MS);
  albedo.preload().catch(() => {}); // Without it, a tap on the button tries again.
  recall();
  start();
})(window);
