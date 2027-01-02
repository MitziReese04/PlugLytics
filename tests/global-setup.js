// Runs once before all tests. Tests empty the payment tables, so they always get their own
// temporary copy of the demo database. Your own database (data/local.db) is never used, also
// not when DATABASE_PATH points to it.
const fs = require("fs");
const os = require("os");
const path = require("path");

const PREFIX = "pluglytics-tests-";
const HOUR = 60 * 60 * 1000;

// On Windows the last copy can still be open when the tests end, so the next run deletes it.
function deleteOldCopies() {
  for (const name of fs.readdirSync(os.tmpdir()).filter((item) => item.startsWith(PREFIX))) {
    const folder = path.join(os.tmpdir(), name);
    try {
      if (Date.now() - fs.statSync(folder).mtimeMs > HOUR) fs.rmSync(folder, { recursive: true, force: true });
    } catch (error) {
      // Somebody else is using it, or it is gone already.
    }
  }
}

module.exports = async () => {
  deleteOldCopies();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX));
  process.env.DATABASE_PATH = path.join(folder, "tests.db");
  process.env.TEST_DATABASE_FOLDER = folder;
  fs.copyFileSync(path.join(__dirname, "../data/pluglytics.db"), process.env.DATABASE_PATH);
};
