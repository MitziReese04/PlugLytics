const { openGuide } = require("./helpers-guide");
const config = require("../public/tester-config");

// The student guide with an invoice in USDC: allow USDC, get free test USDC, then pay.
const ME = `G${"M".repeat(55)}`;
const OTHER = `G${"O".repeat(55)}`;
const FIVE = 50000000n;
const inUsdc = (changes = {}) => ({ id: "PL-USDC0001", asset: config.usdcAssetId, due: FIVE, paid: 0n, refunded: 0n, remaining: FIVE, payers: [], ...changes });
const paidBy = (address) => inUsdc({ paid: FIVE, remaining: 0n, payers: [{ address, payments: 1 }] });
const row = (id, contractInvoiceId, asset) => ({ id, contract: { status: "registered", asset, contractInvoiceId } });

let invoices;
let albedo;
let usdc;
let requests;

// The guide after a click on "Pay with Stellar" at the invoice in USDC.
async function open(options = {}) {
  const mine = { data: [row(1, "PL-USDC0001", "USDC"), row(2, "PL-XLM00002", "XLM")], meta: { contract: { enabled: true, available: true } } };
  const guide = openGuide({ invoices, albedo, usdc, api: { "/payments/invoices": () => mine, "/auth/me": () => ({ data: { demoStudent: true } }) }, clicked: "1", ...options });
  await guide.settle();
  return guide;
}
const click = async (guide, id) => { guide.get(id).click(); await guide.settle(); };
const connect = (guide) => click(guide, "albedoButton");
const text = (guide, id) => guide.get(id).textContent;
const visible = (guide, ...ids) => ids.map((id) => !guide.get(id).hidden);

beforeEach(() => {
  invoices = { "PL-USDC0001": inUsdc(), "PL-XLM00002": { ...inUsdc({ id: "PL-XLM00002" }), asset: config.xlmAssetId } };
  albedo = { connect: jest.fn(async () => ME), sign: jest.fn(async (transaction) => `signed ${transaction}`) };
  requests = 0;
  usdc = {
    balance: null,
    prepareAllow: jest.fn(async (address) => { requests += 1; const name = `allow ${requests} by ${address}`; return { transaction: { toXDR: () => name, timeBounds: { maxTime: String(Math.floor(Date.now() / 1000) + 300) } } }; }),
    onSend: async (signed) => { if (/allow/.test(signed)) usdc.balance = 0n; },
  };
});

