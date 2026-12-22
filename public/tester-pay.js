// Step 4: find the invoice, show the amount and fee, and pay it.
(function () {
  const app = window.TesterApp;
  const { TesterError } = window.TesterMessages;
  const { formatXlm, shortXlm } = window.TesterStellar;
  const { cleanInvoiceId, paymentProblem, whoPaid, createContract } = window.TesterContract;
  const contract = app.stellar && createContract(window.StellarSdk, window.TesterConfig, window.TesterMessages, app.stellar.server);
  app.contract = contract;
  let shown = null; // The payment whose amount and fee are on the screen.
  let sent = null; // A payment that was sent, while we wait for its result.
  let priceRequest = 0;

  function showInvoice(invoice) {
    app.state.invoice = invoice;
    app.text("invoiceNumber", invoice.id);
    app.text("invoiceAmount", `${formatXlm(invoice.remaining)} test XLM`);
    app.show("invoiceInfo", true);
  }

  // Shows the fee and the pay button, but only when everything before it is ready.
  async function showPrice() {
    const request = ++priceRequest;
    const { invoice, address } = app.state;
    shown = null;
    app.show("payArea", false);
    if (!invoice || sent || app.state.paidHash) return;
    const problem = paymentProblem(invoice, address);
    if (problem) {
      const payer = problem === "ALREADY_PAID" ? whoPaid(invoice, address) : null;
      app.done("stepPay", payer === "me");
      if (payer === "me") app.say("payMessage", "You already paid this invoice. Thank you!", "good");
      else if (payer === "unknown") app.say("payMessage", "This invoice is already paid. Was it you? Connect your wallet in step 2 to check.");
      else app.fail("payMessage", new TesterError(problem));
      return;
    }
    if (!address) return app.say("payMessage", "Your invoice is ready. Connect your wallet in step 2 to pay it.");
    if (!app.hasEnough()) return app.say("payMessage", "Your invoice is ready. Get free test XLM in step 3 to pay it.");
    app.say("payMessage", "Checking the network fee...");
    try {
      const payment = await contract.preparePayment(invoice, address);
      if (request !== priceRequest) return; // Something changed meanwhile.
      shown = payment;
      app.text("feeAmount", `about ${shortXlm(payment.fee, { up: true })} test XLM`);
      app.text("payButton", `Pay ${formatXlm(payment.amount)} test XLM`);
      app.show("payArea", true);
      app.say("payMessage", "");
    } catch (error) {
      if (request !== priceRequest) return;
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
    await app.wallet.checkBeforePaying();
    // Check everything again, because the page may have been open for a long time.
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
    app.say("payMessage", "Sending your payment. This can take a minute. Please keep this page open.");
    sent = await contract.send(payment, signedXdr);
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
        sent = null;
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
  app.onClick("priceButton", "payMessage", "Checking...", async () => {
    app.show("priceButton", false);
    await showPrice();
  });
  app.onClick("payButton", "payMessage", "Please wait...", pay);
  app.onClick("checkButton", "payMessage", "Checking...", finish);
  app.on("wallet", showPrice);
  app.on("balance", showPrice);
  app.on("paid", app.refreshBalance);

  // A tester's own link looks like /pay?invoice=PL-7K3M9QXA.
  const fromLink = new URLSearchParams(window.location.search).get("invoice");
  if (fromLink) {
    app.$("invoiceInput").value = fromLink;
    app.$("invoiceButton").click();
  }
})();
