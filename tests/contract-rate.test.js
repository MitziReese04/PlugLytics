const { contractAmount } = require("../src/contract/rate");
const { loadPaymentPolicy } = require("../src/paymentPolicy");
const { RateUnavailableError } = require("../src/stellarQuotes");

const policy = loadPaymentPolicy({});
const quote = (changes) => contractAmount({ balanceDue: 5, currency: "USD", asset: "USDC", policy, ...changes });

describe("fixed school rate", () => {
  test("1 USD is 1 USDC", () => {
    expect(quote()).toEqual({ amount: "5.0000000", rate: "1.0000000" });
    expect(quote({ balanceDue: 2226.5 }).amount).toBe("2226.5000000");
  });

  test("1 USD is 2.5 XLM", () => {
    expect(quote({ asset: "XLM" })).toEqual({ amount: "12.5000000", rate: "2.5000000" });
  });

  test("a rate changed in the settings is used for XLM, but USDC stays 1 to 1", () => {
    const custom = loadPaymentPolicy({ PAYMENT_MANUAL_RATE_USD_XLM: "4", PAYMENT_MANUAL_RATE_USD_USDC: "7" });
    expect(quote({ asset: "XLM", policy: custom }).amount).toBe("20.0000000");
    expect(quote({ policy: custom }).amount).toBe("5.0000000");
  });

  test("a currency without a rate is refused instead of guessed", () => {
    expect(() => quote({ currency: "PHP" })).toThrow(RateUnavailableError);
    expect(() => quote({ currency: "EUR", asset: "XLM" })).toThrow(RateUnavailableError);
  });
});
