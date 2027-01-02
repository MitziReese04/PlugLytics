// Admin: daily reports that compare our records with the payment contract, approving a report's
// hash in the admin wallet, and checking a file against the contract.
(function (root) {
  const { createSteps, escape, shortAmount } = typeof module !== "undefined" && module.exports ? require("./contract-panel") : root.ContractPanel;
  const TX = "https://stellar.expert/explorer/testnet/tx/";
  const RESULTS = {
    missing: ["Missing", "The contract has it, but our records do not."],
    extra: ["Extra", "Our records have it, but the contract does not."],
    mismatch: ["Mismatch", "Both have it, but something is not the same."],
    duplicate: ["Duplicate", "Our records have it more than once."],
    matched: ["Matched", ""],
  };
  const KINDS = { payment: "Payment", refund: "Refund", invoice: "Invoice", total: "Invoice total" };
  const many = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const dayText = (date) => `${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" })} (UTC)`;
  const timeText = (time) => `${new Date(time).toLocaleString("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC`;
  const look = (differences) => (differences ? "payment-status-failed" : "payment-status-completed");
  const link = (hash, text) => `<a href="${TX}${escape(hash)}" target="_blank" rel="noopener noreferrer">${escape(text)}<span class="visually-hidden"> (opens Stellar Expert in a new tab)</span></a>`;

  function dayRow({ date, report, problem }) {
    if (!report) return `<tr><td>${escape(dayText(date))}</td><td colspan="4"><span class="payment-status invoice-status-partial">${problem.code === "NOT_MADE_YET" ? "Not made yet" : "Cannot be made"}</span><small>${escape(problem.message)}</small></td></tr>`;
    return `<tr>
      <td>${escape(dayText(date))}${report.version > 1 ? `<small>Version ${escape(report.version)}</small>` : ""}</td>
      <td><span class="payment-status ${look(report.differences)}">${escape(report.headline)}</span></td>
      <td>${escape(many(report.payments, "payment"))}, ${escape(many(report.refunds, "refund"))}</td>
      <td data-label="Hash">${report.anchor ? "Saved" : "Not saved yet"}</td>
      <td class="action-cell"><button type="button" class="outline-button" data-contract-report="${escape(report.id)}" aria-label="View the report of ${escape(dayText(date))}">View</button></td>
    </tr>`;
  }

  const money = (amount, asset) => (amount ? `${escape(shortAmount(amount))} ${escape(asset)}` : `<span class="muted-cell">–</span>`);
  function lineRow(line) {
    const [label] = RESULTS[line.result];
    return `<tr>
      <td><span class="payment-status ${look(line.result !== "matched")}">${label}</span></td>
      <td>${escape(KINDS[line.kind])}<small>${escape(line.contractInvoiceId)}</small><small>${escape(timeText(line.time))}</small></td>
      <td data-label="Our records">${money(line.ourAmount, line.ourAsset)}</td>
      <td data-label="Contract">${money(line.contractAmount, line.contractAsset)}</td>
      <td data-label="What is different">${escape(line.detail) || (line.note ? "" : "–")}${line.note ? `<small>${escape(line.note)}.</small>` : ""}</td>
      <td data-label="Transaction">${line.txHash ? link(line.txHash, `${line.txHash.slice(0, 8)}…`) : `<span class="muted-cell">–</span>`}</td>
    </tr>`;
  }

  // One short line for each kind of difference, only the ones in this report.
  function legendHtml(counts) {
    return Object.entries(RESULTS).filter(([result, [, meaning]]) => meaning && counts[result])
      .map(([result, [label, meaning]]) => `<div><dt>${label} (${escape(counts[result])})</dt><dd>${meaning}</dd></div>`).join("");
  }

  async function sha256(buffer, subtle = root.crypto && root.crypto.subtle) {
    return [...new Uint8Array(await subtle.digest("SHA-256", buffer))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  // What the contract says about a file's hash. hashes: every hash of that day, oldest first.
  function checkText(hash, hashes, date) {
    if (!hashes.length) return [`The contract has no hash for ${dayText(date)}. The report of that day was not approved yet.`, true];
    const found = hashes.filter((item) => item.hash === hash).pop();
    if (!found) return ["Not the same. This file was changed, it is for another day, or it was not approved.", true];
    const newest = hashes[hashes.length - 1].version === found.version;
    return newest ? [`The same. This file is exactly the report that was approved on ${timeText(found.anchoredAt)}.`, false]
      : [`This file is a real report, but an older one (version ${found.version}). A newer version was approved later.`, true];
  }

  function createReports({ api, download, wallet, element, pause, digest = sha256 }) {
    let report = null;
    let address = null;
    let prepared = null;
    let opened = 0;
    let possible = true; // false on a server that cannot make or approve reports.
    const { say, show, restart, step, waitFor } = createSteps({
      element, pause, onError: explain, ids: { message: "contractReportMessage", details: "contractReportDetails", buttons: ["contractReportConnect", "contractReportApprove"] },
    });
    const tell = (text, isError = false) => {
      element("contractReportsMessage").textContent = text;
      element("contractReportsMessage").classList.toggle("widget-error", isError);
    };
    const post = (path, body) => api(`/contract-reports${path}`, { method: "POST", body: JSON.stringify(body) });

    async function load() {
      element("contractReportsSection").hidden = false;
      try {
        const { data, meta } = await api("/contract-reports");
        element("contractReportRows").innerHTML = data.map(dayRow).join("") || `<tr><td colspan="5" class="muted-cell">No reports yet.</td></tr>`;
        element("contractReportsNotice").textContent = meta.problem ? `Reports cannot be made here. ${meta.problem.message}` : "";
        element("contractReportsNotice").hidden = !meta.problem;
        possible = !meta.problem;
        element("contractReportTools").hidden = !possible;
        element("contractReportDate").max = meta.lastFinishedDay;
        if (!element("contractReportDate").value) element("contractReportDate").value = meta.lastFinishedDay;
      } catch (error) {
        element("contractReportRows").innerHTML = "";
        tell(`The reports could not be loaded: ${error.message}`, true);
      }
    }

    function showAnchor(anchor) {
      const rows = [["Hash (SHA-256) of the file", report.hash]];
      if (anchor) {
        rows.push(["Saved in the contract", `${timeText(anchor.anchoredAt)}, version ${anchor.version}`]);
        if (anchor.transactionHash) rows.push(["Transaction", anchor.transactionHash, `${TX}${anchor.transactionHash}`]);
      }
      show(prepared ? [...rows, ["Your wallet", address], ["Network fee", `At most ${shortAmount(prepared.maximumFee)} XLM`]] : rows);
    }

    async function open(id) {
      const mine = (opened += 1);
      restart();
      try {
        const { data } = await api(`/contract-reports/${id}`);
        if (mine !== opened) return;
        report = data;
      } catch (error) {
        if (mine === opened) tell(`The report could not be opened: ${error.message}`, true);
        return;
      }
      prepared = null;
      element("contractReportHeading").textContent = `Report of ${dayText(report.date)}`;
      element("contractReportResult").textContent = report.headline;
      element("contractReportResult").className = `report-result ${look(report.differences)}`;
      element("contractReportSummary").textContent = `The contract had ${many(report.payments, "payment")} and ${many(report.refunds, "refund")} on this day.`;
      element("contractReportLegend").innerHTML = legendHtml(report.counts);
      element("contractReportLines").innerHTML = report.lines.map(lineRow).join("") || `<tr><td colspan="6" class="muted-cell">No payments or refunds on this day.</td></tr>`;
      const isNewest = report.versions[0].id === report.id;
      const canApprove = possible && isNewest && !report.anchor;
      element("contractReportConnect").hidden = !canApprove;
      element("contractReportApprove").hidden = true;
      showAnchor(report.anchor);
      say(canApprove ? "To save this hash in the contract, connect the admin wallet. It must be on Testnet." : possible ? "" : "Reports cannot be approved here.");
      element("contractReportPanel").hidden = false;
      element("contractReportPanel").scrollIntoView({ block: "start" });
    }

    function close() {
      opened += 1;
      restart();
      report = null;
      element("contractReportPanel").hidden = true;
    }

    function explain(error) {
      prepared = null;
      element("contractReportApprove").hidden = true;
      showAnchor(report.anchor);
      say(error.message, true);
    }

    const connect = () => step("Look at your wallet…", async (current) => {
      const connected = await wallet.connect();
      if (!current()) return;
      address = connected;
      say("Checking the report and the fee…");
      const { data } = await post(`/${report.id}/prepare`, { walletAddress: address });
      if (!current()) return;
      prepared = data;
      showAnchor(null);
      element("contractReportApprove").hidden = false;
      say("Check the hash and the fee. Then approve the request in your wallet within 5 minutes.");
    });

    const approve = () => step("Look at your wallet, and approve the request.", async (current) => {
      const { id } = report;
      const signedTransaction = await wallet.sign(prepared.transaction, prepared.walletAddress);
      if (!current()) return;
      say("Sending to Stellar Testnet…");
      const { data } = await post(`/${id}/submit`, { signedTransaction });
      if (!current()) return;
      prepared = null;
      element("contractReportApprove").hidden = true;
      element("contractReportConnect").hidden = true;
      say("Sent. Waiting for Stellar Testnet, usually about 5 seconds…");
      // Only the contract decides if it worked.
      const answer = await waitFor(() => api(`/contract-reports/${id}/anchor?transaction=${data.transactionHash}`), (item) => item.data.anchor || item.data.transactionStatus === "failed", current);
      if (!current()) return;
      if (answer && answer.data.anchor) {
        report.anchor = answer.data.anchor;
        showAnchor(report.anchor);
        say("Done. The hash of this report is saved in the contract.");
        await load();
        return;
      }
      element("contractReportConnect").hidden = false;
      say(answer ? "Stellar Testnet refused it. Nothing was saved. Please try again." : "We do not know the result yet. Wait a minute, then open this report again. Do not approve it twice.", true);
    });

    async function run() {
      const date = element("contractReportDate").value;
      if (!date) return tell("Choose a day first.", true);
      element("contractReportRun").disabled = true;
      tell("Reading Stellar Testnet and comparing. This takes about 15 seconds…");
      try {
        const { data } = await post("/run", { date });
        tell(`${dayText(date)}: ${data.headline}.${data.isNew ? "" : " Nothing changed, so it is the same report."}`, data.differences > 0);
        await load();
        await open(data.id);
      } catch (error) {
        tell(`${dayText(date)}: cannot be made. ${error.message}`, true);
        await load();
      } finally {
        element("contractReportRun").disabled = false;
      }
      return undefined;
    }

    async function save() {
      try {
        await download(`/contract-reports/${report.id}/report.csv`, `contract-report-${report.date}-v${report.version}.csv`);
      } catch (error) {
        say(`The file could not be downloaded: ${error.message}`, true);
      }
    }

    async function check() {
      const message = element("contractCheckMessage");
      const answer = (text, isError) => { message.textContent = text; message.classList.toggle("widget-error", isError); };
      const [file] = element("contractCheckFile").files;
      const date = element("contractCheckDate").value;
      if (!file || !date) return answer("Choose the day of the report and its file.", true);
      element("contractCheckHash").textContent = "";
      answer("Checking…", false);
      try {
        const hash = await digest(await file.arrayBuffer());
        element("contractCheckHash").textContent = hash;
        const { data } = await api(`/contract-reports/hashes?date=${encodeURIComponent(date)}`);
        return answer(...checkText(hash, data, date));
      } catch (error) {
        return answer(`Could not check: ${error.message}`, true);
      }
    }

    element("contractReportRows").addEventListener("click", (event) => {
      const button = event.target.closest("[data-contract-report]");
      if (button) open(Number(button.dataset.contractReport));
    });
    element("contractReportRun").addEventListener("click", run);
    element("contractReportDownload").addEventListener("click", save);
    element("contractReportClose").addEventListener("click", close);
    element("contractReportConnect").addEventListener("click", connect);
    element("contractReportApprove").addEventListener("click", approve);
    element("contractCheckButton").addEventListener("click", check);
    return { load, open, close, run, check };
  }

  const api = { RESULTS, dayRow, lineRow, legendHtml, checkText, sha256, createReports };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContractReports = api;
})(typeof window !== "undefined" ? window : globalThis);
