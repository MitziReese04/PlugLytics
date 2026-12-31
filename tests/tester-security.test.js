const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");
const config = require("../public/tester-config");
const deployed = require("../contracts/tuition/testnet.json");

async function rule(url, name) {
  const { headers } = await request(app).get(url);
  const part = headers["content-security-policy"].split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name} `));
  return part && part.split(" ").slice(1);
}

describe("tester page security rules", () => {
  test("the tester page may contact only our site, Testnet, its history and the free XLM service", async () => {
    expect(await rule("/public/pay.html", "connect-src")).toEqual([
      "'self'", "https://soroban-testnet.stellar.org", "https://horizon-testnet.stellar.org", "https://friendbot.stellar.org",
    ]);
  });

  test("the other rules are the same as on the other pages", async () => {
    for (const name of ["default-src", "script-src", "frame-ancestors", "object-src"]) {
      expect(await rule("/public/pay.html", name)).toEqual(await rule("/public/index.html", name));
    }
  });

  test("other pages may not contact Stellar", async () => { // The dashboard: see dashboard-security.test.js.
    for (const url of ["/public/index.html", "/public/curriculum.html"]) expect(await rule(url, "connect-src")).toBeUndefined();
  });
});

describe("tester page settings", () => {
  test("use Testnet, and the contract we deployed", () => {
    expect(config.networkPassphrase).toBe("Test SDF Network ; September 2015");
    expect(config.contractId).toBe(deployed.contractId);
    expect(config.xlmAssetId).toBe(deployed.assets.XLM);
    expect(config.usdcAssetId).toBe(deployed.assets.USDC);
    expect(config.usdcIssuer).toBe(require("../src/contract/config").USDC_ISSUER);
    expect(config.treasury).toBe(deployed.treasury);
    for (const name of ["rpcUrl", "horizonUrl", "friendbotUrl", "explorerUrl"]) expect(config[name]).toMatch(/testnet|friendbot\.stellar\.org/);
  });

  const own = deployed.publicInvoices.map(({ id }) => id);
  const moved = config.publicInvoices.filter((id) => !own.includes(id));

  test("17 unpaid private invoices were moved to the public link. The paid one and the team's stayed", () => {
    expect(moved).toHaveLength(17);
    expect(config.testerInvoices).toHaveLength(1);
    expect(config.teamInvoices).toHaveLength(2);
    expect([...moved, ...config.testerInvoices, ...config.teamInvoices].sort()).toEqual(deployed.sampleInvoices.map(({ id }) => id).sort());
  });

  test("30 other invoices for the public link, all registered on Testnet", () => {
    expect(own).toHaveLength(30);
    expect(config.publicInvoices).toEqual([...own, ...moved]);
    expect(deployed.publicInvoices.every(({ hash }) => /^[0-9a-f]{64}$/.test(hash))).toBe(true);
    expect(new Set([...config.publicInvoices, ...config.testerInvoices, ...config.teamInvoices]).size).toBe(50);
  });

  test("leave out our own test wallets, and every wallet is a valid public address", () => {
    expect(config.notPeople).toEqual(expect.arrayContaining([deployed.admin, deployed.treasury, deployed.student]));
    expect(config).not.toHaveProperty("teamWallets"); // The team list is private (see .gitignore).
    expect(new Set(config.notPeople).size).toBe(config.notPeople.length);
    for (const wallet of config.notPeople) expect(wallet).toMatch(/^G[A-Z2-7]{55}$/);
  });
});
