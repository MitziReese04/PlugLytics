const { logError, hideSecrets } = require("../src/utils/logError");

const env = { CONTRACT_INVOICE_SECRET: "private-code-".padEnd(40, "x"), SANDBOX_MERCHANT_PUBLIC_KEY: "GPUBLICKEY" };

describe("the server's error log", () => {
  test("shows the real error, its code and its cause", () => {
    const write = jest.fn();
    const cause = Object.assign(new Error("require() of ES Module"), { code: "ERR_REQUIRE_ESM" });
    logError("GET /invoices", new Error("could not check", { cause }), { write, env });
    expect(write).toHaveBeenCalledTimes(1);
    const [text] = write.mock.calls[0];
    for (const part of ["GET /invoices", "could not check", "ERR_REQUIRE_ESM", "require() of ES Module"]) expect(text).toContain(part);
  });

  test("never shows a secret", () => {
    const stellarKey = `S${"A".repeat(55)}`;
    const text = hideSecrets(`${env.CONTRACT_INVOICE_SECRET} ${stellarKey} eyJhbGci.eyJpZCI6.abc https://me:pass@rpc.test/a?key=123 GPUBLICKEY`, env);
    for (const secret of [env.CONTRACT_INVOICE_SECRET, stellarKey, "eyJ", "me:pass", "123"]) expect(text).not.toContain(secret);
    expect(text).toContain("GPUBLICKEY");
  });

  test("also works for something that is not an Error", () => {
    const write = jest.fn();
    logError("Here", "only text", { write, env });
    logError("Here", undefined, { write, env });
    expect(write.mock.calls[0][0]).toContain("only text");
  });
});
