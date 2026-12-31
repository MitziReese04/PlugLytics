const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createStart, MESSAGES } = require("../public/tester-start");
const { openGuide } = require("./helpers-guide");

const read = (name) => fs.readFileSync(path.join(__dirname, "../public", name), "utf8");
const PHONE = "Mozilla/5.0 (Linux; Android 14) Mobile";
const LAPTOP = "Mozilla/5.0 (Windows NT 10.0)";
const storage = (values = {}) => ({ values, getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = value; }, removeItem: (key) => { delete values[key]; } });
const invoices = (status, asset = "XLM", available = true) => ({ data: [{ id: 1, contract: { status: "not_registered" } }, { id: 2, contract: { status, asset } }], meta: { contract: { available } } });

let answers; // path -> body, a number (an error status), or an Error (no internet).
let asked;
let signIn;
let tab;
const ask = async (url, { method, headers }) => {
  const name = url.replace("/api/v1", "");
  asked.push(`${method} ${name} ${headers.Authorization || "-"}`);
  const answer = answers[name];
  if (answer instanceof Error) throw answer;
  if (typeof answer === "number") return { ok: false, status: answer, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => answer };
};
const start = () => createStart({ ask, signIn, tab }).start();

beforeEach(() => {
  asked = [];
  signIn = storage();
  tab = storage({ pluglytics_pay_invoice: "9" });
  answers = { "/auth/demo-student": { data: { token: "new", testInvoice: "ready" } }, "/auth/me": { data: { demoStudent: true } }, "/payments/invoices": invoices("registered") };
});

describe("starting", () => {
  test("signs in like the Student button, and opens the guide directly", async () => {
    expect(await start()).toBe("./student-pay.html");
    expect(asked).toEqual(["POST /auth/demo-student -"]);
    expect([signIn.values, tab.values]).toEqual([{ pluglytics_token: "new" }, {}]);
  });

  test("somebody who comes back before paying keeps the same student and invoice", async () => {
    signIn = storage({ pluglytics_token: "mine" });
    expect(await start()).toBe("./student-pay.html");
    expect(asked).toEqual(["GET /auth/me Bearer mine", "GET /payments/invoices Bearer mine"]);
    expect(signIn.values.pluglytics_token).toBe("mine");
  });

  test.each([
    ["the sign-in has ended", () => { answers["/auth/me"] = 401; }],
    ["it is another account, not a demo student", () => { answers["/auth/me"] = { data: { demoStudent: false } }; }],
    ["the invoice is already paid", () => { answers["/payments/invoices"] = invoices("paid"); }],
    ["the only unpaid invoice is in USDC", () => { answers["/payments/invoices"] = invoices("registered", "USDC"); }],
  ])("%s: gets a new demo student", async (name, prepare) => {
    signIn = storage({ pluglytics_token: "old" });
    prepare();
    await start();
    expect(signIn.values.pluglytics_token).toBe("new");
  });

  test.each([
    ["none are left", { data: { token: "x", testInvoice: "none_left" } }, "NONE_LEFT"],
    ["the contract does not answer", { data: { token: "x", testInvoice: "unknown" } }, "CANNOT_CHECK"],
    ["there are no demo students", 503, "CANNOT_CHECK"],
    ["too many tries", 429, "TOO_MANY"],
    ["no internet", new TypeError("Failed to fetch"), "OFFLINE"],
  ])("%s: says so, and saves nothing", async (name, answer, code) => {
    answers["/auth/demo-student"] = answer;
    await expect(start()).rejects.toMatchObject({ code, message: MESSAGES[code] });
    expect(signIn.values).toEqual({});
  });

  test("while the contract does not answer, nobody loses their student", async () => {
    signIn = storage({ pluglytics_token: "mine" });
    answers["/payments/invoices"] = invoices("registered", "XLM", false);
    await expect(start()).rejects.toMatchObject({ code: "CANNOT_CHECK" });
    expect([asked.join().includes("POST"), signIn.values.pluglytics_token]).toEqual([false, "mine"]);
  });
});

