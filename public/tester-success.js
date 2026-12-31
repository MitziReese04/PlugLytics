// After a payment: the feedback form with the wallet address that it asks for, and then the receipt.
(function () {
  const app = window.TesterApp;
  const { explorerUrl } = window.TesterConfig;

  app.on("paid", () => {
    const hash = app.state.paidHash;
    app.text("paidWallet", app.state.address);
    app.text("successHash", hash);
    app.$("successLink").href = `${explorerUrl}/tx/${hash}`;
    app.show("stepSuccess", true);
    app.done("stepSuccess", true);
    app.$("stepSuccess").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  app.onClick("copyWalletButton", "copyWalletMessage", "Copying...", async () => {
    try {
      await navigator.clipboard.writeText(app.$("paidWallet").textContent);
      app.say("copyWalletMessage", "Copied. Now you can paste it in the form.", "good");
    } catch {
      app.say("copyWalletMessage", "We could not copy it. Select the address above and copy it yourself.", "error");
    }
  });

  app.onClick("copyButton", "copyMessage", "Copying...", async () => {
    try {
      await navigator.clipboard.writeText(app.$("successHash").textContent);
      app.say("copyMessage", "Copied.", "good");
    } catch {
      app.say("copyMessage", "We could not copy it. Select the code above and press Ctrl+C.", "error");
    }
  });
})();