describe("an invoice in USDC", () => {
  test.each([["a laptop", false], ["a phone", true]])("on %s: allow USDC, get test USDC, then a new payment", async (device, phone) => {
    const guide = await open({ phone });
    expect([text(guide, "invoiceAmount"), ...visible(guide, "stepAllow", "stepUsdc")]).toEqual(["5 test USDC", true, true]);
    expect(text(guide, "moneyIntro")).toContain("only a little test XLM");
    await connect(guide);
    expect(visible(guide, "allowButton", "usdcHelp", "payArea")).toEqual([true, false, false]);
    expect(text(guide, "payMessage")).toContain("First allow USDC");
    guide.get("allowButton").click();
    expect(albedo.sign).toHaveBeenCalledWith(`allow 1 by ${ME}`, ME); // During the tap itself, or a phone blocks the window.
    await guide.settle();
    expect(guide.calls.sent).toEqual([`signed allow 1 by ${ME}`]);
    expect(visible(guide, "allowButton", "usdcHelp", "payArea")).toEqual([false, true, false]);
    await click(guide, "copyUsdcButton");
    expect(guide.calls.copied).toBe(ME);
    usdc.balance = 200000000n;
    await click(guide, "usdcButton");
    expect(visible(guide, "usdcHelp", "payArea")).toEqual([false, true]);
    expect([text(guide, "payButton"), text(guide, "feeAmount")]).toEqual(["Pay 5 test USDC", expect.stringMatching(/test XLM$/)]);
    await click(guide, "payButton");
    // The first payment that was ever prepared: made after USDC was allowed.
    expect(guide.calls.sent[1]).toBe(`signed transaction 1 for PL-USDC0001 by ${ME}`);
    expect(visible(guide, "stepSuccess", "stepAllow", "stepUsdc")).toEqual([true, true, true]);
  });

  test("Varial asks for its network and account first, then the page sends the request", async () => {
    const varial = {
      isConnected: async () => ({ isConnected: true }), requestAccess: async () => ({ address: ME }), getAddress: jest.fn(async () => ({ address: ME })),
      getNetworkDetails: jest.fn(async () => ({ networkPassphrase: config.networkPassphrase })), signTransaction: async (transaction) => ({ signedTxXdr: `varial ${transaction}` }),
      WatchWalletChanges: function Watch() { this.watch = () => {}; },
    };
    const guide = await open({ varial });
    await click(guide, "connectButton");
    await click(guide, "allowButton");
    expect(guide.calls.sent).toEqual([`varial allow 1 by ${ME}`]);
    varial.getAddress.mockResolvedValue({ address: OTHER });
    usdc.balance = null;
    await click(guide, "connectButton");
    const other = await open({ varial });
    await click(other, "connectButton");
    await click(other, "allowButton"); // The wallet switched to another account meanwhile.
    expect(other.calls.sent).toEqual([]);
    expect(text(other, "walletAddress")).toBe(OTHER);
    expect(text(other, "allowMessage")).toContain("switched to a different account");
    await click(other, "allowButton");
    expect(other.calls.sent[0]).toMatch(new RegExp(`by ${OTHER}$`));
  });

  test("a closed or refused window sends nothing, and the button works again", async () => {
    const guide = await open();
    await connect(guide);
    for (const [code, words] of [["WALLET_CLOSED", "closed the Albedo window"], ["WALLET_REFUSED", "refused the request in Albedo"]]) {
      albedo.sign.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      await click(guide, "allowButton");
      expect(text(guide, "allowMessage")).toContain(words);
      expect([guide.get("allowButton").hidden, guide.get("allowButton").disabled, guide.calls.sent]).toEqual([false, false, []]);
    }
    await click(guide, "allowButton");
    expect(guide.calls.sent).toHaveLength(1);
  });

  test("a request that is too old is never opened. One more tap opens the new one", async () => {
    const guide = await open();
    await connect(guide);
    const clock = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 200000);
    await click(guide, "allowButton");
    expect(albedo.sign).not.toHaveBeenCalled();
    expect(text(guide, "allowMessage")).toContain("Please tap the button now");
    await click(guide, "allowButton");
    clock.mockRestore();
    expect(albedo.sign).toHaveBeenCalledWith(`allow 2 by ${ME}`, ME);
  });

  test("when Testnet refuses the request, a new one is made and it says so", async () => {
    const guide = await open();
    await connect(guide);
    usdc.onSend = async () => { throw new guide.window.TesterMessages.TesterError("NOT_SENT"); };
    await click(guide, "allowButton");
    expect(text(guide, "allowMessage")).toContain("did not accept the request to allow USDC");
    usdc.onSend = async () => { usdc.balance = 0n; };
    await click(guide, "allowButton");
    expect(albedo.sign).toHaveBeenLastCalledWith(`allow 2 by ${ME}`, ME);
    expect(visible(guide, "usdcHelp")).toEqual([true]);
  });

  test("an unknown result is checked again, not sent again", async () => {
    const guide = await open();
    await connect(guide);
    usdc.onSend = async () => { throw new guide.window.TesterMessages.TesterError("RESULT_UNKNOWN"); };
    await click(guide, "allowButton");
    expect(text(guide, "allowMessage")).toContain("we do not know the result yet");
    expect(visible(guide, "allowButton", "allowRetryButton")).toEqual([false, true]);
    usdc.balance = 0n; // It did arrive.
    await click(guide, "allowRetryButton");
    expect(visible(guide, "allowRetryButton", "usdcHelp")).toEqual([false, true]);
    expect(albedo.sign).toHaveBeenCalledTimes(1);
  });

  test("when the request cannot be prepared, there is no Allow button, but a way to try again", async () => {
    usdc.prepareAllow.mockRejectedValueOnce(new Error("Failed to fetch"));
    const guide = await open();
    await connect(guide);
    expect(text(guide, "allowMessage")).toContain("cannot reach Stellar Testnet");
    expect(visible(guide, "allowButton", "allowRetryButton")).toEqual([false, true]);
    await click(guide, "allowRetryButton");
    expect(visible(guide, "allowButton", "allowRetryButton")).toEqual([true, false]);
  });

  test("without test USDC it explains what to do, and coming back later skips the finished steps", async () => {
    usdc.balance = 0n;
    const guide = await open();
    await connect(guide);
    await click(guide, "usdcButton");
    expect(text(guide, "usdcMessage")).toContain("We do not see enough test USDC yet. You need 5.");
    usdc.balance = FIVE;
    await guide.comeBack(); // Back from the faucet's website.
    expect(visible(guide, "payArea")).toEqual([true]);
    const later = await open(); // Another day: a new page and the same wallet.
    await connect(later);
    expect(visible(later, "allowButton", "usdcHelp", "payArea")).toEqual([false, false, true]);
    const html = require("fs").readFileSync(`${__dirname}/../public/pay.html`, "utf8");
    expect(html).toContain("Does the faucet say to wait, or does it not work?");
    expect(html).toContain('href="https://faucet.circle.com"');
  });

  test("while the student waits, the page looks every 15 seconds, and goes on by itself", async () => {
    usdc.balance = 0n;
    const guide = await open();
    await connect(guide);
    for (const words of ["up to 10 minutes", "do not need to ask the faucet again", "every 15 seconds"]) expect(text(guide, "usdcMessage")).toContain(words);
    await click(guide, "usdcButton");
    const waiting = text(guide, "usdcMessage");
    expect(waiting).toContain("up to 10 minutes");
    const asked = jest.fn(() => 0n);
    usdc.balance = asked;
    await guide.every(15000);
    expect([asked.mock.calls.length, text(guide, "usdcMessage"), ...visible(guide, "usdcButton", "payArea")]).toEqual([1, waiting, true, false]); // Nothing jumps.
    asked.mockImplementationOnce(() => { throw new Error("Failed to fetch"); });
    await guide.every(15000);
    expect(text(guide, "usdcMessage")).toBe(waiting); // No answer this time. It asks again.
    guide.window.document.hidden = true;
    await guide.every(15000);
    expect(asked).toHaveBeenCalledTimes(2); // Nobody is looking at the page.
    guide.window.document.hidden = false;
    asked.mockReturnValue(200000000n);
    await guide.every(15000);
    expect([text(guide, "payButton"), ...visible(guide, "usdcHelp", "payArea")]).toEqual(["Pay 5 test USDC", false, true]);
    const count = asked.mock.calls.length;
    await guide.every(15000);
    expect(asked).toHaveBeenCalledTimes(count); // Enough. It stops asking.
  });

  test("another wallet starts with its own steps, and nothing of the first wallet stays", async () => {
    usdc.balance = (address) => (address === ME ? 200000000n : null);
    const guide = await open();
    await connect(guide);
    expect(visible(guide, "payArea")).toEqual([true]);
    albedo.connect.mockResolvedValue(OTHER);
    await connect(guide);
    expect(visible(guide, "payArea", "allowButton", "usdcHelp")).toEqual([false, true, false]);
    guide.get("allowButton").click();
    expect(albedo.sign).toHaveBeenLastCalledWith(`allow 1 by ${OTHER}`, OTHER);
  });

  test("5 test XLM is enough, and 1 when USDC is allowed already", async () => {
    for (const [balance, has, faucet] of [[null, null, true], [49999999n, null, true], [FIVE, null, false], [9999999n, 0n, true], [10000000n, 0n, false]]) {
      usdc.balance = has;
      const guide = await open({ balance });
      await connect(guide);
      expect([balance, ...visible(guide, "faucetButton", "allowButton")]).toEqual([balance, faucet, has === null && !faucet]);
    }
  });

  test("somebody else was faster: nothing is sent, and there is no other demo student", async () => {
    usdc.balance = FIVE;
    const guide = await open();
    await connect(guide);
    albedo.sign.mockImplementationOnce(async (transaction) => { invoices["PL-USDC0001"] = paidBy(OTHER); return `signed ${transaction}`; });
    await click(guide, "payButton");
    expect(guide.calls.sent).toEqual([]);
    expect(text(guide, "payMessage")).toContain("Someone else already paid this invoice. No money was taken.");
    expect(visible(guide, "payArea")).toEqual([false]);
    expect(guide.calls.asked.join()).not.toContain("demo-student");
  });
});

