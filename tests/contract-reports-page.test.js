const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { dayRow, lineRow, legendHtml, checkText, createReports } = require("../public/contract-reports");

const html = fs.readFileSync(path.join(__dirname, "../public/dashboard.html"), "utf8");
const hash = "a".repeat(64);
const counts = { missing: 0, extra: 0, mismatch: 0, duplicate: 0, matched: 1 };
const line = { result: "matched", kind: "payment", detail: "", note: "", contractInvoiceId: "PL-7K3M9QXA", time: "2026-12-31T10:00:00.000Z", txHash: "b".repeat(64), ourAmount: "12.5000000", ourAsset: "XLM", contractAmount: "12.5000000", contractAsset: "XLM" };
const base = { id: 7, date: "2026-12-31", version: 1, headline: "Everything matches", differences: 0, counts, payments: 1, refunds: 0, hash, anchor: null, lines: [line], versions: [{ id: 7, version: 1 }] };

describe("what the page says", () => {
  test("a day shows its result in plain words, or why there is no report", () => {
    expect(dayRow({ date: base.date, report: base })).toMatch(/Dec 31, 2026 \(UTC\).*Everything matches.*1 payment, 0 refunds.*Not saved yet/s);
    expect(dayRow({ date: base.date, problem: { code: "STELLAR_UNAVAILABLE", message: "Stellar did not answer." } })).toMatch(/Cannot be made.*Stellar did not answer/s);
    expect(dayRow({ date: base.date, problem: { code: "STELLAR_UNAVAILABLE", message: "x" } })).not.toMatch(/matches|difference/);
  });

  test("each kind of difference is explained in one line, only when it is there", () => {
    expect(legendHtml(counts)).toBe("");
    const all = legendHtml({ missing: 1, extra: 1, mismatch: 2, duplicate: 1, matched: 0 });
    for (const text of ["The contract has it, but our records do not.", "Our records have it, but the contract does not.", "Both have it, but something is not the same.", "Our records have it more than once."]) expect(all).toContain(text);
    expect(all).toContain("Mismatch (2)");
  });

  test("each transaction links to Stellar Expert on Testnet, and no text becomes HTML", () => {
    expect(lineRow(line)).toContain(`https://stellar.expert/explorer/testnet/tx/${line.txHash}`);
    expect(lineRow({ ...line, result: "missing", ourAmount: null, detail: "<img>" })).not.toContain("<img>");
  });

  test("a file is the same, older, changed, or not approved", () => {
    const saved = (version, value) => ({ version, hash: value, anchoredAt: "2027-01-02T00:00:00.000Z" });
    expect(checkText(hash, [saved(1, hash)], base.date)).toEqual([expect.stringMatching(/^The same/), false]);
    expect(checkText(hash, [saved(1, hash), saved(2, "b")], base.date)).toEqual([expect.stringContaining("older one (version 1)"), true]);
    expect(checkText(hash, [saved(1, "b")], base.date)).toEqual([expect.stringMatching(/^Not the same/), true]);
    expect(checkText(hash, [], base.date)).toEqual([expect.stringContaining("no hash for Dec 31, 2026"), true]);
  });
});

