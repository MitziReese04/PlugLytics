const { openGuide } = require("./helpers-guide");
const config = require("../public/tester-config");

const ME = `G${"M".repeat(55)}`;
const OTHER = `G${"O".repeat(55)}`;
const free = (id) => ({ id, due: 125000000n, paid: 0n, refunded: 0n, remaining: 125000000n, payers: [] });
const paidBy = (id, address) => ({ ...free(id), paid: 125000000n, remaining: 0n, payers: [{ address, payments: 1 }] });
const row = (id, contractInvoiceId, status = "registered", asset = "XLM") => ({ id, contract: { status, asset, contractInvoiceId } });
const list = (...data) => ({ data, meta: { contract: { enabled: true, available: true } } });

let invoices;
let mine; // What our server answers for the signed-in student.
let demo;
let albedo;
const api = () => ({ "/payments/invoices": () => mine, "/auth/me": () => ({ data: { demoStudent: demo.student } }), "/auth/demo-student": () => { mine = demo.next; return { data: { token: "second", testInvoice: demo.testInvoice } }; } });
const open = async (options = {}) => {
  const guide = openGuide({ invoices, api: api(), albedo, ...options });
  await guide.settle();
  return guide;
};
const connect = async (guide) => { guide.get("albedoButton").click(); await guide.settle(); };
const message = (guide) => guide.get("payMessage").textContent;

beforeEach(() => {
  invoices = { "PL-MINE0001": free("PL-MINE0001"), "PL-NEXT0002": free("PL-NEXT0002") };
  mine = list(row(1, "PL-MINE0001"));
  demo = { student: true, testInvoice: "ready", next: list(row(2, "PL-NEXT0002")) };
  albedo = { connect: jest.fn(async () => ME), sign: jest.fn(async (transaction) => `signed ${transaction}`) };
});

describe("what the guide shows", () => {
  test("on a phone, step 1 explains only Albedo", async () => {
    const { get } = await open({ phone: true });
    expect(get("installHeading").textContent).toBe("Create your Albedo wallet");
    expect([get("albedoPhoneInstall").hidden, get("albedoConnect").hidden]).toEqual([false, false]);
    expect([get("varialInstall").hidden, get("connectButton").hidden, get("albedoLaptopInstall").hidden, get("phoneMessage").hidden]).toEqual([true, true, true, true]);
    expect(get("steps").hidden).toBe(false);
  });

  test("on a laptop, the Varial steps stay and Albedo is the second choice", async () => {
    const { get } = await open();
    expect([get("varialInstall").hidden, get("connectButton").hidden, get("albedoLaptopInstall").hidden, get("albedoConnect").hidden]).toEqual([false, false, false, false]);
    expect(get("albedoPhoneInstall").hidden).toBe(true);
    expect(get("albedoButton").classList.contains("light")).toBe(true);
  });

  test("the Albedo steps for phones never mention Varial, a laptop or Test Net, and warn about the recovery phrase", () => {
    const html = require("fs").readFileSync(`${__dirname}/../public/pay.html`, "utf8");
    const start = html.indexOf('id="albedoPhoneInstall"');
    const steps = html.slice(start, html.indexOf('<div id="varialInstall"', start));
    expect(steps).not.toMatch(/varial|freighter|laptop|test ?net/i);
    expect(steps).toContain("Write your recovery phrase on paper. Do not show it to anyone.");
  });

  test("/pay stays as it was: no Albedo, and phones are asked to use a laptop", async () => {
    const publicId = config.publicInvoices[0];
    const { get, calls } = await open({ page: "/public/pay.html", phone: true, invoices: { [publicId]: free(publicId) } });
    for (const id of ["haveWallet", "albedoConnect", "albedoPhoneInstall", "albedoLaptopInstall", "studentSuccess"]) expect([id, get(id).hidden]).toEqual([id, true]);
    expect([get("phoneMessage").hidden, get("steps").hidden, get("varialInstall").hidden]).toEqual([false, true, false]);
    for (const id of ["heroText", "heroFree", "safetyWarning", "newWords"]) expect([id, get(id).hidden]).toEqual([id, true]);
    expect(get("invoiceNumber").textContent).toBe(publicId);
    expect(calls.asked).toEqual([]); // It never asks our server about a student.
  });
});

