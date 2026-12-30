const fs = require("fs");
const path = require("path");
const request = require("supertest");
const sdk = require("../node_modules/@stellar/stellar-sdk/dist/stellar-sdk.min.js"); // The file for browsers, because Jest cannot load the other one.
const app = require("../src/app");
const config = require("../public/tester-config");
const walletList = require("../public/tester-wallet-list");
const { openGuide } = require("./helpers-guide");

const { TESTNET, PUBLIC } = sdk.Networks;
const keys = sdk.Keypair.random(); // Made for this test only, and never used on a network.
const ME = keys.publicKey();
const OTHER = sdk.Keypair.random();
const INVOICE = "PL-MINE0001";
const free = { id: INVOICE, due: 125000000n, paid: 0n, refunded: 0n, remaining: 125000000n, payers: [] };
const api = {
  "/payments/invoices": { data: [{ id: 1, contract: { status: "registered", asset: "XLM", contractInvoiceId: INVOICE } }], meta: { contract: { enabled: true, available: true } } },
  "/auth/me": { data: { demoStudent: true } },
};

// A payment to our contract, as the page prepares it.
const payment = (address, amount = 125000000n) => new sdk.TransactionBuilder(new sdk.Account(address, "1"), { fee: "100", networkPassphrase: TESTNET })
  .addOperation(new sdk.Contract(config.contractId).call("pay", sdk.nativeToScVal(address, { type: "address" }), sdk.nativeToScVal(amount, { type: "i128" })))
  .setTimeout(300).build().toXDR();
const signWith = (xdr, network, key = keys) => {
  const transaction = sdk.TransactionBuilder.fromXDR(xdr, network);
  transaction.sign(key);
  return transaction.toXDR();
};

let hana;
beforeEach(() => {
  hana = { getPublicKey: jest.fn(async () => ME), signTransaction: jest.fn(async ({ xdr, networkPassphrase }) => signWith(xdr, networkPassphrase)) };
});
const open = async (options = {}) => {
  const guide = openGuide({ invoices: { [INVOICE]: free }, api, albedo: {}, sdk, transactionFor: payment, walletsOn: ["hana"], hana, ...options });
  await guide.settle();
  return guide;
};
const click = async (guide, id) => { guide.get(id).click(); await guide.settle(); };
const connect = async (guide) => { await click(guide, "moreWalletsButton"); await click(guide, "hanaButton"); };
const said = (guide, id = "walletMessage") => guide.get(id).textContent;

