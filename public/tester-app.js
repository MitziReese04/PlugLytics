// Shared parts of the tester page: what we know so far, and small helpers for the screen.
(function () {
  const { explain } = window.TesterMessages;
  const listeners = {};
  const $ = (id) => document.getElementById(id);

  const app = {
    state: { address: null, balance: null, invoiceId: null, invoice: null },
    $,
    on: (event, fn) => { (listeners[event] = listeners[event] || []).push(fn); },
    emit: (event) => { for (const fn of listeners[event] || []) fn(); },
    show: (id, visible) => { $(id).hidden = !visible; },
    text: (id, value) => { $(id).textContent = value; },

    // Shows a message in a step. type: "error", "good" or "info". Empty text hides it.
    say(id, text, type = "info") {
      const box = $(id);
      box.textContent = text || "";
      box.className = `tester-message ${type}`;
      box.hidden = !text;
    },

    // Shows the clear message for an error, and keeps the details in the browser console.
    fail(id, error) {
      console.error(error, error && error.detail);
      app.say(id, explain(error), "error");
      if (error && ["LOW_BALANCE", "USDC_LOW_XLM"].includes(error.code)) app.emit("lowBalance");
    },

    // Marks a step as done, or not done yet.
    done(step, isDone) {
      $(step).classList.toggle("done", isDone);
    },

    // Runs a button's work once at a time, and always shows a clear message if it fails.
    onClick(buttonId, messageId, workingText, work) {
      const button = $(buttonId);
      button.addEventListener("click", async () => {
        if (button.disabled) return;
        const label = button.textContent;
        button.disabled = true;
        button.textContent = workingText;
        app.say(messageId, "");
        try {
          await work();
        } catch (error) {
          app.fail(messageId, error);
        } finally {
          button.disabled = false;
          if (button.textContent === workingText) button.textContent = label;
        }
      });
    },
  };

  window.TesterApp = app;
})();
