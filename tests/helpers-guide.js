// Runs the real scripts of pay.html in a small stand-in page, with a stand-in network and wallets.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const config = require("../public/tester-config");

const PUBLIC = path.join(__dirname, "../public");
const html = fs.readFileSync(path.join(PUBLIC, "pay.html"), "utf8");
const scripts = [...html.matchAll(/<script src="\.\/(tester-[\w-]+\.js|contract-[\w-]+\.js)/g)].map((match) => match[1]).filter((name) => name !== "tester-results.js");
const PHONE = "Mozilla/5.0 (Linux; Android 14) Mobile";
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function element(id) {
  const tag = new RegExp(`<[^>]* id="${id}"[^>]*>`).exec(html);
  if (!tag) throw new Error(`pay.html has no element "${id}"`);
  const classes = new Set();
  const listeners = [];
  return {
    id, hidden: / hidden[ >]/.test(tag[0]), textContent: "", value: "", disabled: false, listeners,
    classList: { add: (name) => classes.add(name), toggle: () => {}, contains: (name) => classes.has(name) },
    addEventListener: (type, run) => listeners.push(run), scrollIntoView: () => {}, children: [], after(...items) { this.moved = items; }, append(...items) { this.children.push(...items); }, setAttribute(name, value) { this[name] = value; },
    click() { for (const run of listeners) run({ preventDefault() {} }); },
  };
}

const storage = (values) => ({ values, getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = value; }, removeItem: (key) => { delete values[key]; } });

// The real wallet kit of our website. Only Varial is a stand-in, because its extension is not here.
const kitCode = fs.readFileSync(path.join(PUBLIC, "vendor/stellar-wallets-kit.js"), "utf8");
function loadKit(window, varial) {
  vm.runInContext(kitCode, window, { filename: "stellar-wallets-kit.js" });
  const orFail = async (answer) => { const value = await answer; if (value.error) throw value.error; return value; };
  window.StellarWallets.VarialModule = class {
    productId = "varial";
    isAvailable = async () => (await varial.isConnected()).isConnected;
    getAddress = (options) => orFail(options && options.skipRequestAccess ? varial.getAddress() : varial.requestAccess());
    getNetwork = () => orFail(varial.getNetworkDetails());
    signTransaction = (...options) => orFail(varial.signTransaction(...options));
  };
}

// walletsOn: the "More wallets" that are switched on. hana: the object that Hana's extension adds to a page.
// clicked: the invoice that was clicked in the dashboard.
// usdc: what the wallet has in USDC. { balance, prepareAllow }. null = USDC is not allowed yet.
// invoices: PL- ID -> invoice in the contract. In XLM, unless it says something else. api: path -> answer of our server.
function openGuide({ page = "/public/student-pay.html", phone = false, invoices, api = {}, albedo, varial, hana, walletsOn = [], sdk = {}, transactionFor, kitMissing = false, getFreeXlm = async () => {}, balance = 10n ** 11n, usdc = { balance: null }, clicked = null }) {
  const elements = {};
  // An element that a script makes. It can be found by its ID, like in a browser.
  const create = () => new Proxy(element("steps"), { set(target, name, value) { target[name] = value; if (name === "id") elements[value] = target; return true; } });
  const get = (id) => (elements[id] = elements[id] || element(id));
  const calls = { sent: [], asked: [] };
  let prepared = 0;
  const on = {};
  const listen = (name, run) => { on[name] = run; };
  // Waits of our page never keep the tests running.
  const timers = {}; // How often (ms) -> what runs. A test can start it with every().
  const later = (run, ms) => { const timer = setTimeout(run, ms); if (ms > 5000) timer.unref(); return timer; };
  const inXlm = (invoice) => invoice && { asset: config.xlmAssetId, ...invoice };
  const wallet = { xlm: balance, usdc };
  const contract = {
    getInvoices: async (ids) => ids.filter((id) => invoices[id]).map((id) => inXlm(invoices[id])),
    getInvoice: async (id) => inXlm(invoices[id]) || null,
    preparePayment: async (invoice, address) => {
      prepared += 1;
      const name = `transaction ${prepared} for ${invoice.id} by ${address}`;
      return { transaction: { toXDR: () => (transactionFor ? transactionFor(address) : name), timeBounds: { maxTime: String(Math.floor(Date.now() / 1000) + 300) } }, amount: invoice.remaining, fee: 100000n };
    },
    send: async (payment, signed) => { calls.sent.push(signed); if (wallet.usdc.onSend) await wallet.usdc.onSend(signed); return { hash: "f".repeat(64), expiresAt: Date.now() + 1000 }; },
    waitForResult: async () => {},
  };
  const window = {
    console: { error: () => {} }, setTimeout: later, clearTimeout, setInterval: (run, ms) => { timers[ms] = run; return setInterval(run, ms).unref(); }, clearInterval, URLSearchParams, Date, TextEncoder, TextDecoder, URL, crypto: globalThis.crypto, addEventListener: listen, removeEventListener: () => {}, postMessage: () => {},
    location: { pathname: page, search: "" }, navigator: { userAgent: phone ? PHONE : "Mozilla/5.0 (Windows NT 10.0)", clipboard: { writeText: async (text) => { calls.copied = text; } } },
    localStorage: storage({ pluglytics_token: "first" }), sessionStorage: storage(clicked ? { pluglytics_pay_invoice: clicked } : {}), document: { hidden: false, addEventListener: listen, getElementById: get, createElement: () => create(), documentElement: { style: { setProperty: () => {} } }, querySelector: () => ({ tagName: "STYLE", dataset: {}, sheet: { cssRules: [], insertRule: () => {} } }) }, StellarSdk: sdk, freighterApi: varial, hanaWallet: hana && { stellar: hana },
    fetch: async (url, options) => {
      calls.asked.push(`${options.method} ${url} ${options.headers.Authorization}`);
      const answer = api[url.replace("/api/v1", "")];
      const value = typeof answer === "function" ? answer() : answer;
      return { ok: !value.status, status: value.status || 200, json: async () => value };
    },
  };
  window.window = window;
  vm.createContext(window);
  if (!kitMissing) loadKit(window, varial);
  else window.document.head = { appendChild: (script) => setTimeout(() => { script.remove = () => {}; script.onerror(); }, 0) };
  for (const name of scripts) {
    vm.runInContext(fs.readFileSync(path.join(PUBLIC, name), "utf8"), window, { filename: name });
    if (name === "tester-wallet-list.js") for (const wallet of window.TesterWalletList) wallet.on = walletsOn.includes(wallet.id);
    if (name === "tester-stellar.js") window.TesterStellar.createStellar = () => ({ server: {}, getBalance: async () => wallet.xlm, getFreeXlm });
    if (name === "tester-usdc.js") window.TesterUsdc.createUsdc = () => ({ getBalance: async (address) => (typeof wallet.usdc.balance === "function" ? wallet.usdc.balance(address) : wallet.usdc.balance), prepareAllow: wallet.usdc.prepareAllow });
    if (name === "tester-contract.js") window.TesterContract.createContract = () => contract;
    if (name === "contract-albedo.js") window.ContractAlbedo = { createAlbedoWallet: () => ({ preload: async () => {}, ...albedo }) };
  }
  return { get, elements, calls, window, settle, wallet, every: async (ms) => { timers[ms](); await settle(); }, comeBack: async () => { on.visibilitychange(); await settle(); } };
}

module.exports = { openGuide };
