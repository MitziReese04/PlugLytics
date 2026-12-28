// Builds data/pluglytics.db, the demo database that is saved in Git and used by the live
// website. It is made from scratch, so nothing from your own tests can get into it.
// Run it only when the demo data itself must change: npm run build:demo
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3");

const target = path.join(__dirname, "../data/pluglytics.db");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pluglytics-demo-"));
const fresh = path.join(folder, "demo.db");

try {
  execFileSync(process.execPath, [path.join(__dirname, "seed.js")], { env: { ...process.env, DATABASE_PATH: fresh }, stdio: "ignore" });
  const db = new Database(fresh);
  db.pragma("journal_mode = DELETE"); // One complete file, without -wal and -shm.
  db.exec("VACUUM");
  db.close();
  fs.copyFileSync(fresh, target);
  console.log("Built data/pluglytics.db. Run the tests before you commit it.");
} finally {
  fs.rmSync(folder, { recursive: true, force: true });
}