test("an invoice in XLM has no step for USDC, keeps its words, and never asks about USDC", async () => {
  const guide = await open({ clicked: "2" });
  usdc.balance = jest.fn();
  expect(guide.elements.moneyIntro).toBeUndefined(); // Nobody touched the text.
  await connect(guide);
  expect([text(guide, "invoiceAmount"), text(guide, "payButton"), ...visible(guide, "stepAllow", "stepUsdc", "payArea")]).toEqual(["5 test XLM", "Pay 5 test XLM", false, false, true]);
  expect(usdc.prepareAllow).not.toHaveBeenCalled();
  await guide.every(15000);
  expect(usdc.balance).not.toHaveBeenCalled();
  expect(visible(await open({ clicked: "2", balance: FIVE }), "faucetButton")).toEqual([false]);
});

test("an invoice in XLM still asks for 100 test XLM", async () => {
  const guide = await open({ clicked: "2", balance: 999999999n });
  await connect(guide);
  expect(visible(guide, "faucetButton", "payArea")).toEqual([true, false]);
});

test("the currency comes from the contract, not from our server's list or the address", async () => {
  invoices["PL-XLM00002"].asset = config.usdcAssetId;
  expect(text(await open({ clicked: "2" }), "invoiceAmount")).toBe("5 test USDC");
  invoices["PL-XLM00002"].asset = "CUNKNOWN";
  const guide = await open({ clicked: "2" });
  expect(text(guide, "payMessage")).toContain("a currency that this page does not know");
  await connect(guide);
  expect(visible(guide, "payArea")).toEqual([false]);
});
