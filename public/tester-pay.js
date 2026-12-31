// Step 4: find or choose the invoice, show the amount and fee, and pay it.
// A private link has an invoice ID. The public link has none, so we choose a free invoice.
// The student guide pays the student's own invoice (tester-student.js).
(function () {
  const app = window.TesterApp;
  const { TesterError } = window.TesterMessages;
  const { formatXlm, shortXlm } = window.TesterStellar;
  const { cleanInvoiceId, currencyOf, paymentProblem, whoPaid, createContract } = window.TesterContract;
  const { createUsdcSteps } = window.TesterUsdc;
  const { allInvoiceIds, isFree, hasTested, pickInvoice } = window.TesterPick;
  const config = window.TesterConfig;
  const fromLink = new URLSearchParams(window.location.search).get("invoice");
  const { student } = app;
  const isPublic = !fromLink && !student;
  const contract = app.stellar && createContract(window.StellarSdk, config, window.TesterMessages, app.stellar.server);
  app.contract = contract;
  let shown = null; // The payment whose amount and fee are on the screen.
  let sent = null; // A payment that was sent, while we wait for its result.
  let priceRequest = 0;
  const TAKEN = "Someone else just paid that invoice, so we chose another one for you. No money was taken. Check the amount and fee, then click the pay button.";
  const LOST = "Someone else paid that invoice first. You did not pay for it, but a small network fee in test XLM may have been used. We chose another one for you. Check the amount and fee, then click the pay button.";
  const NONE_LEFT = "All test invoices are used. Thank you! Please message the PlugLytics team.";
  const OTHER_STUDENT = "Someone else just paid that invoice, so we gave you another demo student. No money was taken. Check the amount and fee, then click the pay button.";
  const LOST_STUDENT = "Someone else paid that invoice first. You did not pay for it, but a small network fee in test XLM may have been used. We gave you another demo student. Check the amount and fee, then click the pay button.";
  const PREPARED_FOR_MS = 240000; // Albedo signs what is on the screen, so it must have at least 4 of its 5 minutes left.
  const skipped = new Set(); // Public link: invoices we lost to someone else.

  // An invoice in USDC has two more steps before this one.
  const usdcSteps = contract && createUsdcSteps({
    app, usdc: app.usdc, contract, messages: window.TesterMessages,
    getAddress: () => app.state.address,
    refresh: app.refreshBalance,
    // Albedo's window opens only directly after a tap, so nothing may wait before it.
    sign: (transactionXdr) => (app.wallet.isAlbedo ? app.wallet.sign(transactionXdr) : app.wallet.checkBeforePaying().then(() => app.wallet.sign(transactionXdr))),
  });
  const isUsdc = () => app.state.currency === "USDC";

  function updateUsdcSteps() {
    const { invoice, address, usdc } = app.state;
    if (!usdcSteps || app.state.paidHash) return; // After paying, the finished steps stay on the screen.
    usdcSteps.update(isUsdc() && invoice && invoice.remaining > 0n ? { address, needed: invoice.remaining, enoughXlm: app.hasEnough(), balance: usdc } : null);
  }

  function showInvoice(invoice) {
    const currency = currencyOf(invoice, config);
    if (!currency) throw new TesterError("OTHER_CURRENCY", invoice.asset);
    const isNew = currency !== (app.state.currency || "XLM");
    app.state.currency = currency;
    app.state.invoice = invoice;
    app.text("invoiceNumber", invoice.id);
    app.text("invoiceAmount", `${formatXlm(invoice.remaining)} test ${currency}`);
    app.show("invoiceInfo", true);
    if (isNew) app.emit("currency");
  }

  function hideInvoice() {
    app.state.invoice = null;
    app.show("invoiceInfo", false);
  }

  // Public link only: keeps our invoice while it is free, or chooses another one.
  // Gives back false when there is nothing to pay, and says why.
  async function chooseInvoice(request) {
    let invoices;
    app.say("payMessage", "Looking for a free test invoice...");
    try {
      if (!contract) throw new TesterError("LIBRARY_MISSING");
      invoices = await contract.getInvoices(allInvoiceIds(config));
    } catch (error) {
      if (request !== priceRequest) return false;
      hideInvoice();
      app.fail("payMessage", error);
      app.show("priceButton", true);
      return false;
    }
    if (request !== priceRequest) return false; // Something changed meanwhile.
    const tested = hasTested(invoices, app.state.address);
    app.done("stepPay", tested);
    const invoice = tested ? null : pickInvoice(invoices, config.publicInvoices, { keep: app.state.invoice && app.state.invoice.id, skipped });
    if (invoice) {
      showInvoice(invoice);
      return true;
    }
    hideInvoice();
    if (tested) app.say("payMessage", "You already tested this. Thank you!", "good");
    else app.say("payMessage", NONE_LEFT);
    return false;
  }

  // Public link only: is this invoice still free, and is this wallet still new?
  // If not, shows another invoice (or the reason why there is none) and gives back false.
  async function stillOurs(id, note = TAKEN) {
    const invoices = await contract.getInvoices(allInvoiceIds(config));
    const free = invoices.some((invoice) => invoice.id === id && isFree(invoice));
    if (free && !hasTested(invoices, app.state.address)) return true;
    if (!free) skipped.add(id);
    await showPrice(note);
    return false;
  }

  // Student guide only: shows the student's own invoice, or another student's when it was lost.
  async function loadStudentInvoice(getId, note = "") {
    priceRequest += 1; // Anything older may not write on the screen anymore.
    hideInvoice();
    shown = null;
    app.show("payArea", false);
    app.show("priceButton", false);
    app.say("payMessage", "Looking for your invoice...");
    try {
      if (!contract) throw new TesterError("LIBRARY_MISSING");
      const id = await getId();
      if (id === null) return app.say("payMessage", NONE_LEFT);
      const invoice = await contract.getInvoice(id);
      if (!invoice) throw new TesterError("NO_STUDENT_INVOICE");
      showInvoice(invoice);
    } catch (error) {
      app.fail("payMessage", error);
      app.show("priceButton", true);
      return undefined;
    }
    return showPrice(note);
  }

  // Student guide only: did someone else pay our invoice while we were busy? Then we get another.
  async function studentLost(id, note = OTHER_STUDENT) {
    const invoice = await contract.getInvoice(id);
    if (!invoice || invoice.remaining > 0n || whoPaid(invoice, app.state.address) === "me") return false;
    if (isUsdc()) { // The other demo students have only invoices in XLM.
      showInvoice(invoice);
      await showPrice();
      if (note === LOST_STUDENT) app.fail("payMessage", new TesterError("USDC_LOST"));
      return true;
    }
    await loadStudentInvoice(student.getAnother, note);
    return true;
  }

  // Public link only: the contract or the network says someone else was first.
  const isTaken = (error) => isPublic && ["ALREADY_PAID", "INVOICE_CHANGED", "TOO_MANY_PAYERS"].includes(error.code);

  // Shows the fee and the pay button, but only when everything before it is ready.
  // note: something the tester should know, shown above everything else.
  async function showPrice(note = "") {
    const request = ++priceRequest;
    shown = null;
    app.show("payArea", false);
    if (sent || app.state.paidHash) return;
    updateUsdcSteps();
    app.show("priceButton", false);
    if (isPublic && !(await chooseInvoice(request))) return;
    const { invoice, address } = app.state;
    if (!invoice) return;
    if (student && !isUsdc() && invoice.remaining <= 0n && whoPaid(invoice, address) === "someone else") return loadStudentInvoice(student.getAnother, OTHER_STUDENT);
    const problem = paymentProblem(invoice, address);
    if (problem) {
      const payer = problem === "ALREADY_PAID" ? whoPaid(invoice, address) : null;
      app.done("stepPay", payer === "me");
      if (payer === "me") app.say("payMessage", "You already paid this invoice. Thank you!", "good");
      else if (payer === "unknown") app.say("payMessage", "This invoice is already paid. Was it you? Connect your wallet in step 2 to check.");
      else app.fail("payMessage", new TesterError(payer && student ? "USDC_TAKEN" : problem));
      return;
    }
    if (!address) return app.say("payMessage", "Your invoice is ready. Connect your wallet in step 2 to pay it.");
    if (!app.hasEnough()) return app.say("payMessage", "Your invoice is ready. Get free test XLM in step 3 to pay it.");
    if (isUsdc() && app.state.usdc === undefined) return app.say("payMessage", "Checking your wallet...");
    if (isUsdc() && app.state.usdc === null) return app.say("payMessage", "Your invoice is ready. First allow USDC, in the step above.");
    if (isUsdc() && app.state.usdc < invoice.remaining) return app.say("payMessage", "Your invoice is ready. First get free test USDC, in the step above.");
    app.say("payMessage", "Checking the network fee...");
    try {
      const payment = await contract.preparePayment(invoice, address);
      if (request !== priceRequest) return; // Something changed meanwhile.
      shown = { ...payment, invoiceId: invoice.id };
      app.text("feeAmount", `about ${shortXlm(payment.fee, { up: true })} test XLM`);
      app.text("payButton", `Pay ${formatXlm(payment.amount)} test ${app.state.currency}`);
      app.show("payArea", true);
      app.say("payMessage", note);
    } catch (error) {
      if (request !== priceRequest) return;
      if (isTaken(error)) {
        skipped.add(invoice.id);
        return showPrice(TAKEN);
      }
      if (student && error.code === "ALREADY_PAID" && await studentLost(invoice.id)) return;
      app.fail("payMessage", error);
      app.show("priceButton", true);
    }
  }

  async function findInvoice() {
    if (!contract) throw new TesterError("LIBRARY_MISSING");
    if (sent) return;
    app.state.invoice = null;
    app.state.paidHash = null;
    app.done("stepPay", false);
    app.show("invoiceInfo", false);
    app.show("payArea", false);
    app.show("priceButton", false);
    const id = cleanInvoiceId(app.$("invoiceInput").value);
    if (!id) throw new TesterError("INVALID_ID");
    app.$("invoiceInput").value = id;
    const invoice = await contract.getInvoice(id);
    if (!invoice) throw new TesterError("INVOICE_NOT_FOUND");
    showInvoice(invoice);
    await showPrice();
  }

  async function pay() {
    if (!shown || sent) return;
    const before = shown;
    if (app.wallet.isAlbedo) return payWithAlbedo(before);
    await app.wallet.checkBeforePaying();
    // Check everything again, because the page may have been open for a long time.
    if (isPublic && !(await stillOurs(before.invoiceId))) return;
    const invoice = await contract.getInvoice(app.state.invoice.id);
    if (!invoice) throw new TesterError("INVOICE_NOT_FOUND");
    showInvoice(invoice);
    if (paymentProblem(invoice, app.state.address)) return showPrice(); // Shows the right message.
    const payment = await contract.preparePayment(invoice, app.state.address);
    const amountChanged = payment.amount !== before.amount;
    if (amountChanged || payment.fee > (before.fee * 3n) / 2n) {
      await showPrice();
      throw new TesterError(amountChanged ? "INVOICE_CHANGED" : "FEE_CHANGED");
    }
    app.say("payMessage", "Now open your wallet and click Confirm.");
    const signedXdr = await app.wallet.sign(payment.transaction.toXDR());
    // Approving can take minutes. If someone else paid meanwhile, we do not send this payment.
    if (isPublic && !(await stillOurs(invoice.id))) return;
    if (student && await studentLost(invoice.id)) return;
    await sendSigned(payment, signedXdr, invoice.id);
  }

  // A browser opens Albedo's window only directly after a tap. So nothing may wait before we ask
  // Albedo to sign, and everything is checked again after it, before we send.
  async function payWithAlbedo(before) {
    if (Number(before.transaction.timeBounds.maxTime) * 1000 - Date.now() < PREPARED_FOR_MS) {
      return showPrice("We checked the amount and fee again. Please click the pay button now.");
    }
    const signing = app.wallet.sign(before.transaction.toXDR());
    app.say("payMessage", "Now look at the Albedo window, and approve the payment.");
    const signedXdr = await signing;
    if (await studentLost(before.invoiceId)) return undefined;
    return sendSigned(before, signedXdr, before.invoiceId);
  }

  async function sendSigned(payment, signedXdr, invoiceId) {
    app.say("payMessage", "Sending your payment. This can take a minute. Please keep this page open.");
    sent = { ...(await contract.send(payment, signedXdr)), invoiceId };
    await finish();
  }

  // Waits for the result of the payment that was sent, and shows it.
  async function finish() {
    app.show("checkButton", false);
    app.say("payMessage", "Waiting for Stellar Testnet to confirm. Please keep this page open.");
    try {
      await contract.waitForResult(sent);
    } catch (error) {
      if (error.code === "RESULT_UNKNOWN") {
        app.show("payArea", false);
        app.show("checkButton", true);
      } else {
        const { invoiceId } = sent;
        sent = null;
        // Two people can pay at the very same moment. The contract accepts only the first.
        if (isPublic && error.code === "PAYMENT_FAILED" && !(await stillOurs(invoiceId, LOST))) return;
        if (student && error.code === "PAYMENT_FAILED" && await studentLost(invoiceId, LOST_STUDENT)) return;
      }
      throw error;
    }
    app.state.paidHash = sent.hash;
    sent = null;
    app.show("payArea", false);
    app.say("payMessage", "Paid. Thank you!", "good");
    app.done("stepPay", true);
    app.emit("paid");
  }

  app.$("invoiceForm").addEventListener("submit", (event) => {
    event.preventDefault();
    app.$("invoiceButton").click();
  });
  app.onClick("invoiceButton", "payMessage", "Looking...", findInvoice);
  app.onClick("priceButton", "payMessage", "Checking...", () => {
    if (student && !app.state.invoice) return loadStudentInvoice(student.getInvoiceId);
    return isUsdc() ? app.refreshBalance() : showPrice(); // For USDC, the steps above may need another look.
  });
  app.onClick("payButton", "payMessage", "Please wait...", async () => {
    try {
      await pay();
    } catch (error) {
      if (!isTaken(error)) throw error;
      if (app.state.invoice) skipped.add(app.state.invoice.id);
      await showPrice(TAKEN);
    }
  });
  app.onClick("checkButton", "payMessage", "Checking...", finish);
  app.on("wallet", () => showPrice());
  app.on("balance", () => showPrice());
  app.on("paid", app.refreshBalance);

  if (student) {
    app.show("invoiceForm", false);
    app.text("payIntro", "This is your own student invoice. You do not need to type anything.");
    loadStudentInvoice(student.getInvoiceId);
  } else if (isPublic) {
    app.show("invoiceForm", false);
    app.text("payIntro", "We chose a free test invoice for you. You do not need to type anything.");
    showPrice();
  } else {
    app.$("invoiceInput").value = fromLink;
    app.$("invoiceButton").click();
  }
})();
