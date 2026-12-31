const fs = require("fs");
const path = require("path");
const request = require("supertest");
const { isPublicAddress, paymentLink, phonePageLink, albedoLink, qrSvg, createPhoneWallet } = require("../public/contract-phone");
const { TESTNET, MESSAGES } = require("../public/contract-wallet");
const { walletConnectProjectId } = require("../src/contract/config");

const ADDRESS = `G${"A".repeat(55)}`;
const PROJECT = "0123456789abcdef".repeat(2);

describe("the payment link (SEP-7)", () => {
  test("holds exactly the prepared payment, for Testnet", () => {
    const link = paymentLink({ transaction: "AAAA+/8=", contractInvoiceId: "PL-7K3M9QXA" });
    expect(link).toMatch(/^web\+stellar:tx\?xdr=AAAA%2B%2F8%3D&/);
    const values = new URLSearchParams(link.split("?")[1]);
    expect(Object.fromEntries(values)).toEqual({ xdr: "AAAA+/8=", network_passphrase: TESTNET, msg: "PlugLytics test invoice PL-7K3M9QXA" });
  });

  test("a payment of the real size fits in a QR code that is always black on white", async () => {
    const svg = await qrSvg(paymentLink({ transaction: "A".repeat(1300), contractInvoiceId: "PL-7K3M9QXA" }), "code");
    expect(svg).toContain('fill="#fff"');
    expect(svg).toContain('fill="#000"');
    const squares = Number(/viewBox="0 0 (\d+)/.exec(svg)[1]);
    expect(squares).toBeLessThanOrEqual(150);
    expect(Number(/width="(\d+)"/.exec(svg)[1])).toBe(squares * 4); // Whole pixels, or readers fail.
  });

  test("Albedo gets the whole link, unchanged, and without the value that it refuses", () => {
    const link = paymentLink({ transaction: "AAAA+/8=", contractInvoiceId: "PL-7K3M9QXA" });
    const address = new URL(albedoLink(link));
    expect(address.origin + address.pathname).toBe("https://albedo.link/web-stellar-handler");
    expect([...address.searchParams]).toEqual([["sep0007link", link]]);
    expect(link).toContain("network_passphrase=Test%20SDF%20Network");
    expect(address.href).not.toContain("wallet_redirect");
  });

  test("the short QR code holds only our page and the ID in the contract, and is much smaller", async () => {
    const link = phonePageLink("https://www.pluglytics.xyz", "PL-7K3M9QXA");
    expect(link).toBe("https://www.pluglytics.xyz/qr?invoice=PL-7K3M9QXA");
    const svg = await qrSvg(link, "code");
    const squares = Number(/viewBox="0 0 (\d+)/.exec(svg)[1]);
    expect(squares).toBeLessThanOrEqual(45);
    expect(Number(/width="(\d+)"/.exec(svg)[1]) % squares).toBe(0);
  });

  test("only a public address is accepted, never a secret key", () => {
    expect(isPublicAddress(ADDRESS)).toBe(true);
    for (const wrong of ["", `S${"A".repeat(55)}`, ADDRESS.slice(1), `${ADDRESS}A`, ADDRESS.toLowerCase()]) expect(isPublicAddress(wrong)).toBe(false);
  });
});

describe("connecting a phone (WalletConnect)", () => {
  let session;
  let client;
  let init;
  let codes;
  let wallet;
  const onCode = async (code) => { codes.push(code); };
  beforeEach(() => {
    global.location = { origin: "https://www.pluglytics.xyz" };
    codes = [];
    session = { topic: "t1", namespaces: { stellar: { accounts: [`stellar:testnet:${ADDRESS}`] } } };
    client = {
      connect: jest.fn(async () => ({ uri: "wc:abc@2?relay-protocol=irn&symKey=1", approval: async () => session })),
      request: jest.fn(async () => ({ signedXDR: "signed" })), disconnect: jest.fn(async () => {}),
    };
    init = jest.fn(async () => client);
    wallet = createPhoneWallet({ projectId: PROJECT, load: async () => ({ init }) });
  });
  afterEach(() => { delete global.location; });

  test("shows a code, then connects and signs on Testnet only", async () => {
    expect(await wallet.connect({ onCode })).toBe(ADDRESS);
    expect(codes).toEqual([{ uri: "wc:abc@2?relay-protocol=irn&symKey=1", link: "freighterwallet://wc?uri=wc%3Aabc%402%3Frelay-protocol%3Dirn%26symKey%3D1" }, null]);
    expect(client.connect.mock.calls[0][0].requiredNamespaces.stellar).toEqual({ methods: ["stellar_signXDR"], chains: ["stellar:testnet"], events: [] });
    expect(init.mock.calls[0][0]).toMatchObject({ projectId: PROJECT, telemetryEnabled: false });
    expect(await wallet.sign("payment", ADDRESS)).toBe("signed");
    expect(client.request).toHaveBeenCalledWith({ topic: "t1", chainId: "stellar:testnet", request: { method: "stellar_signXDR", params: { xdr: "payment" } } });
  });

  test("refuses a phone that is not on Testnet, or another account", async () => {
    await wallet.connect({ onCode });
    await expect(wallet.sign("payment", `G${"B".repeat(55)}`)).rejects.toMatchObject({ code: "WALLET_CHANGED" });
    session = { topic: "t2", namespaces: { stellar: { accounts: [`stellar:pubnet:${ADDRESS}`] } } };
    await expect(wallet.connect({ onCode })).rejects.toMatchObject({ code: "WRONG_NETWORK" });
    expect(client.request).not.toHaveBeenCalled();
  });

  test("connecting again, or closing, ends the old connection", async () => {
    await wallet.connect({ onCode });
    await wallet.connect({ onCode });
    expect(client.disconnect).toHaveBeenCalledTimes(1);
    await wallet.disconnect();
    expect(client.disconnect).toHaveBeenCalledTimes(2);
    await expect(wallet.sign("payment", ADDRESS)).rejects.toMatchObject({ code: "WALLET_CHANGED" });
    expect(init).toHaveBeenCalledTimes(1);
  });

  test.each([
    [{ code: 5000, message: "User rejected." }, "WALLET_REFUSED"],
    [new Error("Proposal expired"), "PHONE_NO_ANSWER"],
    [new Error("socket hang up"), "PHONE_ERROR"],
  ])("explains %j, and hides the code", async (problem, code) => {
    client.connect.mockImplementationOnce(async () => ({ uri: "wc:x", approval: async () => { throw problem; } }));
    await expect(wallet.connect({ onCode })).rejects.toMatchObject({ code, message: MESSAGES[code] });
    expect(codes.at(-1)).toBeNull();
  });

  test("stops waiting when WalletConnect never answers", async () => {
    client.connect.mockImplementationOnce(() => new Promise(() => {}));
    wallet = createPhoneWallet({ projectId: PROJECT, load: async () => ({ init }), limitMs: 20 });
    await expect(wallet.connect({ onCode })).rejects.toMatchObject({ code: "PHONE_ERROR" });
  });
});

describe("WalletConnect's file", () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const NOTICE = "Portions © 2025 Reown, Inc. All Rights Reserved.";

  // Loading the whole app (with the Stellar SDK) can take more than Jest's default 5 seconds on a busy computer.
  // HEAD checks that each file is served without downloading the 785 KB script, which sometimes reset the connection on Windows.
  test("is served with its license and the licenses of the packages in it", async () => {
    const app = require("../src/app");
    for (const file of ["walletconnect.js", "LICENSE.md", "OTHER-LICENSES.txt"]) expect((await request(app).head(`/public/vendor/walletconnect/${file}`)).status).toBe(200);
    expect(read("public/contract-phone.js")).toContain("./vendor/walletconnect/walletconnect.js");
    expect(read("public/vendor/walletconnect/LICENSE.md")).toContain("WALLETCONNECT COMMUNITY LICENSE AGREEMENT");
  }, 30000);

  test("keeps the copyright notice in the file, the README and the Pay panel", () => {
    for (const file of ["public/vendor/walletconnect/walletconnect.js", "README.md", "public/dashboard.html"]) expect(read(file)).toContain(NOTICE);
  });

  test("does not contain the helper with a known security problem, or run text as code", () => {
    const code = read("public/vendor/walletconnect/walletconnect.js");
    expect(code).not.toContain("node_modules/es-toolkit");
    expect(code).not.toMatch(/new Function\(|[^\w.]eval\(/);
  });
});

describe("turning WalletConnect on", () => {
  test("needs the setting to be true", () => {
    for (const off of [undefined, "", "false", "1", "yes"]) expect(walletConnectProjectId({ WALLETCONNECT_ENABLED: off, WALLETCONNECT_PROJECT_ID: PROJECT })).toBeNull();
  });

  test("needs a real project ID", () => {
    expect(walletConnectProjectId({ WALLETCONNECT_ENABLED: "true", WALLETCONNECT_PROJECT_ID: PROJECT })).toBe(PROJECT);
    for (const wrong of [undefined, "", "abc", `${PROJECT}0`, `${PROJECT.slice(2)}";`]) expect(walletConnectProjectId({ WALLETCONNECT_ENABLED: "true", WALLETCONNECT_PROJECT_ID: wrong })).toBeNull();
  });

  test("only then the dashboard may contact the relay, and no other page may", async () => {
    const policy = async (id, page, enabled = "true") => {
      process.env.WALLETCONNECT_ENABLED = enabled;
      process.env.WALLETCONNECT_PROJECT_ID = id;
      let app;
      jest.isolateModules(() => { app = require("../src/app"); });
      delete process.env.WALLETCONNECT_PROJECT_ID;
      delete process.env.WALLETCONNECT_ENABLED;
      return (await request(app).get(`/public/${page}`)).headers["content-security-policy"];
    };
    expect(await policy(PROJECT, "dashboard.html")).toContain("connect-src 'self' https://friendbot.stellar.org wss://relay.walletconnect.org wss://relay.walletconnect.com");
    expect(await policy(PROJECT, "index.html")).not.toContain("walletconnect");
    expect(await policy("", "dashboard.html")).not.toContain("walletconnect");
    expect(await policy(PROJECT, "dashboard.html", "false")).not.toContain("walletconnect");
  });
});
