// Runs the real scripts of pay.html in a small stand-in page, with a stand-in network and wallets.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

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
    addEventListener: (type, run) => listeners.push(run), scrollIntoView: () => {},
    click() { for (const run of listeners) run({ preventDefault() {} }); },
  };
}

const storage = (values) => ({ values, getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = value; }, removeItem: (key) => { delete values[key]; } });

// invoices: PL- ID -> invoice in the contract. api: path -> answer of our server.
function openGuide({ page = "/public/student-pay.html", phone = false, invoices, api = {}, albedo, varial, getFreeXlm = async () => {}, balance = 10n ** 11n }) {
  const elements = {};
  const get = (id) => (elements[id] = elements[id] || element(id));
  const calls = { sent: [], asked: [] };
  let prepared = 0;
  const contract = {
    getInvoices: async (ids) => ids.filter((id) => invoices[id]).map((id) => invoices[id]),
    getInvoice: async (id) => invoices[id] || null,
    preparePayment: async (invoice, address) => {
      prepared += 1;
      const name = `transaction ${prepared} for ${invoice.id} by ${address}`;
      return { transaction: { toXDR: () => name, timeBounds: { maxTime: String(Math.floor(Date.now() / 1000) + 300) } }, amount: invoice.remaining, fee: 100000n };
    },
    send: async (payment, signed) => { calls.sent.push(signed); return { hash: "f".repeat(64), expiresAt: Date.now() + 1000 }; },
    waitForResult: async () => {},
  };
  const window = {
    console: { error: () => {} }, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, Date,
    location: { pathname: page, search: "" }, navigator: { userAgent: phone ? PHONE : "Mozilla/5.0 (Windows NT 10.0)", clipboard: { writeText: async (text) => { calls.copied = text; } } },
    localStorage: storage({ pluglytics_token: "first" }), sessionStorage: storage({}), document: { getElementById: get }, StellarSdk: {}, freighterApi: varial,
    fetch: async (url, options) => {
      calls.asked.push(`${options.method} ${url} ${options.headers.Authorization}`);
      const answer = api[url.replace("/api/v1", "")];
      const value = typeof answer === "function" ? answer() : answer;
      return { ok: !value.status, status: value.status || 200, json: async () => value };
    },
  };
  window.window = window;
  vm.createContext(window);
  for (const name of scripts) {
    vm.runInContext(fs.readFileSync(path.join(PUBLIC, name), "utf8"), window, { filename: name });
    if (name === "tester-stellar.js") window.TesterStellar.createStellar = () => ({ server: {}, getBalance: async () => balance, getFreeXlm });
    if (name === "tester-contract.js") window.TesterContract.createContract = () => contract;
    if (name === "contract-albedo.js") window.ContractAlbedo = { createAlbedoWallet: () => ({ preload: async () => {}, ...albedo }) };
  }
  return { get, calls, window, settle };
}

module.exports = { openGuide };
