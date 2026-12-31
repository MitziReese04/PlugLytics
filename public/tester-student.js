// The student guide: this same page, opened from the student dashboard. The student pays an own
// invoice, and can also use Albedo, a wallet that is a website. On /pay, nothing in this file runs.
(function (root) {
  const TOKEN = "pluglytics_token"; // The dashboard's sign-in.
  const CHOSEN = "pluglytics_pay_invoice"; // Which invoice was clicked in the dashboard.

  const isStudentGuide = (path) => /\/student-pay\.html$/.test(path);

  // The invoice that was clicked in the dashboard, or the first one in XLM that can be paid. When all
  // are paid, a paid one, so the guide can say thank you.
  function findPayable(invoices, chosen) {
    const payable = invoices.filter(({ contract }) => contract && ["registered", "paid"].includes(contract.status));
    const inContract = payable.filter(({ contract }) => contract.asset === "XLM");
    return payable.find((invoice) => String(invoice.id) === chosen) || inContract.find((invoice) => invoice.contract.status === "registered") || inContract[0] || null;
  }

  function createStudent({ TesterError, ask = (...args) => root.fetch(...args), signIn = root.localStorage, tab = root.sessionStorage }) {
    async function api(path, method = "GET") {
      const response = await ask(`/api/v1${path}`, { method, cache: "no-store", headers: { Authorization: `Bearer ${signIn.getItem(TOKEN)}` } });
      if (response.status === 401) throw new TesterError("SIGN_IN_FIRST");
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new TesterError("SERVER_BUSY", `${response.status} ${path}`);
      return body;
    }

    // Gives back the PL- ID of the student's invoice in the contract.
    async function getInvoiceId() {
      if (!signIn.getItem(TOKEN)) throw new TesterError("SIGN_IN_FIRST");
      const { data, meta } = await api("/payments/invoices");
      if (!meta.contract.available) throw new TesterError("SERVER_BUSY");
      const invoice = findPayable(data, tab.getItem(CHOSEN));
      if (!invoice) throw new TesterError("NO_STUDENT_INVOICE");
      return invoice.contract.contractInvoiceId;
    }

    // Someone else paid our invoice first. A visitor from the "Student" button gets another demo
    // student. Gives back the new PL- ID, or null when no test invoices are left.
    async function getAnother() {
      const { data: me } = await api("/auth/me");
      if (!me.demoStudent) throw new TesterError("ALREADY_PAID");
      const { data } = await api("/auth/demo-student", "POST");
      if (data.testInvoice === "none_left") return null;
      if (data.testInvoice !== "ready") throw new TesterError("SERVER_BUSY");
      signIn.setItem(TOKEN, data.token);
      tab.removeItem(CHOSEN);
      return getInvoiceId();
    }

    return { getInvoiceId, getAnother };
  }

  const api = { isStudentGuide, findPayable, createStudent };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }
  if (!isStudentGuide(root.location.pathname)) return;

  // People on phones start on pay.html, so when their sign-in has ended they go back there.
  function sendToStartPage(student) {
    const { getInvoiceId } = student;
    student.getInvoiceId = async () => {
      app.show("startAgainLink", false);
      try {
        return await getInvoiceId();
      } catch (error) {
        if (error.code !== "SIGN_IN_FIRST") throw error;
        app.show("startAgainLink", true);
        throw new TesterError("START_AGAIN", error);
      }
    };
  }

  const app = root.TesterApp;
  const { TesterError, albedoError } = root.TesterMessages;
  const onPhone = root.DeviceCheck.isPhone(root.navigator);
  app.student = createStudent({ TesterError });
  if (onPhone) sendToStartPage(app.student);

  app.show("haveWallet", true);
  app.show("albedoConnect", true);
  if (onPhone) {
    app.text("installHeading", "Create your Albedo wallet");
    app.show("varialInstall", false);
    app.show("albedoPhoneInstall", true);
    app.show("connectButton", false);
    // The start page said this already. So the wallet steps come right after the safety warning.
    app.show("heroText", false);
    app.show("heroFree", false);
    app.$("steps").after(app.$("newWords"));
  } else {
    app.show("albedoLaptopInstall", true);
    app.$("albedoButton").classList.add("light");
  }
  app.$("haveWalletButton").addEventListener("click", () => app.$("stepConnect").scrollIntoView({ behavior: "smooth", block: "start" }));

  const albedo = root.ContractAlbedo.createAlbedoWallet();
  const inAlbedo = (answer) => answer.catch((error) => { throw albedoError(error); });
  const albedoWallet = {
    isAlbedo: true, // Its window may only open directly after a tap (see tester-pay.js).
    faucetUsed: "ALBEDO_FAUCET_USED",
    checkBeforePaying: async () => {}, // It has no network to check. We always ask it to sign for Testnet.
    sign: (transactionXdr) => inAlbedo(albedo.sign(transactionXdr, app.state.address)),
  };
  albedo.preload().catch(() => {}); // Without it, a tap on the button tries again.
  app.onClick("albedoButton", "walletMessage", "Look at the Albedo window...", async () => {
    const address = await inAlbedo(albedo.connect());
    app.wallet = albedoWallet;
    app.setAddress(address);
    app.say("walletMessage", "Connected with Albedo.", "good");
  });

  app.on("paid", () => app.show("studentSuccess", true));
})(typeof window !== "undefined" ? window : globalThis);
