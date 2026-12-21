// Creates any missing tables, indexes, views and triggers from src/schema.sql.
// Unlike `npm run seed`, it never deletes or replaces data, so it is safe to run
// on every start of a production server.
//
// It also adds the Canvas columns to older databases (see src/canvasMetrics.js).
// Limitation: schema.sql only uses CREATE ... IF NOT EXISTS, so any other change to
// a table that already exists still needs a hand-written migration. TODO: add versioned migrations before the pilot.
const fs = require("fs");
const path = require("path");
const db = require("../src/db");
const { ensureCanvasColumns } = require("../src/canvasMetrics");

const schema = fs.readFileSync(path.resolve(__dirname, "../src/schema.sql"), "utf8");
db.exec(schema);
const added = ensureCanvasColumns(db);
if (added.length) console.log(`Added Canvas columns: ${added.join(", ")}`);
const tables = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get().n;
console.log(`Schema is up to date at ${db.name} (${tables} tables).`);
db.close();
