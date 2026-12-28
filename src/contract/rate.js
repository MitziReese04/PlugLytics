// The fixed school rate for contract invoices. It is saved in the contract when the admin
// registers the invoice, and never changes after that.
const { toAssetAmount } = require("../pricing");
const { getQuote } = require("../stellarQuotes");

const ONE_TO_ONE = "1.0000000";

// 1 USD = 1 USDC. Other rates come from the same settings as memo payments (1 USD = 2.5 XLM).
// Throws RateUnavailableError when there is no rate, for example for PHP to USDC.
function contractAmount({ balanceDue, currency, asset, policy }) {
  const rate = currency === "USD" && asset === "USDC"
    ? ONE_TO_ONE
    : getQuote({ environment: "sandbox", asset, invoiceCurrency: currency, policy }).quotedRate;
  return { amount: toAssetAmount(balanceDue, rate), rate };
}

module.exports = { contractAmount };
