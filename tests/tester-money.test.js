const { XLM, formatXlm, shortXlm, spendable, createStellar } = require("../public/tester-stellar");
const messages = require("../public/tester-messages");

const fakeSdk = (getAccountEntry) => ({ rpc: { Server: class { getAccountEntry(address) { return getAccountEntry(address); } } } });
const config = { rpcUrl: "https://rpc.example", friendbotUrl: "https://friendbot.example" };

describe("test XLM amounts", () => {
  test("are shown exactly, without extra zeros", () => {
    expect([50000000n, 0n, 1n, 12345678n, 99990000000n].map(formatXlm)).toEqual(["5", "0", "0.0000001", "1.2345678", "9,999"]);
  });

  test("fees are rounded up and balances down", () => {
    expect(shortXlm(222694347n, { up: true })).toBe("22.27");
    expect(shortXlm(222600001n, { up: true })).toBe("22.27");
    expect(shortXlm(222699999n)).toBe("22.26");
  });

  test("the locked part of a wallet is left out", () => {
    expect(spendable(10n * XLM, 0)).toBe(9n * XLM);
    expect(spendable(10n * XLM, 4)).toBe(7n * XLM);
    expect(spendable(XLM / 2n, 0)).toBe(0n);
  });
});

describe("wallet balance", () => {
  test("a wallet that is not on Testnet yet has no balance", async () => {
    const stellar = createStellar(fakeSdk(async () => { throw new Error("Account not found: G..."); }), config, messages);
    expect(await stellar.getBalance("G")).toBeNull();
  });

  test("a connection problem is not mistaken for an empty wallet", async () => {
    const stellar = createStellar(fakeSdk(async () => { throw new Error("Failed to fetch"); }), config, messages);
    await expect(stellar.getBalance("G")).rejects.toThrow("Failed to fetch");
  });
});

describe("free test XLM", () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const answer = (status, body) => { global.fetch = jest.fn(async () => ({ ok: status === 200, status, text: async () => body })); };
  const get = () => createStellar(fakeSdk(), config, messages).getFreeXlm("GABC");

  test("asks for the right wallet", async () => {
    answer(200, "{}");
    await get();
    expect(global.fetch).toHaveBeenCalledWith("https://friendbot.example/?addr=GABC");
  });

  test("explains when it was already used, or is busy", async () => {
    answer(400, "account already funded to starting balance");
    await expect(get()).rejects.toMatchObject({ code: "FAUCET_USED" });
    for (const status of [429, 500, 504]) {
      answer(status, "");
      await expect(get()).rejects.toMatchObject({ code: "FAUCET_BUSY" });
    }
  });
});