describe("the wallet list", () => {
  test("Hana is off until a real Testnet payment was made with it", () => {
    expect(walletList.map(({ id, on }) => [id, on])).toEqual([["hana", false]]);
  });

  test.each(walletList)("$name is complete: in our kit file, with an own icon and a safe link", async ({ id, module, name, icon, website }) => {
    const { window } = await open();
    expect(new window.StellarWallets[module]().productId).toBe(id);
    expect(name).toBeTruthy();
    expect(icon).toMatch(/^\.\/vendor\/[\w-]+\.png$/);
    expect((await request(app).get(`/public/${icon.slice(2)}`)).status).toBe(200);
    expect(website).toMatch(/^https:\/\//);
  });

  test("WalletConnect, and wallets we left out, are not in the kit file", async () => {
    const { window } = await open();
    expect(Object.keys(window.StellarWallets).sort()).toEqual(["AlbedoModule", "HanaModule", "StellarWalletsKit", "VarialModule"]);
  });
});

describe("the More wallets button", () => {
  test("is hidden while every wallet is off", async () => {
    for (const phone of [false, true]) expect((await open({ walletsOn: [], phone })).get("moreWallets").hidden).toBe(true);
  });

  test("on a laptop, opens and closes the list", async () => {
    const guide = await open();
    expect([guide.get("moreWallets").hidden, guide.get("moreWalletsList").hidden]).toEqual([false, true]);
    await click(guide, "moreWalletsButton");
    expect([guide.get("moreWalletsList").hidden, guide.get("moreWalletsButton")["aria-expanded"]]).toEqual([false, "true"]);
    expect(said(guide, "hanaButton")).toBe("Connect with Hana");
    await click(guide, "moreWalletsButton");
    expect([guide.get("moreWalletsList").hidden, guide.get("moreWalletsButton")["aria-expanded"]]).toEqual([true, "false"]);
  });

  test("on a phone, shows only when the wallet is in that browser", async () => {
    expect((await open({ phone: true, hana: undefined })).get("moreWallets").hidden).toBe(true);
    expect((await open({ phone: true })).get("moreWallets").hidden).toBe(false);
  });

  test("/pay never shows it, and never loads these wallets", async () => {
    const id = config.publicInvoices[0];
    const varial = { isConnected: jest.fn() };
    const guide = await open({ page: "/public/pay.html", invoices: { [id]: { ...free, id } }, varial });
    expect(guide.get("moreWallets").hidden).toBe(true);
    expect(guide.elements.hanaButton).toBeUndefined();
    expect(guide.window.freighterApi).toBe(varial); // Varial still works as before there.
  });

  test("the page and its files do not need new security rules", () => {
    const code = ["tester-kit.js", "tester-wallet-list.js"].map((name) => fs.readFileSync(path.join(__dirname, "../public", name), "utf8")).join();
    expect(code).not.toMatch(/fetch\(|innerHTML|eval\(/);
  });
});

describe("Hana is not installed", () => {
  test("shows the official website and how to stay safe, and connects nothing", async () => {
    const guide = await open({ hana: undefined });
    await connect(guide);
    expect(guide.get("walletMissing").hidden).toBe(false);
    expect(guide.get("walletMissingLink").href).toBe("https://www.hanawallet.io/");
    expect(guide.get("walletInfo").hidden).toBe(true);
    const html = fs.readFileSync(path.join(__dirname, "../public/pay.html"), "utf8");
    const box = html.slice(html.indexOf('id="walletMissing"'), html.indexOf('id="walletInfo"')).replace(/<[^>]+>/g, "");
    expect(box).toContain("Make a new wallet just for this test");
    expect(box).toContain("Never share it with anyone.");
  });
});

describe("paying with Hana", () => {
  test("asks for Testnet, and sends the signed payment", async () => {
    const guide = await open();
    await connect(guide);
    expect(said(guide)).toBe("Connected with Hana.");
    expect(said(guide, "walletAddress")).toBe(ME);
    await click(guide, "payButton");
    expect(hana.signTransaction).toHaveBeenCalledWith(expect.objectContaining({ accountToSign: ME, networkPassphrase: TESTNET }));
    expect(guide.calls.sent).toHaveLength(1);
    expect(guide.get("stepSuccess").hidden).toBe(false);
  });

  test.each([
    ["signed for Mainnet", (xdr) => signWith(xdr, PUBLIC)],
    ["signed by another account", (xdr) => signWith(xdr, TESTNET, OTHER)],
    ["a different payment", () => signWith(payment(ME, 1n), TESTNET)],
    ["not signed at all", (xdr) => xdr],
    ["not a payment", () => "nonsense"],
  ])("%s: nothing is sent", async (name, answer) => {
    hana.signTransaction.mockImplementation(async ({ xdr }) => answer(xdr));
    const guide = await open();
    await connect(guide);
    await click(guide, "payButton");
    expect(guide.calls.sent).toEqual([]);
    expect(said(guide, "payMessage")).toMatch(/did not sign this payment for Testnet.*No money was taken/);
  });

  test("a changed account is noticed before Hana is asked to sign", async () => {
    const guide = await open();
    await connect(guide);
    hana.getPublicKey.mockResolvedValue(OTHER.publicKey());
    await click(guide, "payButton");
    expect(hana.signTransaction).not.toHaveBeenCalled();
    expect(guide.calls.sent).toEqual([]);
    expect(said(guide)).toContain("switched to a different account");
    expect(said(guide, "walletAddress")).toBe(OTHER.publicKey());
  });

  test("refusing and other problems are explained, without naming another wallet", async () => {
    const guide = await open();
    for (const [problem, words] of [["User rejected the request", "closed or refused"], ["User canceled", "closed or refused"], ["Something else", "did not answer correctly"]]) {
      hana.getPublicKey.mockRejectedValueOnce(new Error(problem));
      await connect(guide);
      expect(said(guide)).toContain(words);
      expect(said(guide)).not.toMatch(/varial|freighter|albedo/i);
    }
    await connect(guide);
    hana.signTransaction.mockRejectedValueOnce(new Error("User rejected the request"));
    await click(guide, "payButton");
    expect(guide.calls.sent).toEqual([]);
    expect(said(guide, "payMessage")).toContain("closed or refused");
  });

  test("free test XLM that was already used does not name another wallet", async () => {
    const guide = await open({ balance: null, getFreeXlm: async () => { throw new guide.window.TesterMessages.TesterError("FAUCET_USED"); } });
    await connect(guide);
    await click(guide, "faucetButton");
    expect(said(guide, "moneyMessage")).toMatch(/already got its free test XLM.*in your wallet/);
    expect(said(guide, "moneyMessage")).not.toMatch(/varial|freighter|albedo/i);
  });
});

describe("Varial goes through the kit in the student guide", () => {
  let varial;
  const connectVarial = (guide) => click(guide, "connectButton");
  beforeEach(() => {
    varial = {
      isConnected: jest.fn(async () => ({ isConnected: true })), requestAccess: jest.fn(async () => ({ address: ME })), getAddress: jest.fn(async () => ({ address: ME })),
      getNetworkDetails: jest.fn(async () => ({ networkPassphrase: TESTNET })), signTransaction: jest.fn(async (xdr) => ({ signedTxXdr: signWith(xdr, TESTNET) })),
      WatchWalletChanges: function Watch() { this.watch = (tell) => { varial.change = tell; }; },
    };
  });

  test("connects with the same words, checks again, and pays", async () => {
    const guide = await open({ varial });
    expect(guide.window.freighterApi).not.toBe(varial);
    await connectVarial(guide);
    expect(said(guide)).toBe("Connected, and on Testnet.");
    await click(guide, "payButton");
    expect(varial.getNetworkDetails).toHaveBeenCalledTimes(2);
    expect(varial.signTransaction).toHaveBeenCalledWith(expect.any(String), { address: ME, networkPassphrase: TESTNET });
    expect(guide.calls.sent).toHaveLength(1);
  });

  test("the wrong network, a missing wallet and a refusal keep their messages", async () => {
    const guide = await open({ varial });
    varial.getNetworkDetails.mockResolvedValueOnce({ networkPassphrase: PUBLIC });
    await connectVarial(guide);
    expect(said(guide)).toContain("Your wallet is not on Testnet");
    varial.isConnected.mockResolvedValueOnce({ isConnected: false });
    await connectVarial(guide);
    expect(said(guide)).toContain("cannot find the Varial (Freighter) wallet");
    varial.requestAccess.mockResolvedValueOnce({ error: { code: -4, message: "The user rejected this request." } });
    await connectVarial(guide);
    expect(said(guide)).toContain("closed or refused");
    await connectVarial(guide);
    varial.getNetworkDetails.mockResolvedValueOnce({ networkPassphrase: PUBLIC });
    await click(guide, "payButton");
    expect(varial.signTransaction).not.toHaveBeenCalled();
    expect(said(guide, "payMessage")).toContain("Your wallet is not on Testnet");
  });

  test("a change in Varial is ignored after the student connects Hana", async () => {
    const guide = await open({ varial });
    await connectVarial(guide);
    hana.getPublicKey.mockResolvedValue(OTHER.publicKey());
    await connect(guide);
    varial.change({ networkPassphrase: PUBLIC, address: ME });
    expect(said(guide, "walletAddress")).toBe(OTHER.publicKey());
    expect(said(guide)).toBe("Connected with Hana.");
  });

  test("when the kit file does not load, it says what to do", async () => {
    const guide = await open({ varial, kitMissing: true });
    await connectVarial(guide);
    expect(said(guide)).toContain("A part of this page did not load");
  });
});
