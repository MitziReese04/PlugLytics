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

  const api = { statusHtml, canRegister, shortAmount };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractAdmin = api;
})(typeof window !== "undefined" ? window : globalThis);
