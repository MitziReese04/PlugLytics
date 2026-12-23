// Chooses an invoice for people who open the public link (/pay).
(function (root) {
  const allInvoiceIds = (config) => [...config.testerInvoices, ...config.teamInvoices, ...config.publicInvoices];

  // Nobody has paid any part of it.
  const isFree = (invoice) => invoice.paid === 0n && invoice.payers.length === 0;

  // Did this wallet already pay any of our invoices?
  function hasTested(invoices, address) {
    return Boolean(address) && invoices.some((invoice) => invoice.payers.some((payer) => payer.address === address));
  }

  // Keeps the invoice on the screen while it is free. Otherwise picks a random free one.
  // skipped: invoices we already lost to someone else. null means none are left.
  function pickInvoice(invoices, publicIds, { keep = null, skipped = new Set(), random = Math.random } = {}) {
    const allowed = new Set(publicIds);
    const free = invoices.filter((invoice) => allowed.has(invoice.id) && !skipped.has(invoice.id) && isFree(invoice));
    return free.find((invoice) => invoice.id === keep) || free[Math.floor(random() * free.length)] || null;
  }

  const api = { allInvoiceIds, isFree, hasTested, pickInvoice };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TesterPick = api;
})(typeof window !== "undefined" ? window : globalThis);
