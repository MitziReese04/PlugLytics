const { execFileSync } = require("child_process");
const path = require("path");

// Jest cannot load the Stellar SDK, so plain Node runs these checks and tells us each result.
const output = execFileSync(process.execPath, [path.join(__dirname, "helpers-contract-client.js")], { encoding: "utf8" });
const results = JSON.parse(output.trim().split("\n").pop());

describe("contract client", () => {
  test("all checks ran", () => expect(results).toHaveLength(12));
  test.each(results.map(({ name, error }) => [name, error]))("%s", (name, error) => expect(error).toBeNull());
});
