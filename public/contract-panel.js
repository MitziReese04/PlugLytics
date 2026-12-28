// Shared by the admin's Register panel and the student's Pay panel: messages, details,
// one step at a time, and waiting for the network's answer.
(function (root) {
  const CHECK_EVERY_MS = 3000;
  const WAIT_FOR_RESULT_MS = 90000;
  const pauseFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const escape = (value) => String(value).replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

  // "12.5000000" -> "12.5"
  const shortAmount = (amount) => String(amount).replace(/\.?0+$/, "") || "0";

  // ids: { message, details, buttons: [...] }
  function createSteps({ element, ids, onError, pause = pauseFor }) {
    let turn = 0; // Goes up when the panel shows something else, so late answers are ignored.

    function say(text, isError = false) {
      element(ids.message).textContent = text;
      element(ids.message).classList.toggle("widget-error", isError);
    }

    // rows: [label, value, optional link]
    function show(rows) {
      element(ids.details).innerHTML = rows.map(([label, value, link]) => {
        const text = `<code>${escape(value)}</code>`;
        return `<div class="payment-detail"><dt>${escape(label)}</dt><dd>${link ? `<a href="${escape(link)}" target="_blank" rel="noopener">${text}</a>` : text}</dd></div>`;
      }).join("");
    }

    function busy(isBusy) {
      for (const id of ids.buttons) element(id).disabled = isBusy;
    }

    function restart() {
      turn += 1;
      busy(false);
    }

    // Runs one step. While it runs the buttons are off, so nothing can be sent twice.
    async function step(text, work) {
      const mine = turn;
      const current = () => mine === turn;
      busy(true);
      say(text);
      try {
        await work(current);
      } catch (error) {
        if (current()) await onError(error);
      } finally {
        if (current()) busy(false);
      }
    }

    // Asks again and again until isFinished(answer) is true. Returns that answer, or null when
    // the network never told us. A failed question is not an answer.
    async function waitFor(ask, isFinished, current, limitMs = WAIT_FOR_RESULT_MS) {
      for (let waited = 0; waited < limitMs && current(); waited += CHECK_EVERY_MS) {
        await pause(CHECK_EVERY_MS);
        const answer = await ask().catch(() => null);
        if (answer && isFinished(answer)) return answer;
      }
      return null;
    }

    return { say, show, restart, step, waitFor };
  }

  const api = { createSteps, escape, shortAmount };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractPanel = api;
})(typeof window !== "undefined" ? window : globalThis);
