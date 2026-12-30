const { createAlbedoWallet } = require("../public/contract-albedo");
const { TESTNET, getFreeXlm } = require("../public/contract-wallet");

const ADDRESS = `G${"A".repeat(55)}`;
let opened;
let realOpen;
let album;
let loads;
let wallet;
beforeEach(() => {
  jest.useFakeTimers();
  opened = { closed: false };
  realOpen = jest.fn(() => opened);
  globalThis.open = realOpen;
  loads = 0;
  // Like the real module: it opens Albedo's window right away, then waits for the answer.
  album = {
    getAddress: jest.fn(async () => { globalThis.open("https://albedo.link/confirm"); return { address: ADDRESS }; }),
    signTransaction: jest.fn(async () => { globalThis.open("https://albedo.link/confirm"); return { signedTxXdr: "signed" }; }),
    getNetwork: jest.fn(),
  };
  wallet = createAlbedoWallet(async () => { loads += 1; return { AlbedoModule: function AlbedoModule() { return album; } }; });
});
afterEach(() => { jest.useRealTimers(); delete globalThis.open; });

test("asks Albedo to sign for Testnet, with the wallet that pays", async () => {
  expect(await wallet.connect()).toBe(ADDRESS);
  expect(await wallet.sign("transaction", ADDRESS)).toBe("signed");
  expect(album.signTransaction).toHaveBeenCalledWith("transaction", { address: ADDRESS, networkPassphrase: TESTNET });
});

test("signing opens one window, and never asks for the address or network again", async () => {
  await wallet.connect();
  realOpen.mockClear();
  await wallet.sign("transaction", ADDRESS);
  expect(realOpen).toHaveBeenCalledTimes(1);
  expect(album.getAddress).toHaveBeenCalledTimes(1);
  expect(album.getNetwork).not.toHaveBeenCalled();
});

test("after loading, the window opens during the tap itself, so a phone does not block it", async () => {
  await wallet.preload();
  const connecting = wallet.connect();
  expect(realOpen).toHaveBeenCalledTimes(1); // Already now, before anything was waited for.
  await connecting;
  const signing = wallet.sign("transaction", ADDRESS);
  expect(realOpen).toHaveBeenCalledTimes(2);
  await signing;
  expect(loads).toBe(1);
  expect(globalThis.open).toBe(realOpen); // Put back as it was.
});

test("a blocked window is explained, instead of waiting forever", async () => {
  realOpen.mockReturnValueOnce(null);
  await expect(wallet.connect()).rejects.toMatchObject({ code: "POPUP_BLOCKED", message: expect.stringContaining("Allow pop-ups") });
  // The kit wraps the error and keeps only its text.
  album.getAddress.mockImplementationOnce(async () => { try { globalThis.open("x"); } catch (error) { throw { code: -1, message: error.message }; } });
  realOpen.mockReturnValueOnce(null);
  await expect(wallet.connect()).rejects.toMatchObject({ code: "POPUP_BLOCKED" });
  expect(globalThis.open).toBe(realOpen);
  expect(await wallet.connect()).toBe(ADDRESS);
});

test("a closed window is noticed, instead of waiting forever", async () => {
  album.signTransaction.mockImplementationOnce(() => { globalThis.open("x"); return new Promise(() => {}); });
  const failed = expect(wallet.sign("transaction", ADDRESS)).rejects.toMatchObject({ code: "WALLET_CLOSED" });
  await jest.advanceTimersByTimeAsync(5000);
  opened.closed = true;
  await jest.advanceTimersByTimeAsync(2000);
  await failed;
  expect(jest.getTimerCount()).toBe(0);
});

test("an answer that arrives just after the window closed still counts", async () => {
  album.signTransaction.mockImplementationOnce(() => { globalThis.open("x"); opened.closed = true; return new Promise((resolve) => { setTimeout(() => resolve({ signedTxXdr: "signed" }), 900); }); });
  const signing = wallet.sign("transaction", ADDRESS);
  await jest.advanceTimersByTimeAsync(3000);
  expect(await signing).toBe("signed");
});

test("a refusal in Albedo is explained", async () => {
  album.signTransaction.mockImplementationOnce(async () => { globalThis.open("x"); throw { code: -4, message: "Action request was rejected by the user." }; });
  await expect(wallet.sign("transaction", ADDRESS)).rejects.toMatchObject({ code: "WALLET_REFUSED" });
  album.signTransaction.mockImplementationOnce(async () => ({}));
  await expect(wallet.sign("transaction", ADDRESS)).rejects.toMatchObject({ code: "WALLET_REFUSED" });
});

describe("free test XLM", () => {
  const answer = (status, text = "") => jest.fn(async () => ({ ok: status === 200, status, text: async () => text }));
  test("comes from the Testnet service, for this wallet", async () => {
    const ask = answer(200);
    await getFreeXlm(ADDRESS, ask);
    expect(ask).toHaveBeenCalledWith(`https://friendbot.stellar.org/?addr=${ADDRESS}`);
  });
  test("a wallet that already has money can continue", () => getFreeXlm(ADDRESS, answer(400, "account already funded")));
  test("says it clearly when the service does not work", async () => {
    for (const ask of [answer(429), answer(400, "bad address"), jest.fn(async () => { throw new Error("offline"); })]) await expect(getFreeXlm(ADDRESS, ask)).rejects.toMatchObject({ code: "FAUCET_BUSY" });
  });
});
