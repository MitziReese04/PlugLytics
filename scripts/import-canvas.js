// Imports Canvas courses into the PlugLytics database. Only reads from Canvas.
//   npm run import:canvas [-- <course id> ...]
// Without course IDs it uses CANVAS_COURSE_IDS. Safe to run again: rows are updated.
require("dotenv").config();
const db = require("../src/db");
const { canvasClient, canvasSettings } = require("../src/canvas/client");
const { importCourses } = require("../src/canvas/importer");

async function main() {
  const settings = canvasSettings();
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : settings.courseIds;
  const results = await importCourses(db, canvasClient(settings), ids);
  for (const row of results) {
    if (!row.ok) { console.error(`FAIL  course ${row.id}: ${row.error}`); process.exitCode = 1; continue; }
    console.log(`OK    course ${row.id}: ${Object.entries(row.counts).map(([key, value]) => `${value} ${key}`).join(", ")}`);
    for (const warning of row.warnings) console.warn(`      ${warning}`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
