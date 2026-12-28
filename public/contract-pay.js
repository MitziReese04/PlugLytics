// Student: pay an own invoice through the tuition contract, from the student's own wallet.
(function (root) {
  const { createSteps, escape, shortAmount } = typeof module !== "undefined" && module.exports ? require("./contract-panel") : root.ContractPanel;
  const EXPLORER = "https://stellar.expert/explorer/testnet/tx/";
  const USDC_FAUCET = "https://faucet.circle.com";
  const XLM_FAUCET = "https://friendbot.stellar.org/?addr=";

  // What a student can do with an unpaid invoice. null = the contract has nothing to say, so
  // the memo payment is offered as before.
  function actionHtml(invoice, state) {
    const contract = invoice.contract || {};
    if (contract.status === "registered") {
      return `<button type="button" data-pay-contract="${escape(invoice.id)}" aria-label="Pay invoice ${escape(invoice.id)} with Stellar">Pay with Stellar</button>`;
    }
    if (contract.status === "submitting") return `<span class="muted-cell">Opening for payment… Reload in a moment.</span>`;
    // Without an answer from the contract we do not offer a memo payment: it could pay twice.
    if (state && state.enabled && !state.available) return `<span class="muted-cell">Could not check. Reload in a moment.</span>`;
    return null;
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

  function createPanel({ api, wallet, element, reload, pause }) {
    let invoice = null;
    let address = null;
    let next = null; // What the main button does now.
    const { say, show, restart, step, waitFor } = createSteps({
      element, pause, onError: explain,
      ids: { message: "contractPayMessage", details: "contractPayDetails", buttons: ["contractPayConnect", "contractPaySubmit"] },
    });

    const path = (action = "") => `/contract-payments/${invoice.id}${action}`;
    const post = (action, body) => api(path(action), { method: "POST", body: JSON.stringify(body) });

    function mainButton(label, run) {
      next = run || null;
      element("contractPaySubmit").hidden = !run;
      if (run) element("contractPaySubmit").textContent = label;
    }

    const price = () => ["You pay", `${remaining(invoice.contract)} ${invoice.contract.asset}`];
    const walletRow = () => (address ? [["Your wallet", address]] : []);

    function clear() {
      mainButton();
      show([price(), ["Invoice ID in the contract", invoice.contract.contractInvoiceId], ...walletRow()]);
      element("contractPayConnect").hidden = false;
      element("contractPayConnect").textContent = address ? "Use another wallet" : "Connect wallet";
      element("contractPayConnect").classList.toggle("outline-button", Boolean(address));
    }

    function open(chosen) {
      restart();
      invoice = chosen;
      element("contractPayHeading").textContent = `Pay invoice #${invoice.id}`;
      element("contractPayPanel").hidden = false;
      clear();
      say(address ? "" : "Connect your wallet to see the network fee. Nothing is paid until you approve it in your wallet.");
      element("contractPayPanel").scrollIntoView({ block: "start" });
      return address ? prepare() : undefined;
    }

    function close() {
      restart();
      element("contractPayPanel").hidden = true;
    }

    // Every problem says what happened, and leaves one clear thing to do next.
    async function explain(error) {
      clear();
      say(error.message, true);
      if (error.code === "ALREADY_PAID") {
        element("contractPayConnect").hidden = true;
        await reload();
        return;
      }
      if (!address) return;
      if (error.code === "USDC_NOT_ALLOWED") {
        say("Your wallet does not accept USDC yet. Click Allow USDC and approve it once. Stellar locks 0.5 test XLM in your wallet for this.", true);
        mainButton("Allow USDC", allowUsdc);
        return;
      }
      if (error.code === "NOT_ENOUGH_USDC") show([price(), ...walletRow(), ["Free test USDC", "faucet.circle.com (choose Stellar Testnet)", USDC_FAUCET]]);
      if (error.code === "WALLET_EMPTY") show([price(), ...walletRow(), ["Free test XLM", "Get test XLM for this wallet", XLM_FAUCET + encodeURIComponent(address)]]);
      mainButton("Check again", prepare);
    }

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

    const connect = () => step("Look at your wallet…", async (current) => {
      const connected = await wallet.connect();
      if (!current()) return;
      address = connected;
      await prepare();
    });

    // Signs and sends one prepared transaction. Returns what is needed to follow it.
    async function signAndSend(ready, action, current) {
      const signedTransaction = await wallet.sign(ready.transaction, ready.walletAddress);
      if (!current()) return null;
      say("Sending to Stellar Testnet…");
      const { data } = await post(action, { signedTransaction });
      if (!current()) return null;
      mainButton();
      element("contractPayConnect").hidden = true;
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

    const pay = (ready) => step("Look at your wallet, and approve the payment.", async (current) => {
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
        show([["You paid", price()[1]], link]);
        say(`Thank you. Invoice #${invoice.id}: your payment is confirmed by the contract.`);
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

    const allowUsdc = () => step("Look at your wallet, and approve the request.", async (current) => {
      const { data } = await post("/allow-usdc/prepare", { walletAddress: address });
      if (!current()) return;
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
    });

    element("contractPayClose").addEventListener("click", close);
    element("contractPayConnect").addEventListener("click", connect);
    element("contractPaySubmit").addEventListener("click", () => next && next());
    return { open, close };
  }

  const api = { actionHtml, paidHtml, remaining, createPanel };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractPay = api;
})(typeof window !== "undefined" ? window : globalThis);
