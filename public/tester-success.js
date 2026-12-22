// Step 5: after a payment, show the transaction hash, a copy button and a Stellar Expert link.
(function () {
  const app = window.TesterApp;
  const { explorerUrl } = window.TesterConfig;

  app.on("paid", () => {
    const hash = app.state.paidHash;
    app.text("successHash", hash);
    app.$("successLink").href = `${explorerUrl}/tx/${hash}`;
    app.show("stepSuccess", true);
    app.done("stepSuccess", true);
    app.$("stepSuccess").scrollIntoView({ behavior: "smooth", block: "center" });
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
