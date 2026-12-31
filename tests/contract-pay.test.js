const { actionHtml, noticeText, paidHtml, remaining, createPanel } = require("../public/contract-pay");

const contract = { status: "registered", contractInvoiceId: "PL-7K3M9QXA", asset: "USDC", amount: "5.0000000", amountPaid: "0.0000000" };
const ready = { enabled: true, available: true };

describe("what a student can do with an unpaid invoice", () => {
  test("a registered invoice is paid through the contract, never with a memo", () => {
    expect(actionHtml({ id: 1, contract }, ready)).toContain('data-pay-contract="1"');
    expect(actionHtml({ id: 1, contract }, { enabled: true, available: false })).toContain("data-pay-contract");
  });

  test("while we cannot be sure, no payment is offered", () => {
    expect(actionHtml({ id: 1, contract: { status: "submitting" } }, ready)).not.toContain("<button");
    expect(actionHtml({ id: 1, contract: { status: "not_registered" } }, { enabled: true, available: false })).not.toContain("<button");
  });

  test("says clearly that payments are paused, only when we could not check", () => {
    expect(noticeText({ enabled: true, available: false })).toContain("new payments are paused");
    for (const state of [ready, { enabled: false, available: false }, undefined]) expect(noticeText(state)).toBe("");
  });

  test("other invoices keep the memo payment", () => {
    expect(actionHtml({ id: 1, contract: { status: "not_registered" } }, ready)).toBeNull();
    expect(actionHtml({ id: 1 }, { enabled: false, available: false })).toBeNull();
  });

  test("the small QR link is under the main button, only on a laptop and only for a registered invoice", () => {
    const html = actionHtml({ id: 1, contract }, ready);
    expect(html).toContain('data-pay-qr="1"');
    expect(html.indexOf("data-pay-contract")).toBeLessThan(html.indexOf("data-pay-qr"));
    expect(actionHtml({ id: 1, contract }, ready, { isPhone: true })).toBe(html.slice(0, html.indexOf("</button>") + 9));
    for (const status of ["submitting", "not_registered"]) {
      for (const available of [true, false]) expect(String(actionHtml({ id: 1, contract: { status } }, { enabled: true, available }))).not.toContain("data-pay-qr");
    }
  });

  test("the amount left is exact", () => {
    expect(remaining(contract)).toBe("5");
    expect(remaining({ amount: "12.5000000", amountPaid: "0.0000001" })).toBe("12.4999999");
    expect(remaining({ amount: "100.0000000", amountPaid: "99.5000000" })).toBe("0.5");
  });
});