describe("the button on pay.html", () => {
  const html = read("pay.html");
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  function open({ userAgent = PHONE, search = "", pathname = "/public/pay.html" } = {}) {
    const elements = {};
    const get = (id) => {
      const tag = new RegExp(`<[^>]* id="${id}"[^>]*>`).exec(html)[0];
      elements[id] = elements[id] || { hidden: / hidden[ >]/.test(tag), textContent: "", disabled: false, addEventListener(type, run) { this.click = run; } };
      return elements[id];
    };
    const on = {};
    const window = { fetch: ask, localStorage: signIn, sessionStorage: tab, URLSearchParams, navigator: { userAgent }, location: { pathname, search, href: "" }, document: { getElementById: get }, addEventListener: (name, run) => { on[name] = run; } };
    window.window = window;
    vm.createContext(window);
    for (const name of ["tester-phone.js", "tester-start.js"]) vm.runInContext(read(name), window);
    return { get, window, on };
  }

  test("opens the guide, and a second tap does not take another student", async () => {
    const { get, window, on } = open();
    expect([get("phoneMessage").hidden, get("privateLinkNote").hidden]).toEqual([false, true]);
    get("startButton").click();
    get("startButton").click();
    await settle();
    get("startButton").click();
    await settle();
    expect(window.location.href).toBe("./student-pay.html");
    expect(asked).toHaveLength(1);
    on.pageshow(); // Back from the guide.
    expect([get("startButton").disabled, get("startButton").textContent]).toEqual([false, "Start the test payment"]);
  });

  test("a private link says that this will be a sample invoice", () => {
    expect(open({ search: "?invoice=PL-7K3M9QXA" }).get("privateLinkNote").hidden).toBe(false);
  });

  test("a problem is shown on the same page, and the button works again", async () => {
    answers["/auth/demo-student"] = { data: { token: "x", testInvoice: "none_left" } };
    const { get, window } = open();
    get("startButton").click();
    await settle();
    expect([get("startMessage").hidden, get("startMessage").textContent, get("startButton").disabled, window.location.href]).toEqual([false, MESSAGES.NONE_LEFT, false, ""]);
  });

  test("a laptop and the guide do not get the welcome", () => {
    for (const options of [{ userAgent: LAPTOP }, { pathname: "/public/student-pay.html" }]) {
      const { get } = open(options);
      expect([get("phoneMessage").hidden, get("steps").hidden, get("newWords").hidden]).toEqual([true, false, false]);
    }
  });
});

describe("the guide on a phone", () => {
  const ID = "PL-MINE0001";
  const contractInvoices = { [ID]: { id: ID, due: 125000000n, paid: 0n, refunded: 0n, remaining: 125000000n, payers: [] } };
  const list = { data: [{ id: 1, contract: { status: "registered", asset: "XLM", contractInvoiceId: ID } }], meta: { contract: { available: true } } };

  test("the wallet steps come before the new words", async () => {
    const guide = openGuide({ phone: true, invoices: contractInvoices, api: { "/payments/invoices": list } });
    await guide.settle();
    expect(guide.get("steps").moved).toEqual([guide.get("newWords")]);
    expect([guide.get("heroText").hidden, guide.get("safetyWarning").hidden, guide.get("startAgainLink").hidden]).toEqual([true, false, true]);
  });

  test("a reload keeps the same student and invoice", async () => {
    for (let visit = 0; visit < 2; visit += 1) {
      const guide = openGuide({ phone: true, invoices: contractInvoices, api: { "/payments/invoices": list } });
      await guide.settle();
      expect(guide.get("invoiceNumber").textContent).toBe(ID);
      expect(guide.calls.asked).toEqual(["GET /api/v1/payments/invoices Bearer first"]);
    }
  });

  test("an ended sign-in leads to the start page, not to the dashboard", async () => {
    const guide = openGuide({ phone: true, invoices: {}, api: { "/payments/invoices": { status: 401 } } });
    await guide.settle();
    expect(guide.get("payMessage").textContent).toContain("Go to the start page");
    expect(guide.get("payMessage").textContent).not.toMatch(/dashboard/i);
    expect(guide.get("startAgainLink").hidden).toBe(false);
    const laptop = openGuide({ invoices: {}, api: { "/payments/invoices": { status: 401 } } });
    await laptop.settle();
    expect([laptop.get("startAgainLink").hidden, laptop.get("payMessage").textContent]).toEqual([true, expect.stringContaining("Open the dashboard")]);
  });
});
