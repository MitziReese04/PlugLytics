const { execFileSync } = require("child_process");
const path = require("path");

// Jest cannot load the Stellar SDK, so plain Node runs these checks and tells us each result.
// They run twice, because some hosts (such as Vercel) turn require() of ES modules off.
describe.each([
  ["with require(esm)", []],
  ["without require(esm)", ["--no-experimental-require-module"]],
])("contract client, %s", (mode, flags) => {
  const output = execFileSync(process.execPath, [...flags, path.join(__dirname, "helpers-contract-client.js")], { encoding: "utf8" });
  const results = JSON.parse(output.trim().split("\n").pop());

  test("all checks ran", () => expect(results).toHaveLength(14));
  test.each(results.map(({ name, error }) => [name, error]))("%s", (name, error) => expect(error).toBeNull());
});
