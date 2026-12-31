// The two extra steps for an invoice in USDC: allow USDC in the wallet, and get free test USDC.
// The student guide (pay.html) and the phone page (phone-pay.html) both use this file.
// For an invoice in XLM, nothing here is shown.
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const { formatXlm, shortXlm } = isNode ? require("./tester-stellar") : root.TesterStellar; // USDC has 7 decimals too.
  const APPROVE_WITHIN_SECONDS = 300;
  const RENEW_AFTER_MS = 120000; // While nobody taps, the request is made again in time.
  const MUST_BE_LEFT_MS = 150000; // Somebody who taps has at least half of the 5 minutes.
  const RESULT_LIMIT_MS = 75000;
  const LOOK_EVERY_MS = 15000; // While the student waits for the faucet.
  const LOOK_LIMIT_MS = 12000; // An answer that never comes does not stop the next look.
  const FAUCET_WAIT = "It can take up to 10 minutes to arrive, and you do not need to ask the faucet again. This page checks by itself about every 15 seconds.";

  // Talks to Testnet about USDC. It knows only Circle's test USDC, the one that our contract takes.
  function createUsdc(sdk, config, server) {
    const { xdr } = sdk;
    const asset = new sdk.Asset("USDC", config.usdcIssuer);
    if (asset.contractId(config.networkPassphrase) !== config.usdcAssetId) throw new Error("The USDC settings do not fit together");

    // null = this wallet does not accept USDC yet.
    async function getBalance(address) {
      const accountId = sdk.Keypair.fromPublicKey(address).xdrAccountId();
      const { entries } = await server.getLedgerEntries(xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId, asset: asset.toTrustLineXDRObject() })));
      return entries.length ? BigInt(entries[0].val.trustLine.balance) : null;
    }

    // The request to allow USDC (Stellar calls it a trustline). It pays nobody. Sends nothing.
    async function prepareAllow(address) {
      const account = await server.getAccount(address);
      const transaction = new sdk.TransactionBuilder(account, { fee: sdk.BASE_FEE, networkPassphrase: config.networkPassphrase })
        .addOperation(sdk.Operation.changeTrust({ asset })).setTimeout(APPROVE_WITHIN_SECONDS).build();
      return { transaction };
    }

    return { getBalance, prepareAllow };
  }

  // The messages for a payment do not fit here, because nothing is paid in this step.
  const ALLOW_CODES = { EXPIRED: "ALLOW_EXPIRED", NOT_SENT: "ALLOW_FAILED", PAYMENT_FAILED: "ALLOW_FAILED", RESULT_UNKNOWN: "ALLOW_UNKNOWN", LOW_BALANCE: "USDC_LOW_XLM" };

  // Runs the two steps on the screen.
  // getAddress: the connected wallet now. sign: asks that wallet, and must do it right away.
  // refresh: checks all balances again, and then calls update().
  // inTime: stops waiting for an answer that never comes.
  function createUsdcSteps({ app, usdc, contract, messages, getAddress, sign, refresh, inTime = (work) => work }) {
    const { TesterError } = messages;
    const wait = (ms) => new Promise((resolve) => root.setTimeout(resolve, ms));
    let now = null; // What update() was told last: { address, needed, enoughXlm, balance }.
    let ready = null; // The request behind the Allow button: { address, transaction, expiresAt }.
    let allowing = false;
    let turn = 0; // Goes up with every new request, so a late answer is ignored.
    let renewTimer = null;
    let looking = false;
    let problemToKeep = null; // Stays on the screen while the next request is made.

    const timeLeft = () => ready.expiresAt - Date.now();
    const isMissing = () => Boolean(now && now.address && now.balance !== null && now.balance !== undefined && now.balance < now.needed);

    function forget() {
      turn += 1;
      ready = null;
      root.clearTimeout(renewTimer);
      app.show("allowButton", false);
      app.show("allowRetryButton", false);
    }

    // Everything is ready before the button is shown. So a tap opens the wallet right away, and no
    // phone blocks its window.
    async function prepare(note = "") {
      const { address } = now;
      const mine = ++turn;
      app.show("allowRetryButton", false);
      if (!ready) app.say("allowMessage", "Getting ready...");
      try {
        const { transaction } = await inTime(usdc.prepareAllow(address));
        if (mine !== turn) return;
        ready = { address, transaction, expiresAt: Number(transaction.timeBounds.maxTime) * 1000 };
        app.show("allowButton", true);
        if (problemToKeep) app.say("allowMessage", messages.explain(problemToKeep), "error");
        else app.say("allowMessage", note);
        problemToKeep = null;
        root.clearTimeout(renewTimer);
        renewTimer = root.setTimeout(renew, RENEW_AFTER_MS);
      } catch (error) {
        if (mine !== turn) return;
        forget();
        app.fail("allowMessage", error);
        app.show("allowRetryButton", true);
      }
    }

    function renew() {
      if (ready && !allowing) prepare(app.$("allowMessage").textContent);
    }

    function showAllow({ address, enoughXlm, balance }) {
      const allowed = balance !== null && balance !== undefined;
      app.done("stepAllow", allowed);
      if (address && enoughXlm && balance === null) {
        if (!ready || ready.address !== address) {
          forget();
          prepare();
        }
        return;
      }
      forget();
      problemToKeep = null;
      if (allowed) app.say("allowMessage", "Your wallet accepts USDC. Go to the next step.", "good");
      else if (!address) app.say("allowMessage", "Connect your wallet first.");
      else app.say("allowMessage", balance === null ? "First get free test XLM in the step above." : "Do the step above first.");
    }

    function showMoney({ address, needed, balance }) {
      const allowed = balance !== null && balance !== undefined;
      const enough = allowed && balance >= needed;
      app.done("stepUsdc", enough);
      app.show("usdcInfo", allowed);
      app.text("usdcAmount", `${shortXlm(balance || 0n)} test USDC`);
      app.text("usdcAddress", address || "");
      app.show("usdcHelp", allowed && !enough);
      app.show("usdcButton", allowed && !enough);
      if (enough) app.say("usdcMessage", "You have enough test USDC. Go to the next step.", "good");
      else app.say("usdcMessage", allowed ? `You need ${formatXlm(needed)} test USDC for this invoice. Ask the faucet one time. ${FAUCET_WAIT}` : "First allow USDC in the step above.");
    }

    // next: null for an invoice that needs no USDC. balance: null = USDC is not allowed yet,
    // undefined = we do not know.
    function update(next) {
      const changed = Boolean(now && next) && now.address !== next.address;
      now = next;
      app.show("stepAllow", Boolean(next));
      app.show("stepUsdc", Boolean(next));
      if (!next) {
        forget();
        return;
      }
      if (changed) app.say("copyUsdcMessage", "");
      showMoney(next);
      if (!allowing) showAllow(next); // While the wallet is open, its step stays as it is.
    }

    async function waitForResult(sent) {
      let timer;
      const limit = new Promise((resolve, reject) => { timer = root.setTimeout(() => reject(new TesterError("RESULT_UNKNOWN", sent.hash)), RESULT_LIMIT_MS); });
      await Promise.race([contract.waitForResult(sent), limit]).finally(() => root.clearTimeout(timer));
      // Our Testnet server can see the change a few seconds later.
      for (let i = 0; i < 5; i += 1) {
        if ((await inTime(usdc.getBalance(getAddress())).catch(() => null)) !== null) return;
        await wait(2000);
      }
    }

    async function allow() {
      if (!ready || allowing) return;
      if (timeLeft() < MUST_BE_LEFT_MS) {
        await prepare("We made the request again. Please tap the button now.");
        return;
      }
      if (ready.address !== getAddress()) {
        await refresh(); // Another wallet: every step is checked again.
        return;
      }
      const mine = ready;
      let isSigned = false;
      allowing = true;
      try {
        const signing = sign(mine.transaction.toXDR()); // Nothing may wait before this line.
        app.say("allowMessage", "Look at your wallet, and approve the request to allow USDC.");
        const signedXdr = await signing;
        if (getAddress() !== mine.address) throw new TesterError("WALLET_CHANGED");
        isSigned = true;
        app.say("allowMessage", "Waiting for Stellar Testnet to confirm. Please keep this page open.");
        await waitForResult(await contract.send({ transaction: mine.transaction }, signedXdr));
      } catch (error) {
        allowing = false;
        const code = ALLOW_CODES[error && error.code];
        const problem = code ? new TesterError(code, error.detail) : error;
        if (getAddress() !== mine.address) {
          problemToKeep = problem;
          await refresh();
        } else if (problem.code === "ALLOW_UNKNOWN") {
          forget();
          app.show("allowRetryButton", true);
        } else if (isSigned) await prepare(); // A request can be sent only once. This makes a new one.
        throw problem;
      }
      allowing = false;
      forget();
      await refresh(); // Now everything is checked again, and a new payment is made.
    }

    // Did the test USDC arrive? The screen changes only when the balance did.
    // again: does not wait for an older question, because that one may be lost.
    async function look({ again = false } = {}) {
      if (root.document.hidden || allowing || !isMissing() || (looking && !again)) return;
      const { address } = now;
      let timer;
      looking = true;
      const limit = new Promise((resolve) => { timer = root.setTimeout(resolve, LOOK_LIMIT_MS); });
      const latest = await Promise.race([usdc.getBalance(address).catch(() => undefined), limit]);
      root.clearTimeout(timer);
      looking = false;
      if (latest === undefined || !now || now.address !== address || latest === now.balance) return; // undefined = no answer. We ask again.
      await refresh();
    }

    // Back from the faucet's website, or the phone was asleep.
    async function comeBack() {
      if (root.document.hidden || allowing || !now) return;
      if (ready && timeLeft() < MUST_BE_LEFT_MS) renew();
      await look({ again: true });
    }

    app.onClick("allowButton", "allowMessage", "Please wait...", allow);
    app.onClick("allowRetryButton", "allowMessage", "Checking...", refresh);
    app.onClick("usdcButton", "usdcMessage", "Checking...", async () => {
      await refresh();
      if (isMissing()) app.say("usdcMessage", `We do not see enough test USDC yet. You need ${formatXlm(now.needed)}. ${FAUCET_WAIT}`);
    });
    app.onClick("copyUsdcButton", "copyUsdcMessage", "Copying...", async () => {
      try {
        await root.navigator.clipboard.writeText(app.$("usdcAddress").textContent);
        app.say("copyUsdcMessage", "Copied.", "good");
      } catch {
        app.say("copyUsdcMessage", "We could not copy it. Select the address above and copy it yourself.", "error");
      }
    });
    root.document.addEventListener("visibilitychange", comeBack);
    root.addEventListener("focus", comeBack);
    root.addEventListener("pageshow", comeBack);
    root.setInterval(look, LOOK_EVERY_MS);

    return { update };
  }

  const api = { createUsdc, createUsdcSteps };
  if (isNode) module.exports = api;
  else root.TesterUsdc = api;
})(typeof window !== "undefined" ? window : globalThis);