describe("the page", () => {
  let elements;
  let answers;
  let api;
  let wallet;
  let download;
  let page;
  const settle = async () => { for (let i = 0; i < 60; i += 1) await Promise.resolve(); };
  const click = async (id, event = {}) => { elements[id].on.click(event); await settle(); };
  const message = () => elements.contractReportMessage.textContent;

  beforeEach(() => {
    elements = {};
    const element = (id) => {
      // Every part that the code uses must be on the real page.
      expect(html).toContain(`id="${id}"`);
      elements[id] = elements[id] || { on: {}, value: "", hidden: true, files: [], classList: { toggle() {} }, scrollIntoView() {}, addEventListener(name, run) { this.on[name] = run; } };
      return elements[id];
    };
    answers = {
      "/contract-reports": () => ({ data: [{ date: base.date, report: base }], meta: { problem: null, lastFinishedDay: "2027-01-01" } }),
      "/contract-reports/7": () => ({ data: { ...base } }),
      "/contract-reports/7/prepare": () => ({ data: { transaction: "unsigned", walletAddress: "GADMIN", maximumFee: "0.0274537" } }),
      "/contract-reports/7/submit": () => ({ data: { transactionHash: "c".repeat(64) } }),
      "/contract-reports/7/anchor": () => ({ data: { anchor: { version: 1, anchoredAt: "2027-01-02T00:00:00.000Z", transactionHash: "c".repeat(64) } } }),
      "/contract-reports/run": () => ({ data: { ...base, isNew: true } }),
      "/contract-reports/hashes": () => ({ data: [{ version: 1, hash, anchoredAt: "2027-01-02T00:00:00.000Z" }] }),
    };
    api = jest.fn(async (url) => answers[url.split("?")[0]]());
    wallet = { connect: jest.fn(async () => "GADMIN"), sign: jest.fn(async () => "signed") };
    download = jest.fn(async () => {});
    page = createReports({ api, download, wallet, element, pause: async () => {}, digest: async () => hash });
  });

  test("shows the result first, then the details", async () => {
    await page.load();
    expect(elements.contractReportsSection.hidden).toBe(false);
    await page.open(7);
    expect(elements.contractReportResult.textContent).toBe("Everything matches");
    expect(html.indexOf('id="contractReportResult"')).toBeLessThan(html.indexOf('id="contractReportLines"'));
    expect(elements.contractReportDetails.innerHTML).toContain(hash);
    await click("contractReportDownload");
    expect(download).toHaveBeenCalledWith("/contract-reports/7/report.csv", "contract-report-2026-12-31-v1.csv");
  });

  test("when reports are not possible here, it says so, and the button is off", async () => {
    answers["/contract-reports"] = () => ({ data: [], meta: { problem: { message: "This website uses a temporary database." }, lastFinishedDay: "2027-01-01" } });
    await page.load();
    expect(elements.contractReportsNotice).toMatchObject({ hidden: false, textContent: "Reports cannot be made here. This website uses a temporary database." });
    expect(elements.contractReportTools.hidden).toBe(true);
    await page.open(7);
    expect(elements.contractReportConnect.hidden).toBe(true);
    expect(message()).toBe("Reports cannot be approved here.");
    expect(elements.contractReportRows.innerHTML).not.toContain("matches");
  });

  test("a report that fails is never shown as a match", async () => {
    answers["/contract-reports/run"] = () => { throw new Error("Stellar did not answer, so nothing was compared."); };
    await page.load();
    await page.run();
    expect(elements.contractReportsMessage.textContent).toMatch(/cannot be made\. Stellar did not answer/);
  });

  test("approves in the wallet, and is done only when the contract has the hash", async () => {
    await page.open(7);
    await click("contractReportConnect");
    expect(elements.contractReportDetails.innerHTML).toMatch(/GADMIN.*0\.0274537 XLM/s);
    expect(wallet.sign).not.toHaveBeenCalled();
    await click("contractReportApprove");
    await settle();
    expect(wallet.sign).toHaveBeenCalledWith("unsigned", "GADMIN");
    expect(message()).toContain("Done. The hash of this report is saved");
    expect(elements.contractReportConnect.hidden).toBe(true);
  });

  test("a refused signature sends nothing, and a failed transaction is not 'done'", async () => {
    await page.open(7);
    await click("contractReportConnect");
    wallet.sign.mockRejectedValueOnce(new Error("You closed the wallet"));
    await click("contractReportApprove");
    expect(message()).toBe("You closed the wallet");
    expect(api.mock.calls.some(([url]) => url.endsWith("/submit"))).toBe(false);
    answers["/contract-reports/7/anchor"] = () => ({ data: { anchor: null, transactionStatus: "failed" } });
    await click("contractReportConnect");
    await click("contractReportApprove");
    await settle();
    expect(message()).toContain("Nothing was saved");
  });

  test("an older version, or a saved one, has no approve button", async () => {
    answers["/contract-reports/7"] = () => ({ data: { ...base, versions: [{ id: 8, version: 2 }, { id: 7, version: 1 }] } });
    await page.open(7);
    expect(elements.contractReportConnect.hidden).toBe(true);
    answers["/contract-reports/7"] = () => ({ data: { ...base, anchor: { version: 1, anchoredAt: "2027-01-02T00:00:00.000Z", transactionHash: null } } });
    await page.open(7);
    expect(elements.contractReportConnect.hidden).toBe(true);
  });

  test("checks a file without uploading it", async () => {
    await page.check();
    expect(elements.contractCheckMessage.textContent).toContain("Choose the day");
    elements.contractCheckFile.files = [{ arrayBuffer: async () => new ArrayBuffer(3) }];
    elements.contractCheckDate.value = base.date;
    await page.check();
    expect(elements.contractCheckMessage.textContent).toMatch(/^The same/);
    expect(elements.contractCheckHash.textContent).toBe(hash);
    expect(api).toHaveBeenLastCalledWith("/contract-reports/hashes?date=2026-12-31");
  });

  test("the browser's hash is the same as everybody's SHA-256", async () => {
    const { sha256 } = require("../public/contract-reports");
    const text = Buffer.from("label,date_utc\nTESTNET – ok\n");
    const bytes = text.buffer.slice(text.byteOffset, text.byteOffset + text.length);
    expect(await sha256(bytes, crypto.webcrypto.subtle)).toBe(crypto.createHash("sha256").update(text).digest("hex"));
  });
});
