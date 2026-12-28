// Admin: which invoices are in the tuition contract, and registering new ones.
(function (root) {
  const STATUS = {
    not_registered: ["Not registered", "invoice-status invoice-status-due"],
    submitting: ["Registering…", "payment-status payment-status-pending"],
    registered: ["Registered", "payment-status payment-status-pending"],
    paid: ["Paid", "invoice-status invoice-status-settled"],
  };
  const escape = (value) => String(value).replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

  // "12.5000000" -> "12.5"
  const shortAmount = (amount) => String(amount).replace(/\.?0+$/, "");

  function statusHtml(row, state) {
    const contract = row.contract || { status: "not_registered" };
    // Already paid in another way, so there is nothing to register.
    if (contract.status === "not_registered" && !(row.outstanding > 0)) return `<span class="muted-cell">—</span>`;
    // Never say "Not registered" when we could not ask.
    if (contract.status === "not_registered" && !(state && state.available)) {
      return `<span class="muted-cell">${state && state.enabled ? "Could not check" : "Not set up"}</span>`;
    }
    const [label, look] = STATUS[contract.status];
    const details = contract.contractInvoiceId
      ? `<small class="muted-cell"><code>${escape(contract.contractInvoiceId)}</code> · ${escape(shortAmount(contract.amount))} ${escape(contract.asset)}</small>` : "";
    return `<span class="${look}">${label}</span>${details}`;
  }

  function canRegister(row, state) {
    return Boolean(state && state.available && row.contract && row.contract.status === "not_registered"
      && row.outstanding > 0 && row.lockReason !== "pending_payment_request");
  }

  const CHECK_EVERY_MS = 3000;
  const WAIT_FOR_RESULT_MS = 90000;

  // The panel: choose the asset, connect the admin wallet, see the amount and fee, approve.
  function createPanel({ api, wallet, element, reload, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
    let invoiceId = null;
    let address = null;
    let prepared = null;
    let turn = 0; // Goes up when the panel shows something else, so late answers are ignored.

    const path = (action = "") => `/contract-invoices/${invoiceId}${action}`;
    const post = (action, body) => api(path(action), { method: "POST", body: JSON.stringify(body) });

    function say(text, isError = false) {
      element("registerMessage").textContent = text;
      element("registerMessage").classList.toggle("widget-error", isError);
    }

    function show(rows) {
      element("registerDetails").innerHTML = rows.map(([label, value]) => `<div class="payment-detail"><dt>${escape(label)}</dt><dd><code>${escape(value)}</code></dd></div>`).join("");
    }

    function busy(isBusy) {
      for (const id of ["registerAsset", "registerConnect", "registerSubmit"]) element(id).disabled = isBusy;
    }

    function clear() {
      prepared = null;
      show(address ? [["Your wallet", address]] : []);
      element("registerSubmit").hidden = true;
      element("registerConnect").textContent = address ? "Use another wallet" : "Connect admin wallet";
      element("registerConnect").classList.toggle("outline-button", Boolean(address));
    }

    function open(id) {
      turn += 1;
      invoiceId = id;
      element("registerHeading").textContent = `Register invoice #${id}`;
      element("registerPanel").hidden = false;
      busy(false);
      clear();
      say(address ? "" : "First, connect the contract's admin wallet. It must be on Testnet.");
      element("registerPanel").scrollIntoView({ block: "start" });
      return address ? prepare() : undefined;
    }

    function close() {
      turn += 1;
      element("registerPanel").hidden = true;
    }

    // Runs one step. While it runs the buttons are off, so nothing can be sent twice.
    async function step(text, work) {
      const mine = turn;
      const current = () => mine === turn;
      busy(true);
      if (text) say(text);
      try {
        await work(current);
      } catch (error) {
        if (current()) await explain(error);
      } finally {
        if (current()) busy(false);
      }
    }

    async function explain(error) {
      clear();
      if (error.code === "WRONG_ADMIN_WALLET") show([["Your wallet", address], ["Admin wallet", error.details.adminWallet]]);
      say(error.message, true);
      if (error.code === "ALREADY_REGISTERED" || error.code === "MEMO_PAYMENT_EXISTS") await reload();
    }

    const prepare = () => step("Checking the invoice and the fee…", async (current) => {
      clear();
      const { data } = await post("/prepare", { asset: element("registerAsset").value, walletAddress: address });
      if (!current()) return;
      prepared = data;
      show([
        ["Your wallet", address],
        ["Invoice ID in the contract", data.contractInvoiceId],
        ["Student pays", `${shortAmount(data.amount)} ${data.asset} (${data.invoiceAmount} ${data.invoiceCurrency}, 1 ${data.invoiceCurrency} = ${shortAmount(data.rate)} ${data.asset})`],
        ["Network fee", `At most ${shortAmount(data.maximumFee)} XLM`],
      ]);
      element("registerSubmit").hidden = false;
      say("Check the details. Then approve the request in your wallet within 5 minutes.");
    });

    const connect = () => step("Look at your wallet…", async (current) => {
      const connected = await wallet.connect();
      if (!current()) return;
      address = connected;
      await prepare();
    });

    const register = () => step("Look at your wallet, and approve the request.", async (current) => {
      const ready = prepared;
      const signedTransaction = await wallet.sign(ready.transaction, ready.walletAddress);
      if (!current()) return;
      say("Sending to Stellar Testnet…");
      const { data } = await post("/submit", { asset: ready.asset, signedTransaction });
      if (!current()) return;
      element("registerSubmit").hidden = true;
      say("Sent. Waiting for Stellar Testnet, usually about 5 seconds…");
      await waitForResult(data.transactionHash, current);
    });

    // Only the contract decides if it worked. If it does not say, neither do we.
    async function waitForResult(hash, current) {
      for (let waited = 0; waited < WAIT_FOR_RESULT_MS; waited += CHECK_EVERY_MS) {
        await pause(CHECK_EVERY_MS);
        if (!current()) return;
        const answer = await api(path(`?transaction=${hash}`)).catch(() => null);
        if (!current()) return;
        const { status, transactionStatus } = answer ? answer.data : {};
        if (status === "registered" || status === "paid") {
          await reload();
          if (current()) say(`Done. Invoice #${invoiceId} is registered. The student can now pay it.`);
          return;
        }
        if (transactionStatus === "failed") {
          clear();
          say("Stellar Testnet refused the registration. Nothing was registered. Please try again.", true);
          await reload();
          return;
        }
      }
      say("We do not know the result yet. Wait a minute, then click Search to refresh the list. It cannot be registered twice.", true);
    }

    element("closeRegister").addEventListener("click", close);
    element("registerConnect").addEventListener("click", connect);
    element("registerSubmit").addEventListener("click", register);
    element("registerAsset").addEventListener("change", () => { if (address) prepare(); });
    return { open, close };
  }

  const api = { statusHtml, canRegister, shortAmount, createPanel };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractAdmin = api;
})(typeof window !== "undefined" ? window : globalThis);