describe("paying the own invoice", () => {
  test("with Albedo: the student's invoice, then the wallet address with a copy button", async () => {
    const guide = await open({ phone: true });
    expect(guide.get("invoiceNumber").textContent).toBe("PL-MINE0001");
    expect(guide.get("invoiceForm").hidden).toBe(true);
    await connect(guide);
    guide.get("payButton").click();
    expect(albedo.sign).toHaveBeenCalledTimes(1); // During the tap itself, or a phone blocks the window.
    await guide.settle();
    expect(guide.calls.sent).toEqual([expect.stringContaining(`for PL-MINE0001 by ${ME}`)]);
    expect([guide.get("stepSuccess").hidden, guide.get("studentSuccess").hidden]).toEqual([false, false]);
    expect(guide.get("paidWallet").textContent).toBe(ME);
    guide.get("copyWalletButton").click();
    await guide.settle();
    expect(guide.calls.copied).toBe(ME);
  });

  test("with Varial on a laptop", async () => {
    const varial = {
      isConnected: async () => ({ isConnected: true }), requestAccess: async () => ({ address: ME }), getAddress: async () => ({ address: ME }),
      getNetworkDetails: async () => ({ networkPassphrase: config.networkPassphrase }), signTransaction: async (transaction) => ({ signedTxXdr: `varial ${transaction}` }),
      WatchWalletChanges: function Watch() { this.watch = () => {}; },
    };
    const guide = await open({ varial });
    guide.get("connectButton").click();
    await guide.settle();
    guide.get("payButton").click();
    await guide.settle();
    expect(guide.calls.sent).toEqual([expect.stringMatching(/^varial .*PL-MINE0001/)]);
    expect(albedo.sign).not.toHaveBeenCalled();
  });

  test("the invoice that was clicked in the dashboard is used. Without a click, one in XLM", async () => {
    const { findPayable } = require("../public/tester-student");
    const rows = [row(1, "PL-A", "registered", "USDC"), row(2, "PL-B"), row(3, "PL-C"), { id: 4, contract: { status: "not_registered" } }, { id: 5 }];
    expect(findPayable(rows, "3").id).toBe(3);
    expect(findPayable(rows, "1").id).toBe(1);
    for (const clicked of [null, "4", "99"]) expect(findPayable(rows, clicked).id).toBe(2);
    expect(findPayable([rows[0]], null)).toBeNull();
  });

  test("the free test XLM button works for the Albedo wallet, and its problems name Albedo", async () => {
    const getFreeXlm = jest.fn(async () => {});
    const guide = await open({ balance: null, getFreeXlm });
    await connect(guide);
    expect(guide.get("faucetButton").hidden).toBe(false);
    guide.get("faucetButton").click();
    await guide.settle();
    expect(getFreeXlm).toHaveBeenCalledWith(ME);
    getFreeXlm.mockRejectedValue(new guide.window.TesterMessages.TesterError("FAUCET_USED"));
    guide.get("faucetButton").click();
    await guide.settle();
    expect(guide.get("moneyMessage").textContent).toContain("create a new account in Albedo");
  });

  test("a blocked, closed or refused Albedo window is explained, and nothing is sent", async () => {
    const guide = await open();
    for (const [code, words] of [["POPUP_BLOCKED", "blocked the Albedo window"], ["WALLET_CLOSED", "closed the Albedo window"], ["WALLET_REFUSED", "refused the request in Albedo"], ["WALLET_ERROR", "Albedo did not answer"]]) {
      albedo.connect.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      await connect(guide);
      expect(guide.get("walletMessage").textContent).toContain(words);
    }
    await connect(guide);
    albedo.sign.mockRejectedValueOnce(Object.assign(new Error("no"), { code: "WALLET_CLOSED" }));
    guide.get("payButton").click();
    await guide.settle();
    expect(message(guide)).toContain("closed the Albedo window");
    expect(guide.calls.sent).toEqual([]);
  });

  test("an old price is checked again before Albedo opens", async () => {
    const guide = await open();
    await connect(guide);
    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(now + 70000);
    guide.get("payButton").click();
    clock.mockRestore();
    await guide.settle();
    expect(albedo.sign).not.toHaveBeenCalled();
    expect(message(guide)).toContain("Please click the pay button now");
  });
});

describe("someone else pays the same invoice first", () => {
  const loseWhileSigning = () => albedo.sign.mockImplementationOnce(async (transaction) => { invoices["PL-MINE0001"] = paidBy("PL-MINE0001", OTHER); return `signed ${transaction}`; });

  test("nothing is sent, and the visitor gets another demo student who can pay", async () => {
    const guide = await open();
    await connect(guide);
    loseWhileSigning();
    guide.get("payButton").click();
    await guide.settle();
    expect(guide.calls.sent).toEqual([]);
    expect(message(guide)).toContain("we gave you another demo student. No money was taken.");
    expect(guide.get("invoiceNumber").textContent).toBe("PL-NEXT0002");
    expect(guide.window.localStorage.values.pluglytics_token).toBe("second");
    guide.get("payButton").click();
    await guide.settle();
    expect(guide.calls.sent).toEqual([expect.stringContaining("PL-NEXT0002")]);
  });

  test("when none are left, it says so kindly and keeps the account", async () => {
    demo = { student: true, testInvoice: "none_left", next: mine };
    const guide = await open();
    await connect(guide);
    loseWhileSigning();
    guide.get("payButton").click();
    await guide.settle();
    expect(message(guide)).toBe("All test invoices are used. Thank you! Please message the PlugLytics team.");
    expect(guide.window.localStorage.values.pluglytics_token).toBe("first");
    expect(guide.calls.sent).toEqual([]);
  });

  test("a person with an own account is never moved to a demo student", async () => {
    demo.student = false;
    const guide = await open();
    await connect(guide);
    loseWhileSigning();
    guide.get("payButton").click();
    await guide.settle();
    expect(message(guide)).toContain("already paid");
    expect(guide.calls.asked.join()).not.toContain("demo-student");
    expect(guide.window.localStorage.values.pluglytics_token).toBe("first");
  });

  test("an invoice that this wallet paid itself is a thank you, not a new account", async () => {
    invoices["PL-MINE0001"] = paidBy("PL-MINE0001", ME);
    mine = list(row(1, "PL-MINE0001", "paid"));
    const guide = await open();
    await connect(guide);
    expect(message(guide)).toBe("You already paid this invoice. Thank you!");
    expect(guide.calls.asked.join()).not.toContain("demo-student");
  });
});

test("without a sign-in, or when the contract cannot be checked, it says what to do", async () => {
  mine = { status: 401 };
  expect(message(await open())).toContain("Please sign in first");
  mine = { ...list(row(1, "PL-MINE0001")), meta: { contract: { enabled: true, available: false } } };
  expect(message(await open())).toContain("could not check your invoice");
  mine = list();
  expect(message(await open())).toContain("no invoice to pay here");
});
