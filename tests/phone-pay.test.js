const fs = require("fs");
const path = require("path");
const vm = require("vm");
const request = require("supertest");
const app = require("../src/app");
const config = require("../public/tester-config");

// Runs the real scripts of phone-pay.html in a small stand-in page, with a stand-in network and Albedo.
const PUBLIC = path.join(__dirname, "../public");
const html = fs.readFileSync(path.join(PUBLIC, "phone-pay.html"), "utf8");
const scripts = [...html.matchAll(/<script src="\.\/([\w-]+\.js)/g)].map((match) => match[1]);
const ID = "PL-7K3M9QXA";
const ME = `G${"M".repeat(55)}`;
const OTHER = `G${"O".repeat(55)}`;
const HASH = "ab".repeat(32);
const settle = () => new Promise((resolve) => setTimeout(resolve, 15));
const unpaid = (changes = {}) => ({ id: ID, asset: config.xlmAssetId, due: 125000000n, paid: 0n, refunded: 0n, remaining: 125000000n, payers: [], ...changes });
const paidBy = (address) => unpaid({ paid: 125000000n, remaining: 0n, payers: [{ address, payments: 1 }] });

let now;
let invoice; // What the contract answers. An Error = Testnet does not answer.
let balance;
let albedo;
let storage;
let prepared;
let confirmed; // The payments that Testnet knows.
let getFreeXlm;
let usdc; // The wallet's USDC. null = not allowed yet.
let prepareAllow;
let sent;

async function open(search = `?invoice=${ID}`) {
  const elements = {};
  const get = (id) => {
    if (elements[id]) return elements[id];
    const tag = new RegExp(`<[^>]* id="${id}"[^>]*>([^<]*)`).exec(html);
    if (!tag) throw new Error(`phone-pay.html has no element "${id}"`);
    const listeners = [];
    elements[id] = {
      hidden: / hidden[ >]/.test(tag[0]), textContent: tag[1], disabled: false, href: "", classList: { toggle() {} }, scrollIntoView() {}, focus() {},
      addEventListener: (type, run) => listeners.push(run),
      // Gives back true when the browser would follow the link.
      click() { let follow = true; for (const run of listeners) run({ preventDefault() { follow = false; } }); return follow; },
    };
    return elements[id];
  };
  const on = {};
  const listen = (name, run) => { (on[name] = on[name] || []).push(run); };
  let tick;
  let lookForUsdc;
  // Short waits are skipped. A time limit (5 seconds or more) ends only when the test says so.
  const limits = new Map();
  const later = (run, ms) => { if (ms < 5000) return setTimeout(run, 0); limits.set(run, run); return run; };
  const FakeDate = class extends Date { static now() { return now; } };
  const window = {
    console: { error() {} }, setTimeout: later, clearTimeout: (timer) => { if (!limits.delete(timer)) clearTimeout(timer); }, setInterval: (run, ms) => { if (ms === 15000) lookForUsdc = run; else tick = run; }, clearInterval() {}, URLSearchParams, Date: FakeDate,
    location: { search }, navigator: { clipboard: { writeText: async (text) => { window.copied = text; } } }, sessionStorage: storage,
    document: { hidden: false, getElementById: get, addEventListener: listen }, addEventListener: listen, StellarSdk: {},
    fetch: async () => { throw new Error("nothing may be asked here"); },
  };
  window.window = window;
  vm.createContext(window);
  const contract = {
    send: jest.fn(async (payment, signed) => { sent.push(signed); usdc = 0n; return { hash: HASH, expiresAt: now + 300000 }; }),
    waitForResult: jest.fn(async () => {}),
    getInvoice: async () => { if (invoice instanceof Error) throw invoice; return invoice === "silence" ? new Promise(() => {}) : invoice; },
    preparePayment: jest.fn(async (wanted, address) => {
      prepared += 1;
      const number = prepared;
      return { transaction: { toXDR: () => `XDR${number}+${address}`, hash: () => Buffer.alloc(32, number), timeBounds: { maxTime: String(Math.floor(now / 1000) + 300) } }, amount: wanted.remaining, fee: 135000n };
    }),
  };
  for (const name of scripts) {
    vm.runInContext(fs.readFileSync(path.join(PUBLIC, name), "utf8"), window, { filename: name });
    if (name === "tester-stellar.js") window.TesterStellar.createStellar = () => ({ server: { getTransaction: async (hash) => ({ status: confirmed.includes(hash) ? "SUCCESS" : "NOT_FOUND" }) }, getBalance: async () => balance, getFreeXlm });
    if (name === "tester-usdc.js") window.TesterUsdc.createUsdc = () => ({ getBalance: async () => (usdc === "silence" ? new Promise(() => {}) : usdc), prepareAllow });
    if (name === "tester-contract.js") window.TesterContract.createContract = () => contract;
    if (name === "contract-albedo.js") window.ContractAlbedo = { createAlbedoWallet: () => ({ preload: async () => {}, ...albedo }) };
  }
  await settle();
  const click = async (id) => { const followed = get(id).click(); await settle(); return followed; };
  return {
    get, window, contract, click, timeIsUp: async () => { for (const run of [...limits.values()]) { limits.delete(run); run(); } await settle(); }, text: (id) => get(id).textContent, visible: (id) => !get(id).hidden,
    connect: () => click("albedoButton"), tick: async () => { tick(); await settle(); }, lookForUsdc: async () => { lookForUsdc(); await settle(); }, comeBack: async (name = "visibilitychange") => { for (const run of on[name]) run(); await settle(); },
  };
}

beforeEach(() => {
  now = Date.UTC(2026, 11, 31);
  invoice = unpaid();
  balance = 10n ** 11n;
  prepared = 0;
  confirmed = [];
  albedo = { connect: jest.fn(async () => ME), sign: jest.fn(async (xdr) => `signed ${xdr}`) };
  usdc = null;
  sent = [];
  let requests = 0;
  prepareAllow = jest.fn(async (address) => { requests += 1; const name = `ALLOW${requests} ${address}`; return { transaction: { toXDR: () => name, timeBounds: { maxTime: String(Math.floor(now / 1000) + 300) } } }; });
  getFreeXlm = jest.fn(async () => { balance = 10n ** 11n; });
  const values = {};
  storage = { values, getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = value; } };
});

describe("the page", () => {
  test("the short address opens it, with only the ID in the contract", async () => {
    const response = await request(app).get(`/qr?invoice=${ID}`);
    expect([response.status, response.headers.location]).toEqual([302, `/public/phone-pay.html?invoice=${ID}`]);
    expect((await request(app).get("/qr")).headers.location).toBe("/public/phone-pay.html");
    expect((await request(app).get("/qr?invoice=//evil.example&invoice=x")).headers.location).toBe("/public/phone-pay.html");
    expect((await request(app).get("/public/phone-pay.html")).status).toBe(200);
  });

  test("says that it is Testnet, warns about the recovery phrase, and never sends people to a laptop", () => {
    expect(html).toContain("Testnet, no real money");
    expect(html).toContain("Never share your recovery phrase or secret key with anyone.");
    expect(html).not.toMatch(/open this link on a laptop|student demo|phoneMessage|tester-phone\.js/i);
  });

  test("uses the same outside file as /pay, with its integrity hash", () => {
    const outside = (text) => text.match(/<script[^>]*src="https:[^>]*stellar-sdk[^>]*>/g);
    expect(outside(html)).toEqual(outside(fs.readFileSync(path.join(PUBLIC, "pay.html"), "utf8")));
    expect(html.match(/src="https:/g)).toHaveLength(1);
  });

  test("never asks our server anything, so it cannot show a name or an invoice number", () => {
    expect(fs.readFileSync(path.join(PUBLIC, "phone-pay.js"), "utf8")).not.toMatch(/fetch\(|\/api\/|pluglytics_token|localStorage/);
  });
});

describe("paying", () => {
  test("shows the amount, connects, and opens exactly our payment in Albedo in a new tab", async () => {
    const page = await open();
    expect([page.text("invoiceAmount"), page.visible("payFlow"), page.visible("payArea")]).toEqual(["12.5 test XLM", true, false]);
    page.get("albedoButton").click();
    expect(albedo.connect).toHaveBeenCalledTimes(1); // During the tap itself, or a phone blocks the window.
    await settle();
    expect([page.text("walletAddress"), page.text("payLink"), page.visible("payArea")]).toEqual([ME, "Pay 12.5 test XLM", true]);
    const address = new URL(page.get("payLink").href);
    expect(address.origin + address.pathname).toBe("https://albedo.link/web-stellar-handler");
    const link = new URLSearchParams(address.searchParams.get("sep0007link").split("?")[1]);
    expect(Object.fromEntries(link)).toEqual({ xdr: `XDR1+${ME}`, network_passphrase: "Test SDF Network ; September 2015", msg: `PlugLytics test invoice ${ID}` });
    expect(html).toMatch(/<a [^>]*id="payLink"[^>]*target="_blank" rel="noopener noreferrer"/);
    expect(page.visible("checkButton")).toBe(false);
    expect(await page.click("payLink")).toBe(true);
    expect([page.visible("checkButton"), page.visible("stepSuccess")]).toEqual([true, false]);
  });

  test("coming back to the tab checks right away, and shows the address, the feedback form and the payment", async () => {
    for (const event of ["visibilitychange", "focus", "pageshow"]) {
      invoice = unpaid();
      const page = await open();
      await page.connect();
      await page.click("payLink");
      expect(page.visible("stepSuccess")).toBe(false);
      invoice = paidBy(ME);
      confirmed = [Buffer.alloc(32, prepared).toString("hex")];
      await page.comeBack(event);
      expect([page.visible("stepSuccess"), page.visible("payFlow"), page.text("paidWallet")]).toEqual([true, false, ME]);
      expect(page.get("successLink").href).toBe(`https://stellar.expert/explorer/testnet/tx/${confirmed[0]}`);
      expect(page.visible("successLink")).toBe(true);
      await page.click("copyWalletButton");
      expect(page.window.copied).toBe(ME);
      Object.keys(storage.values).forEach((key) => delete storage.values[key]);
    }
    expect(html).toContain("Payment successful!");
    expect(html).toContain("https://forms.gle/kfyND5cQxQc4zpJ29");
  });

  test("it also finds the payment by itself, and with the Check my payment button", async () => {
    let page = await open();
    await page.connect();
    await page.click("payLink");
    await page.click("checkButton");
    expect(page.text("payMessage")).toContain("We do not see your payment yet");
    invoice = paidBy(ME);
    await page.click("checkButton");
    expect(page.visible("stepSuccess")).toBe(true);
    expect(page.visible("successLink")).toBe(false); // Paid, but not by a payment that we know. So no link.
    invoice = unpaid();
    page = await open();
    if (!page.visible("payArea")) await page.connect();
    await page.click("payLink");
    invoice = paidBy(ME);
    await page.tick();
    expect(page.visible("stepSuccess")).toBe(true);
  });

  test("a question that never got an answer, because the phone slept, does not block the next one", async () => {
    const waitForSilence = async () => {
      invoice = unpaid();
      Object.keys(storage.values).forEach((key) => delete storage.values[key]);
      const page = await open();
      await page.connect();
      await page.click("payLink");
      invoice = "silence";
      await page.tick();
      invoice = paidBy(ME);
      return page;
    };
    const back = await waitForSilence();
    await back.comeBack();
    expect(back.visible("stepSuccess")).toBe(true);
    const pressed = await waitForSilence();
    await pressed.click("checkButton");
    expect(pressed.visible("stepSuccess")).toBe(true);
    const waiting = await waitForSilence();
    await waiting.timeIsUp();
    await waiting.tick();
    expect(waiting.visible("stepSuccess")).toBe(true);
  });

  test("when Testnet is silent at the start, the student can try again", async () => {
    invoice = "silence";
    const page = await open();
    await page.timeIsUp();
    expect([page.text("pageMessage"), page.visible("retryButton")]).toEqual([expect.stringContaining("We cannot reach Stellar Testnet"), true]);
  });

  test("when the phone reloaded the page meanwhile, it still knows whose payment it was", async () => {
    const before = await open();
    await before.connect();
    await before.click("payLink");
    invoice = paidBy(ME);
    const after = await open();
    expect([after.visible("stepSuccess"), after.text("paidWallet")]).toEqual([true, ME]);
    storage.values.pluglytics_qr_payment = JSON.stringify({ id: "PL-OTHER222", address: ME, sent: [], opened: null });
    expect((await open()).visible("stepSuccess")).toBe(false); // Another invoice: nothing is taken over.
  });

  test("a payment is still their own after they changed the wallet", async () => {
    const page = await open();
    await page.connect();
    await page.click("payLink");
    albedo.connect.mockResolvedValueOnce(OTHER);
    await page.connect();
    expect([page.text("walletAddress"), page.visible("checkButton")]).toEqual([OTHER, false]);
    invoice = paidBy(ME);
    await page.click("payLink");
    await page.click("checkButton");
    expect([page.visible("stepSuccess"), page.text("paidWallet")]).toEqual([true, ME]);
  });

  test("a new wallet gets free test XLM first", async () => {
    balance = null;
    const page = await open();
    await page.connect();
    expect([page.visible("faucetButton"), page.visible("payArea"), page.text("payMessage")]).toEqual([true, false, "Do step 2 first."]);
    await page.click("faucetButton");
    expect(getFreeXlm).toHaveBeenCalledWith(ME);
    expect([page.visible("faucetButton"), page.visible("payArea")]).toEqual([false, true]);
    balance = 100n;
    getFreeXlm.mockRejectedValueOnce(new page.window.TesterMessages.TesterError("FAUCET_USED"));
    await page.connect();
    await page.click("faucetButton");
    expect(page.text("moneyMessage")).toContain("create a new account in Albedo");
  });

  test("a blocked, closed or refused Albedo window is explained", async () => {
    const page = await open();
    for (const [code, words] of [["POPUP_BLOCKED", "blocked the Albedo window"], ["WALLET_CLOSED", "closed the Albedo window"], ["WALLET_REFUSED", "refused the request in Albedo"], ["OTHER", "Albedo did not answer"]]) {
      albedo.connect.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      await page.connect();
      expect(page.text("walletMessage")).toContain(words);
      expect(page.visible("payArea")).toBe(false);
    }
  });
});

describe("an invoice in USDC", () => {
  const FIVE = 50000000n;
  const inUsdc = (changes = {}) => unpaid({ asset: config.usdcAssetId, due: FIVE, remaining: FIVE, ...changes });
  const paidUsdc = (address) => inUsdc({ paid: FIVE, remaining: 0n, payers: [{ address, payments: 1 }] });
  beforeEach(() => { invoice = inUsdc(); });

  test("all steps: allow USDC, get test USDC, then a new payment in USDC with the fee in XLM", async () => {
    const page = await open();
    expect([page.text("invoiceAmount"), page.visible("stepAllow"), page.visible("stepUsdc"), page.visible("moneyIntro")]).toEqual(["5 test USDC", true, true, true]);
    await page.connect();
    expect([page.visible("allowButton"), page.visible("payArea"), page.text("payMessage")]).toEqual([true, false, "First allow USDC, in step 3."]);
    page.get("allowButton").click();
    expect(albedo.sign).toHaveBeenCalledWith(`ALLOW1 ${ME}`, ME); // During the tap itself, or a phone blocks the window.
    await settle();
    expect(sent).toEqual([`signed ALLOW1 ${ME}`]);
    expect([page.visible("allowButton"), page.visible("usdcHelp"), page.text("usdcAddress"), page.text("payMessage")]).toEqual([false, true, ME, "First get free test USDC, in step 4."]);
    expect(page.contract.preparePayment).not.toHaveBeenCalled();
    await page.click("usdcButton");
    expect(page.text("usdcMessage")).toContain("We do not see enough test USDC yet. You need 5.");
    usdc = 200000000n;
    await page.comeBack(); // Back from the faucet's website.
    expect([page.visible("usdcHelp"), page.visible("payArea"), page.text("payLink")]).toEqual([false, true, "Pay 5 test USDC"]);
    expect(page.text("feeAmount")).toMatch(/test XLM$/);
    expect(await page.click("payLink")).toBe(true);
    invoice = paidUsdc(ME);
    await page.comeBack();
    expect(page.visible("stepSuccess")).toBe(true);
  });

  test("while the student waits, the page looks every 15 seconds, and goes on by itself", async () => {
    usdc = 0n;
    const page = await open();
    await page.connect();
    for (const words of ["up to 10 minutes", "do not need to ask the faucet again"]) expect(page.text("usdcMessage")).toContain(words);
    await page.lookForUsdc();
    expect([page.visible("usdcButton"), page.visible("payArea")]).toEqual([true, false]);
    usdc = "silence"; // This question gets lost. It does not stop the next ones.
    await page.lookForUsdc();
    usdc = 200000000n;
    await page.lookForUsdc();
    expect(page.visible("payArea")).toBe(false);
    await page.timeIsUp();
    await page.lookForUsdc();
    expect([page.visible("usdcHelp"), page.visible("payArea"), page.text("payLink")]).toEqual([false, true, "Pay 5 test USDC"]);
  });

  test("a wallet that has done the steps goes straight to paying", async () => {
    usdc = 200000000n;
    const page = await open();
    await page.connect();
    expect([page.visible("allowButton"), page.visible("usdcHelp"), page.visible("payArea")]).toEqual([false, false, true]);
    expect(prepareAllow).not.toHaveBeenCalled();
  });

  test("a wallet without XLM gets it first. 5 XLM is enough, and 1 after USDC is allowed", async () => {
    for (const [xlm, has, faucet] of [[null, null, true], [49999999n, null, true], [50000000n, null, false], [9999999n, 0n, true], [10000000n, 0n, false]]) {
      balance = xlm;
      usdc = has;
      const page = await open();
      await page.connect();
      expect([xlm, page.visible("faucetButton"), page.visible("allowButton")]).toEqual([xlm, faucet, has === null && !faucet]);
      Object.keys(storage.values).forEach((key) => delete storage.values[key]);
    }
  });

  test("a closed or refused window is explained, nothing is sent, and the button works again", async () => {
    const page = await open();
    await page.connect();
    for (const [code, words] of [["WALLET_CLOSED", "You closed the Albedo window"], ["WALLET_REFUSED", "You refused the request in Albedo"], ["POPUP_BLOCKED", "blocked the Albedo window"]]) {
      albedo.sign.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      await page.click("allowButton");
      expect(page.text("allowMessage")).toContain(words);
      expect([page.visible("allowButton"), page.get("allowButton").disabled, sent]).toEqual([true, false, []]);
    }
    await page.click("allowButton");
    expect(sent).toHaveLength(1);
  });

  test("another wallet starts with its own steps", async () => {
    usdc = 200000000n;
    const page = await open();
    await page.connect();
    expect(page.visible("payArea")).toBe(true);
    usdc = null;
    albedo.connect.mockResolvedValueOnce(OTHER);
    await page.connect();
    expect([page.visible("payArea"), page.visible("allowButton"), page.visible("usdcHelp")]).toEqual([false, true, false]);
    await page.click("allowButton");
    expect(albedo.sign).toHaveBeenLastCalledWith(`ALLOW1 ${OTHER}`, OTHER);
  });

  test("somebody else was faster: nothing can be paid anymore", async () => {
    usdc = 200000000n;
    const page = await open();
    await page.connect();
    await page.click("payLink");
    invoice = paidUsdc(OTHER);
    await page.comeBack();
    expect(page.text("pageMessage")).toContain("Somebody else already paid this invoice");
    expect(page.visible("payFlow")).toBe(false);
  });
});

test("an invoice in XLM shows no step for USDC, and never asks about USDC", async () => {
  const page = await open();
  await page.connect();
  expect([page.visible("stepAllow"), page.visible("stepUsdc"), page.visible("moneyIntro"), page.visible("payArea")]).toEqual([false, false, false, true]);
  expect(prepareAllow).not.toHaveBeenCalled();
});

describe("the 5 minutes", () => {
  test("while nobody taps, the payment is made again in time", async () => {
    const page = await open();
    await page.connect();
    const first = page.get("payLink").href;
    await page.tick();
    expect(page.get("payLink").href).toBe(first);
    now += 100000;
    await page.tick();
    expect(page.get("payLink").href).not.toBe(first);
    expect(await page.click("payLink")).toBe(true);
  });

  test("a payment that is too old is never opened. One more tap opens the new one", async () => {
    const page = await open();
    await page.connect();
    now += 130000;
    expect(await page.click("payLink")).toBe(false);
    expect(page.text("payMessage")).toContain("Please tap the pay button now");
    expect(page.visible("checkButton")).toBe(false);
    expect(await page.click("payLink")).toBe(true);
  });

  test("when the time is over, it says so and has a new payment ready", async () => {
    const page = await open();
    await page.connect();
    await page.click("payLink");
    const old = page.get("payLink").href;
    now += 305000;
    await page.tick();
    expect(page.get("payLink").href).toBe(old); // It may still arrive late.
    now += 10000;
    await page.tick();
    expect(page.text("payMessage")).toContain("The time is over");
    expect(page.get("payLink").href).not.toBe(old);
    expect(page.visible("checkButton")).toBe(false);
  });
});

test("after a reload, a payment that is too old is explained too", async () => {
  const before = await open();
  await before.connect();
  await before.click("payLink");
  expect((await open()).text("payMessage")).toContain("Approve the payment in the Albedo tab");
  now += 400000;
  const after = await open();
  expect([after.text("payMessage"), after.visible("payArea"), after.visible("checkButton")]).toEqual([expect.stringContaining("The time is over"), true, false]);
});

describe("never twice, and simple messages", () => {
  test("a paid invoice offers no way to pay", async () => {
    invoice = paidBy(OTHER);
    const page = await open();
    expect(page.text("pageMessage")).toContain("already paid. You do not need to pay it again.");
    expect([page.visible("payFlow"), page.visible("stepSuccess"), page.visible("retryButton")]).toEqual([false, false, false]);
    expect(page.contract.preparePayment).not.toHaveBeenCalled();
  });

  test("when somebody else was faster, it says so, and does not say that this person paid", async () => {
    const page = await open();
    await page.connect();
    await page.click("payLink");
    invoice = paidBy(OTHER);
    await page.comeBack();
    expect(page.text("pageMessage")).toContain("Somebody else already paid this invoice");
    expect([page.visible("payFlow"), page.visible("stepSuccess")]).toEqual([false, false]);
  });

  test("a paid invoice never gets a new payment, also when the old one is out of date", async () => {
    const page = await open();
    await page.connect();
    now += 130000;
    invoice = paidBy(ME);
    expect(await page.click("payLink")).toBe(false);
    expect(prepared).toBe(1);
    expect(page.visible("stepSuccess")).toBe(true);
  });

  test("an incomplete link, an unknown invoice and an unknown currency", async () => {
    const say = async (search) => { const page = await open(search); expect([page.visible("payFlow"), page.visible("invoiceInfo"), page.visible("retryButton")]).toEqual([false, false, false]); return page.text("pageMessage"); };
    expect(await say("")).toContain("This link is not complete");
    expect(await say("?invoice=%3Cscript%3E")).toContain("This link is not complete");
    invoice = null;
    expect(await say()).toContain("We cannot find this invoice");
    invoice = unpaid({ asset: "CUNKNOWN" });
    expect(await say()).toContain("a currency that this page does not know");
  });

  test("when Testnet does not answer, the student can try again", async () => {
    invoice = new Error("Failed to fetch");
    const page = await open();
    expect(page.text("pageMessage")).toContain("We cannot reach Stellar Testnet");
    invoice = unpaid();
    await page.click("retryButton");
    expect([page.visible("payFlow"), page.visible("retryButton")]).toEqual([true, false]);
  });

  test("not enough test XLM for the fee is explained with the right step", async () => {
    const page = await open();
    page.contract.preparePayment.mockRejectedValueOnce(new page.window.TesterMessages.TesterError("LOW_BALANCE"));
    await page.connect();
    expect(page.text("payMessage")).toContain("in step 2");
    expect([page.visible("faucetButton"), page.visible("priceButton"), page.visible("payArea")]).toEqual([true, true, false]);
    await page.click("priceButton");
    expect(page.visible("payArea")).toBe(true);
  });
});
