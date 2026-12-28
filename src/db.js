const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const config = require("./config");

// Resolve relative paths from the project root, so scripts and the server agree.
const projectRoot = path.resolve(__dirname, "..");
const dbPath = path.isAbsolute(config.databasePath)
  ? config.databasePath
  : path.resolve(projectRoot, config.databasePath);

// The demo database that the live website starts from. It is saved in Git, so nobody may
// use it for testing: local test data could be committed by accident.
const demoPath = path.join(projectRoot, "data", "pluglytics.db");
if (path.resolve(dbPath) === demoPath && !process.env.VERCEL) {
  throw new Error("data/pluglytics.db is the shared demo database, so it is protected. Remove DATABASE_PATH from your .env file to use your own copy (data/local.db).");
}

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

// Vercel and a new computer start with a copy of the demo database.
if (
  (process.env.VERCEL || path.resolve(dbPath) === path.join(projectRoot, "data", "local.db")) &&
  (!fs.existsSync(dbPath) || fs.statSync(dbPath).size === 0)
) {
  try {
    fs.writeFileSync(
      dbPath,
      fs.readFileSync(demoPath)
    );
  } catch (err) {
    console.error("Could not copy seeded database:", err.message);
  }
}

const db = new Database(dbPath);
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");

module.exports = db;
