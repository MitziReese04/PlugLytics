const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");
const { createWallet, TESTNET } = require("../public/contract-wallet");

const ADDRESS = `G${"A".repeat(55)}`;
let kit;
let wallet;
beforeEach(() => {
  kit = {
    init: jest.fn(), authModal: jest.fn(async () => ({ address: ADDRESS })), fetchAddress: jest.fn(async () => ({ address: ADDRESS })),
    getNetwork: jest.fn(async () => ({ networkPassphrase: TESTNET })), signTransaction: jest.fn(async () => ({ signedTxXdr: "signed" })),
  };
  wallet = createWallet(async () => ({ StellarWalletsKit: kit, VarialModule: class {} }));
});

describe("wallet connection", () => {
  test("connects and signs on Testnet only", async () => {
    expect(await wallet.connect()).toBe(ADDRESS);
    expect(await wallet.sign("transaction", ADDRESS)).toBe("signed");
    expect(kit.signTransaction).toHaveBeenCalledWith("transaction", { address: ADDRESS, networkPassphrase: TESTNET });
    expect(kit.init).toHaveBeenCalledTimes(1);
  });

  test("the wrong network is refused when connecting, and again before signing", async () => {
    const wrong = async () => ({ networkPassphrase: "Public Global Stellar Network ; September 2015" });
    kit.getNetwork.mockImplementationOnce(wrong);
    await expect(wallet.connect()).rejects.toMatchObject({ code: "WRONG_NETWORK" });
    await wallet.connect();
    kit.getNetwork.mockImplementationOnce(wrong);
    await expect(wallet.sign("transaction", ADDRESS)).rejects.toMatchObject({ code: "WRONG_NETWORK" });
    expect(kit.signTransaction).not.toHaveBeenCalled();
  });

  test("a changed account is never asked to sign", async () => {
    await wallet.connect();
    kit.fetchAddress.mockImplementationOnce(async () => ({ address: `G${"B".repeat(55)}` }));
    await expect(wallet.sign("transaction", ADDRESS)).rejects.toMatchObject({ code: "WALLET_CHANGED" });
    expect(kit.signTransaction).not.toHaveBeenCalled();
  });

  test.each([
    [{ code: -1, message: "The user closed the modal." }, "WALLET_CLOSED"],
    [{ code: -4, message: "The user rejected this request." }, "WALLET_REFUSED"],
    [new Error("Varial is not connected"), "NO_WALLET"],
    [undefined, "WALLET_ERROR"],
  ])("explains %j", async (problem, code) => {
    kit.authModal.mockImplementationOnce(async () => { throw problem; });
    await expect(wallet.connect()).rejects.toMatchObject({ code, message: expect.stringMatching(/\.$/) });
  });
});

describe("wallet kit file", () => {
  test("is served by our own website, with its icon", async () => {
    for (const file of ["stellar-wallets-kit.js", "varial.png", "albedo-LICENSE.txt"]) expect((await request(app).get(`/public/vendor/${file}`)).status).toBe(200);
  });

  test("needs nothing that our security rules block", () => {
    const code = fs.readFileSync(path.join(__dirname, "../public/vendor/stellar-wallets-kit.js"), "utf8");
    expect(code).not.toMatch(/\beval\(|new Function\(/);
    expect(code).toContain("StellarWallets");
    expect(code).toContain("AlbedoModule");
  });
});
