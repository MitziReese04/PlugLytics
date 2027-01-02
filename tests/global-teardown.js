// Deletes the temporary database of tests/global-setup.js.
const fs = require("fs");

module.exports = async () => {
  try {
    fs.rmSync(process.env.TEST_DATABASE_FOLDER, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    // Windows can still hold the file. It is in the temporary folder, so it does no harm.
  }
};
