const app = require("./app");
const config = require("./config");
const { startWebhookWorker } = require("./webhookDelivery");
const { startReconciliationWorker } = require("./stellarReconcile");
const { startWatcher } = require("./contract/watcher");
const { startReportWorker } = require("./contract/reports");
const db = require("./db");
const { canvasClient, canvasSettings } = require("./canvas/client");
const { startCanvasSync } = require("./canvas/importer");

app.listen(config.port, () => {
  console.log(`PlugLytics API listening on http://localhost:${config.port}`);
  // Sends queued webhooks every 15 seconds and right after new events.
  startWebhookWorker();
  // Finds payments in the tuition contract every 5 seconds.
  startWatcher();
  // Compares every finished day (UTC) with the contract, also days that were missed.
  startReportWorker();
  // Daily (yesterday, after midnight UTC) and weekly (last week, on Monday) reconciliation.
  startReconciliationWorker();
  // Imports the courses in CANVAS_COURSE_IDS now and every 24 hours. Off when not set.
  startCanvasSync(db, { settings: canvasSettings(), createClient: canvasClient });
});
