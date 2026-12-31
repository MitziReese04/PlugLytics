// The "Start the test payment" button for phones, on pay.html. It signs in to a random demo student
// with an unpaid XLM invoice, like the "Student" button of the dashboard, and opens the guide.
(function (root) {
  const TOKEN = "pluglytics_token"; // The dashboard's sign-in.
  const CHOSEN = "pluglytics_pay_invoice"; // Which invoice was clicked in the dashboard.
  const GUIDE = "./student-pay.html";
  const MESSAGES = {
    NONE_LEFT: "All test invoices are used right now. Thank you for wanting to help! Please message the PlugLytics team.",
    CANNOT_CHECK: "We cannot check the test invoices right now. Nothing was paid. Wait a minute, then tap the button again.",
    OFFLINE: "We cannot reach our website. Check your internet connection, then tap the button again.",
    TOO_MANY: "Too many people are trying right now. Wait a minute, then tap the button again.",
  };

  class StartError extends Error {
    constructor(code) {
      super(MESSAGES[code]);
      this.code = code;
    }
  }

  const canPay = ({ contract }) => Boolean(contract) && contract.status === "registered" && contract.asset === "XLM";

  function createStart({ ask = (...args) => root.fetch(...args), signIn = root.localStorage, tab = root.sessionStorage } = {}) {
    // Gives back the data, or null when this sign-in does not work anymore.
    async function api(path, method, token) {
      let response;
      try {
        response = await ask(`/api/v1${path}`, { method, cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
      } catch {
        throw new StartError("OFFLINE");
      }
      if (token && response.status === 401) return null;
      if (response.status === 429) throw new StartError("TOO_MANY");
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) throw new StartError("CANNOT_CHECK");
      return body;
    }

    // Somebody who started before, and did not pay yet, keeps the same student and invoice.
    async function canContinue() {
      const token = signIn.getItem(TOKEN);
      const me = token && await api("/auth/me", "GET", token);
      if (!me || !me.data.demoStudent) return false;
      const invoices = await api("/payments/invoices", "GET", token);
      if (!invoices) return false;
      if (!invoices.meta.contract.available) throw new StartError("CANNOT_CHECK");
      return invoices.data.some(canPay);
    }

    // Gives back the page to open. Nothing is saved when there is nothing to pay.
    async function start() {
      if (!(await canContinue())) {
        const { data } = await api("/auth/demo-student", "POST");
        if (data.testInvoice === "none_left") throw new StartError("NONE_LEFT");
        if (data.testInvoice !== "ready") throw new StartError("CANNOT_CHECK");
        signIn.setItem(TOKEN, data.token);
      }
      tab.removeItem(CHOSEN);
      return GUIDE;
    }

    return { start };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { createStart, MESSAGES };
    return;
  }

  const $ = (id) => root.document.getElementById(id);
  const button = $("startButton");
  if (!button || $("phoneMessage").hidden) return; // A laptop, or the guide itself.
  $("privateLinkNote").hidden = !new URLSearchParams(root.location.search).has("invoice");

  function ready() {
    button.disabled = false;
    button.textContent = "Start the test payment";
  }

  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true; // It stays off while the guide opens, so a second tap cannot take another student.
    button.textContent = "Getting your invoice...";
    $("startMessage").hidden = true;
    try {
      root.location.href = await createStart().start();
    } catch (error) {
      $("startMessage").textContent = error instanceof StartError ? error.message : MESSAGES.CANNOT_CHECK;
      $("startMessage").hidden = false;
      ready();
    }
  });
  root.addEventListener("pageshow", ready); // The Back button can bring the page back as it was.
})(typeof window !== "undefined" ? window : globalThis);