describe("the Pay panel", () => {
  const PHONE = `G${"P".repeat(55)}`;
  const prepared = { asset: "USDC", amount: "5.0000000", maximumFee: "0.0154225", contractInvoiceId: "PL-7K3M9QXA", transaction: "unsigned", walletAddress: "GME", preparedProof: "pay proof" };
  let elements;
  let element;
  let api;
  let answers;
  let wallet;
  let reload;
  let panel;
  let phone;
  let phoneWallet;
  let albedo;
  let getFreeXlm;
  let options;
  const fail = (code) => Object.assign(new Error(`Explained ${code}`), { code });
  const settle = async () => { for (let i = 0; i < 400; i += 1) await Promise.resolve(); };
  const click = async (id) => { elements[id].on.click(); await settle(); };
  const message = () => elements.contractPayMessage.textContent;
  const button = () => (elements.contractPaySubmit.hidden ? null : elements.contractPaySubmit.textContent);
  const calls = (part) => api.mock.calls.filter(([path]) => path.includes(part)).length;

  beforeEach(() => {
    elements = {};
    element = (id) => {
      elements[id] = elements[id] || { on: {}, hidden: true, classes: new Set(), classList: { toggle(name, on) { if (on) elements[id].classes.add(name); else elements[id].classes.delete(name); } }, scrollIntoView() {}, before(...items) { this.moved = items; }, value: "", attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, addEventListener(name, run) { this.on[name] = run; } };
      return elements[id];
    };
    element("contractPayPhoneAddress"); // The student types here before we read it.
    answers = {
      "allow-usdc/prepare": () => ({ transaction: "permission", walletAddress: "GME", preparedProof: "usdc proof" }),
      "allow-usdc/submit": () => ({ transactionHash: "trust", expiresAt: "2026-12-29T00:05:00.000Z" }),
      prepare: () => prepared,
      submit: () => ({ transactionHash: "abc", expiresAt: "2026-12-29T00:05:00.000Z" }),
      transaction: () => ({ status: "paid", transactionStatus: "success", networkTime: "2026-12-29T00:01:00.000Z" }),
    };
    api = jest.fn(async (path) => ({ data: answers[Object.keys(answers).find((key) => path.includes(key))]() }));
    wallet = { connect: jest.fn(async () => "GME"), sign: jest.fn(async () => "signed") };
    reload = jest.fn(async () => {});
    phoneWallet = {
      connect: jest.fn(async ({ onCode }) => { await onCode({ uri: "wc:1", link: "freighterwallet://wc?uri=1" }); await onCode(null); return PHONE; }),
      sign: jest.fn(async () => "signed on the phone"), disconnect: jest.fn(async () => {}),
    };
    phone = { isPublicAddress: (text) => text === PHONE, phonePageLink: (website, id) => `${website}/qr?invoice=${id}`, paymentLink: (data) => `web+stellar:tx?xdr=${data.transaction}`, qrSvg: jest.fn(async (text) => `<svg>${text}</svg>`), createPhoneWallet: jest.fn(() => phoneWallet) };
    albedo = { preload: jest.fn(async () => {}), connect: jest.fn(async () => "GME"), sign: jest.fn(async () => "signed by Albedo") };
    getFreeXlm = jest.fn(async () => {});
    options = { api, wallet, albedo, getFreeXlm, phone, element, reload, pause: async () => {}, copy: jest.fn() };
    panel = createPanel(options);
    panel.open({ id: 7, contract });
  });

  describe("with Albedo", () => {
    const main = () => ["contractPayConnect", "contractPayAlbedo"].filter((id) => !elements[id].classes.has("outline-button"));

    test("on a phone Albedo is the first choice, on a laptop the wallet in the browser stays first", () => {
      expect(main()).toEqual(["contractPayConnect"]);
      expect(elements.contractPayConnect.moved).toBeUndefined();
      expect(message()).toContain("Choose how you want to pay");
      createPanel({ ...options, isPhone: true }).open({ id: 7, contract });
      expect(main()).toEqual(["contractPayAlbedo"]);
      expect(elements.contractPayConnect.moved).toEqual([elements.contractPaySubmit, elements.contractPayAlbedo]);
      expect(message()).toContain("you do not need an app");
    });

    test("is loaded before the tap, and pays like any other wallet", async () => {
      expect(albedo.preload).toHaveBeenCalled();
      elements.contractPayAlbedo.on.click();
      expect(albedo.connect).toHaveBeenCalledTimes(1); // During the tap itself, or the window is blocked.
      await settle();
      expect(button()).toBe("Pay 5 USDC");
      elements.contractPaySubmit.on.click();
      expect(albedo.sign).toHaveBeenCalledWith("unsigned", "GME");
      await settle();
      expect(wallet.sign).not.toHaveBeenCalled();
      expect(JSON.parse(api.mock.calls.find(([path]) => path.endsWith("/submit"))[1].body)).toEqual({ signedTransaction: "signed by Albedo", preparedProof: "pay proof" });
      expect(message()).toContain("confirmed by the contract");
      expect(elements.contractPayAlbedo.hidden).toBe(true);
    });

    test("allowing USDC waits for one more tap, because a phone blocks a window without a tap", async () => {
      answers.prepare = () => { throw fail("USDC_NOT_ALLOWED"); };
      await click("contractPayAlbedo");
      await click("contractPaySubmit");
      expect(albedo.sign).not.toHaveBeenCalled();
      expect(button()).toBe("Approve in Albedo");
      answers.prepare = () => prepared;
      elements.contractPaySubmit.on.click();
      expect(albedo.sign).toHaveBeenCalledWith("permission", "GME");
      await settle();
      expect(button()).toBe("Pay 5 USDC");
    });

    test("a new, empty wallet gets free test XLM, then continues to the payment", async () => {
      answers.prepare = () => { throw fail("WALLET_EMPTY"); };
      await click("contractPayAlbedo");
      expect(button()).toBe("Get free test XLM");
      getFreeXlm.mockImplementationOnce(async () => { answers.prepare = () => prepared; });
      await click("contractPaySubmit");
      expect(getFreeXlm).toHaveBeenCalledWith("GME");
      expect(button()).toBe("Pay 5 USDC");
    });

    test("when the free XLM service is busy, the student can try again", async () => {
      answers.prepare = () => { throw fail("WALLET_EMPTY"); };
      await click("contractPayAlbedo");
      getFreeXlm.mockRejectedValueOnce(fail("FAUCET_BUSY"));
      await click("contractPaySubmit");
      expect(message()).toBe("Explained FAUCET_BUSY");
      await click("contractPaySubmit");
      expect(button()).toBe("Get free test XLM");
    });

    test("never takes over the payment link for other wallet apps", () => {
      const event = { stopPropagation: jest.fn() };
      elements.contractPayCodeLink.on.click(event);
      expect(event.stopPropagation).toHaveBeenCalled();
    });
  });

  describe("with a phone", () => {
    const typeAddress = async (text) => {
      await click("contractPayPhone");
      elements.contractPayPhoneAddress.value = text;
      await click("contractPayPhoneShow");
    };

    test("a payment link shows the price and fee, and the page notices the payment by itself", async () => {
      let paid = false;
      answers["contract-payments/7"] = () => (paid ? { status: "paid", payment: { transactionHash: "abc" } } : { status: "registered" });
      const waits = [];
      api.mockClear();
      panel = createPanel({ ...options, pause: () => new Promise((resolve) => { waits.push(resolve); }) });
      panel.open({ id: 7, contract });
      await typeAddress(` ${PHONE} `);
      expect(elements.contractPayDetails.innerHTML).toMatch(/5 USDC.*0\.0154225 XLM or less/s);
      expect(elements.contractPayQr.innerHTML).toBe("<svg>web+stellar:tx?xdr=unsigned</svg>");
      expect(elements.contractPayCodeLink.attributes.href).toBe("web+stellar:tx?xdr=unsigned");
      expect(message()).toContain("within 5 minutes");
      waits.shift()();
      await settle();
      expect(message()).toContain("within 5 minutes");
      paid = true;
      waits.shift()();
      await settle();
      expect(elements.contractPayHeading.textContent).toBe("Payment successful!");
      expect(elements.contractPayCode.hidden).toBe(true);
      expect(elements.contractPayDetails.innerHTML).toContain("/tx/abc");
      expect(reload).toHaveBeenCalledTimes(1);
      expect(wallet.sign).not.toHaveBeenCalled();
    });

    describe.each([["XLM", "12.5000000", "12.5 XLM"], ["USDC", "5.0000000", "5 USDC"]])("the short QR code, for an invoice in %s", (asset, amount, price) => {
      const xlm = { ...contract, asset, amount };
      const SHORT = "<svg>https://pluglytics.example/qr?invoice=PL-7K3M9QXA</svg>";
      let waits;
      let paid;
      const later = async () => { waits.shift()(); await settle(); };
      const showing = () => ["contractPayCode", "contractPayQrSteps", "contractPayQrOther", "contractPayPhoneArea"].filter((id) => !elements[id].hidden);

      beforeEach(async () => {
        waits = [];
        paid = false;
        answers["contract-payments/7"] = () => (paid ? { status: "paid", payment: { transactionHash: "abc", payer: PHONE } } : { status: "registered" });
        panel = createPanel({ ...options, website: "https://pluglytics.example", pause: () => new Promise((resolve) => { waits.push(resolve); }) });
        await panel.open({ id: 7, contract: xlm }, { qrOnly: true });
      });

      test("is shown at once, with steps, and without an address box", () => {
        expect(elements.contractPayQr.innerHTML).toBe(SHORT);
        expect(showing()).toEqual(["contractPayCode", "contractPayQrSteps", "contractPayQrOther"]);
        expect(elements.contractPayCodeLink.hidden).toBe(true);
        expect(["contractPayConnect", "contractPayAlbedo", "contractPayPhone"].filter((id) => !elements[id].hidden)).toEqual([]);
        expect(calls("prepare")).toBe(0);
        expect(elements.contractPayDetails.innerHTML).toContain(price);
        expect(elements.contractPayHeading.textContent + elements.contractPayDetails.innerHTML).not.toMatch(/PL-|#7/);
      });

      test("the laptop says Payment successful! by itself, once", async () => {
        await later();
        expect(message()).toContain("Waiting for your payment");
        expect(elements.contractPayFeedback.hidden).toBe(true);
        paid = true;
        await later();
        expect([elements.contractPayFeedback.hidden, elements.contractPayCopyWallet.hidden]).toEqual([false, false]);
        expect(elements.contractPayDetails.innerHTML).toContain(PHONE);
        elements.contractPayCopyWallet.on.click();
        expect(options.copy).toHaveBeenCalledWith(PHONE, elements.contractPayCopyWallet);
        expect(elements.contractPayHeading.textContent).toBe("Payment successful!");
        expect(message()).toContain("The contract confirmed your payment.");
        expect(showing()).toEqual([]);
        expect(elements.contractPayDetails.innerHTML).toContain("/tx/abc");
        expect(reload).toHaveBeenCalledTimes(1);
        expect(waits).toHaveLength(0);
      });

      test("the full payment link is the second choice, and there is a way back", async () => {
        await click("contractPayQrOther");
        expect(showing()).toEqual(["contractPayQrOther", "contractPayPhoneArea"]);
        elements.contractPayPhoneAddress.value = PHONE;
        await click("contractPayPhoneShow");
        expect(elements.contractPayQr.innerHTML).toBe("<svg>web+stellar:tx?xdr=unsigned</svg>");
        expect(elements.contractPayCodeLink.hidden).toBe(false);
        expect(elements.contractPayDetails.innerHTML).not.toContain("PL-");
        await click("contractPayQrOther");
        expect(elements.contractPayQr.innerHTML).toBe(SHORT);
        expect(showing()).toEqual(["contractPayCode", "contractPayQrSteps", "contractPayQrOther"]);
        expect(elements.contractPayDetails.innerHTML).not.toContain(PHONE);
      });

      test("when the QR code cannot be made, it can be tried again", async () => {
        phone.qrSvg.mockRejectedValueOnce(fail("LIBRARY_MISSING"));
        await panel.open({ id: 7, contract: xlm }, { qrOnly: true });
        expect([message(), button()]).toEqual(["Explained LIBRARY_MISSING", "Try again"]);
        await click("contractPaySubmit");
        expect([elements.contractPayQr.innerHTML, button()]).toEqual([SHORT, null]);
      });

      test("after 30 minutes it stops asking, and offers the code again", async () => {
        panel = createPanel({ ...options, website: "https://pluglytics.example" });
        await panel.open({ id: 7, contract: xlm }, { qrOnly: true });
        for (let i = 0; i < 40; i += 1) await settle();
        expect(message()).toContain("We stopped waiting");
        expect(button()).toBe("Show the QR code again");
      });

      test("closing it stops the questions, and the normal panel comes back clean", async () => {
        await click("contractPayClose");
        await later();
        expect(waits).toHaveLength(0);
        panel.open({ id: 7, contract });
        expect(showing()).toEqual([]);
        expect(elements.contractPayHeading.textContent).toBe("Pay invoice #7");
      });
    });

    describe("the full payment link, after the small QR link and Use another wallet app", () => {
      const show = async () => {
        elements.contractPayPhoneAddress.value = PHONE;
        await click("contractPayPhoneShow");
      };
      const choices = () => ["contractPayConnect", "contractPayAlbedo", "contractPayPhone"].filter((id) => !elements[id].hidden);

      const openLink = async () => {
        await panel.open({ id: 7, contract }, { walletConnectProjectId: "p", qrOnly: true });
        await click("contractPayQrOther");
      };
      beforeEach(async () => {
        phone.qrSvg.mockClear();
        panel = createPanel({ ...options, pause: () => new Promise(() => {}) }); // Time stands still, so the code stays.
        await openLink();
      });

      test("shows only the payment link, and never WalletConnect", async () => {
        expect(elements.contractPayPhoneArea.hidden).toBe(false);
        expect(elements.contractPayPhoneConnectArea.hidden).toBe(true);
        expect(elements.contractPayQrNote.hidden).toBe(false);
        expect([elements.contractPayQrSteps.hidden, elements.contractPayQrOther.hidden]).toEqual([true, false]);
        expect(choices()).toEqual([]);
        await show();
        expect(elements.contractPayQr.innerHTML).toBe("<svg>web+stellar:tx?xdr=unsigned</svg>");
        expect(elements.contractPayCodeLink.textContent).toContain("payment link");
        expect(choices()).toEqual([]);
      });

      test("never shows the ID in the contract next to the invoice number", async () => {
        expect(elements.contractPayHeading.textContent).toBe("Pay with a QR code");
        expect(elements.contractPayDetails.innerHTML).not.toContain("PL-");
        await show();
        expect(elements.contractPayDetails.innerHTML).toContain("5 USDC");
        expect(elements.contractPayDetails.innerHTML).not.toContain("PL-");
      });

      test("a problem offers no button that is not part of this view", async () => {
        answers.prepare = () => { throw fail("USDC_NOT_ALLOWED"); };
        await show();
        expect(message()).toContain("use Pay with Stellar instead");
        expect(choices()).toEqual([]);
        expect(button()).toBeNull();
      });

      test("does not use a wallet that was connected before", async () => {
        panel.open({ id: 7, contract });
        await click("contractPayConnect");
        api.mockClear();
        panel.open({ id: 7, contract }, { qrOnly: true });
        await settle();
        expect(calls("prepare")).toBe(0);
        expect(elements.contractPayDetails.innerHTML).not.toContain("GME");
      });

      test("the normal panel is the same as before when it is opened next", () => {
        panel.open({ id: 7, contract });
        expect(choices()).toEqual(["contractPayConnect", "contractPayAlbedo", "contractPayPhone"]);
        expect(elements.contractPayQrNote.hidden).toBe(true);
        expect(elements.contractPayDetails.innerHTML).toContain("PL-7K3M9QXA");
      });
    });

    test("an unpaid code expires with a clear message", async () => {
      answers["contract-payments/7"] = () => ({ status: "registered" });
      await typeAddress(PHONE);
      for (let i = 0; i < 20; i += 1) await settle();
      expect(message()).toContain("The code has expired");
      expect(elements.contractPayCode.hidden).toBe(true);
    });

    test("a wrong address or a secret key is refused, and never sent to the server", async () => {
      await typeAddress(`S${"A".repeat(55)}`);
      expect(message()).toContain("Never paste a secret key");
      expect(calls("prepare")).toBe(0);
      expect(elements.contractPayCode.hidden).toBe(true);
    });

    test("without USDC in the phone wallet it explains what to do", async () => {
      answers.prepare = () => { throw fail("USDC_NOT_ALLOWED"); };
      await typeAddress(PHONE);
      expect(message()).toContain("Add test USDC in your wallet app first");
      expect(button()).toBeNull();
    });

    test("a connected phone signs, and the payment is followed like any other", async () => {
      panel.open({ id: 7, contract }, { walletConnectProjectId: "p" });
      await click("contractPayPhone");
      expect(elements.contractPayPhoneConnectArea.hidden).toBe(false);
      await click("contractPayPhoneConnect");
      expect(phone.qrSvg).toHaveBeenCalledWith("wc:1", expect.any(String));
      expect(elements.contractPayPhoneArea.hidden).toBe(true);
      expect(button()).toBe("Pay 5 USDC");
      await click("contractPaySubmit");
      expect(phoneWallet.sign).toHaveBeenCalledWith("unsigned", "GME");
      expect(wallet.sign).not.toHaveBeenCalled();
      expect(message()).toContain("confirmed by the contract");
      await click("contractPayClose");
      expect(phoneWallet.disconnect).toHaveBeenCalledTimes(1);
    });

    test("closing while waiting for the phone hides the code for good", async () => {
      let approve;
      phoneWallet.connect = async ({ onCode }) => { await onCode({ uri: "wc:1", link: "x" }); await new Promise((resolve) => { approve = resolve; }); await onCode(null); return PHONE; };
      panel.open({ id: 7, contract }, { walletConnectProjectId: "p" });
      await click("contractPayPhone");
      await click("contractPayPhoneConnect");
      expect(elements.contractPayCode.hidden).toBe(false);
      await click("contractPayClose");
      expect(elements.contractPayCode.hidden).toBe(true);
      approve();
      await settle();
      expect(calls("prepare")).toBe(0);
    });

    test("WalletConnect is hidden when the server has no project ID", async () => {
      expect(elements.contractPayConnect.textContent).toBe("Connect wallet");
      await click("contractPayPhone");
      expect(elements.contractPayPhoneConnectArea.hidden).toBe(true);
      expect(elements.contractPayConnect.textContent).toBe("Use a wallet in this browser");
    });
  });

  test("shows the amount, asset and fee before the wallet opens", async () => {
    expect(elements.contractPayDetails.innerHTML).toContain("5 USDC");
    await click("contractPayConnect");
    expect(elements.contractPayDetails.innerHTML).toMatch(/5 USDC.*0\.0154225 XLM or less.*PL-7K3M9QXA/s);
    expect(button()).toBe("Pay 5 USDC");
    expect(wallet.sign).not.toHaveBeenCalled();
  });

  test("pays once, and thanks only after the contract confirmed", async () => {
    await click("contractPayConnect");
    await click("contractPaySubmit");
    expect(message()).toContain("confirmed by the contract");
    expect(elements.contractPayDetails.innerHTML).toContain("https://stellar.expert/explorer/testnet/tx/abc");
    expect(button()).toBeNull();
    expect(elements.contractPayConnect.hidden).toBe(true);
    expect(calls("submit")).toBe(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("a refused signature sends nothing, and can be tried again", async () => {
    await click("contractPayConnect");
    wallet.sign.mockRejectedValueOnce(fail("WALLET_REFUSED"));
    await click("contractPaySubmit");
    expect(message()).toBe("Explained WALLET_REFUSED");
    expect(calls("submit")).toBe(0);
    expect(button()).toBe("Check again");
    await click("contractPaySubmit");
    expect(button()).toBe("Pay 5 USDC");
  });

  test("an unknown result never offers a second payment, only another check", async () => {
    answers.transaction = () => ({ status: "registered", transactionStatus: "not_found", networkTime: "2026-12-29T00:01:00.000Z" });
    await click("contractPayConnect");
    await click("contractPaySubmit");
    expect(message()).toContain("Do not pay again");
    expect(button()).toBe("Check again");
    answers.transaction = () => ({ status: "paid", transactionStatus: "success", networkTime: "2026-12-29T00:02:00.000Z" });
    await click("contractPaySubmit");
    expect(message()).toContain("confirmed by the contract");
    expect(calls("submit")).toBe(1);
    expect(wallet.sign).toHaveBeenCalledTimes(1);
  });

  test("tells apart: too late, refused, and paid by someone else", async () => {
    const outcomes = [
      [{ status: "registered", transactionStatus: "not_found", networkTime: "2026-12-29T00:06:00.000Z" }, "nothing was paid"],
      [{ status: "registered", transactionStatus: "failed", networkTime: "2026-12-29T00:01:00.000Z" }, "was not paid"],
      [{ status: "paid", transactionStatus: "failed", networkTime: "2026-12-29T00:01:00.000Z" }, "Someone else paid"],
    ];
    for (const [answer, text] of outcomes) {
      answers.transaction = () => answer;
      panel.open({ id: 7, contract });
      if (!button()) await settle();
      if (!button()) await click("contractPayConnect");
      await click("contractPaySubmit");
      expect(message()).toContain(text);
    }
  });

  test("helps when the wallet does not accept USDC yet, then continues to the payment", async () => {
    answers.prepare = () => { throw fail("USDC_NOT_ALLOWED"); };
    await click("contractPayConnect");
    expect(button()).toBe("Allow USDC");
    answers.prepare = () => prepared;
    await click("contractPaySubmit");
    expect(wallet.sign).toHaveBeenCalledWith("permission", "GME");
    expect(button()).toBe("Pay 5 USDC");
  });

  test("links to free test money when there is not enough", async () => {
    answers.prepare = () => { throw fail("NOT_ENOUGH_USDC"); };
    await click("contractPayConnect");
    expect(elements.contractPayDetails.innerHTML).toContain("https://faucet.circle.com");
    answers.prepare = () => { throw fail("WALLET_EMPTY"); };
    await click("contractPaySubmit");
    expect(elements.contractPayDetails.innerHTML).toContain("https://friendbot.stellar.org/?addr=GME");
  });

  test("an invoice that was paid meanwhile offers no payment", async () => {
    answers.prepare = () => { throw fail("ALREADY_PAID"); };
    await click("contractPayConnect");
    expect(button()).toBeNull();
    expect(elements.contractPayConnect.hidden).toBe(true);
    expect(reload).toHaveBeenCalled();
  });
});

test("the dashboard explains the new QR code, and not the old problem", () => {
  const html = require("fs").readFileSync(`${__dirname}/../public/dashboard.html`, "utf8");
  expect(html).not.toContain("Most phone wallets cannot scan this yet");
  expect(html).toContain("This code is for wallet apps that can read Stellar payment links.");
  expect(html).toContain("this code with your phone's camera");
});

test("a paid invoice links to its payment only when the transaction is known", () => {
  expect(paidHtml({ id: 1, contract: { payment: { transactionHash: "a".repeat(64) } } })).toContain(`https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`);
  for (const contract of [undefined, {}, { payment: null }, { payment: { transactionHash: null } }]) expect(paidHtml({ id: 1, contract })).toBeNull();
});

test("invoices in XLM and in USDC open the step-by-step guide", () => {
  const { opensGuide } = require("../public/contract-pay");
  expect(opensGuide({ contract: { asset: "XLM" } })).toBe(true);
  expect(opensGuide({ contract: { asset: "USDC" } })).toBe(true);
  expect([{ contract: { status: "not_registered" } }, {}].map(opensGuide)).toEqual([false, false]);
});
