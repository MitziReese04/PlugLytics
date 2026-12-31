const { MESSAGES, TesterError, explain, walletError, contractError } = require("../public/tester-messages");

describe("tester messages", () => {
  test("every message says what to do next, without technical words", () => {
    for (const text of Object.values(MESSAGES)) {
      expect(text).toMatch(/click|check|open|reload|ask|tell|wait|try again|create/i);
      expect(text).not.toMatch(/undefined|null|exception|XDR|RPC|simulat|stroop|HostError/i);
    }
  });

  test("an unknown problem still gives a clear message", () => {
    for (const problem of [new Error("x is not a function"), "boom", null, undefined, {}]) expect(explain(problem)).toBe(MESSAGES.UNEXPECTED);
    expect(new TesterError("NOT_A_CODE").message).toBe(MESSAGES.UNEXPECTED);
  });

  test("internet problems are explained", () => {
    for (const text of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "timeout of 1000ms", "Network Error"]) {
      expect(explain(new Error(text))).toBe(MESSAGES.OFFLINE);
    }
  });

  test("refusing in the wallet is different from a broken wallet", () => {
    expect(walletError({ code: -4, message: "The user rejected this request." }).code).toBe("WALLET_REFUSED");
    expect(walletError("User declined access").code).toBe("WALLET_REFUSED");
    expect(walletError({ code: -1, message: "internal error" }).code).toBe("WALLET_ERROR");
    expect(walletError(undefined).code).toBe("WALLET_ERROR");
  });

  test("contract error numbers become messages", () => {
    const code = (number) => contractError(`HostError: Error(Contract, #${number})`).code;
    expect([6, 8, 9, 10].map(code)).toEqual(["INVOICE_NOT_FOUND", "ALREADY_PAID", "INVOICE_CHANGED", "LOW_BALANCE"]);
    const inUsdc = (number) => contractError(`HostError: Error(Contract, #${number})`, "USDC").code;
    expect([6, 8, 9, 10, 13].map(inUsdc)).toEqual(["INVOICE_NOT_FOUND", "ALREADY_PAID", "INVOICE_CHANGED", "USDC_LOW", "USDC_NOT_ALLOWED"]);
    expect(code(99)).toBe("NOT_SENT");
    expect(contractError(undefined).code).toBe("NOT_SENT");
  });
});
