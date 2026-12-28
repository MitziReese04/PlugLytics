const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// The live website once failed because Vercel turns off require() of ES modules, and the
// Stellar SDK needs that. These tests start the real app with it off and on.
const root = path.join(__dirname, "..");
const MODES = [["off", ["--no-experimental-require-module"]], ["on", []]];

let folder;
beforeAll(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), "pluglytics-vercel-")); });
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

function start(flags, mode) {
  const database = path.join(folder, `${flags.length}-${mode}.db`);
  fs.copyFileSync(path.join(root, "data/pluglytics.db"), database);
  const run = spawnSync(process.execPath, [...flags, path.join(__dirname, "helpers-vercel-app.js"), database, mode], { cwd: root, encoding: "utf8", timeout: 30000 });
  if (run.status !== 0) throw new Error(`The app did not start: ${run.stderr}`);
  return { ...JSON.parse(run.stdout.trim().split("\n").pop()), log: run.stderr };
}

describe.each(MODES)("on Vercel, with require(esm) %s", (name, flags) => {
  test("both invoice lists open, and the contract is checked", () => {
    const result = start(flags, "working");
    expect(result.requireEsm).toBe(name === "on");
    for (const list of [result.studentList, result.adminList]) {
      expect(list).toMatchObject({ status: 200, contract: { enabled: true, available: true } });
      expect(list.rows).toBeGreaterThan(0);
    }
    expect(result.contractPayment).toMatchObject({ status: 409, code: "NOT_REGISTERED" });
    expect(result.memoPayment.status).toBe(201);
    expect(result.refund.message).toContain("not a valid Stellar secret key"); // So the SDK was loaded.
    expect(result.outside).toEqual(["rpc.test"]);
    expect(result.log).not.toContain("[error]");
  }, 40000);

  test.each([
    ["sdk-broken", "ERR_REQUIRE_ESM"],
    ["network-down", "no network in this test"],
  ])("when the contract part fails (%s), the lists still open and every payment is refused", (mode, reason) => {
    const result = start(flags, mode);
    for (const list of [result.studentList, result.adminList]) {
      expect(list).toMatchObject({ status: 200, contract: { enabled: true, available: false } });
      expect(list.rows).toBeGreaterThan(0);
    }
    expect(result.contractPayment).toMatchObject({ status: 502, code: "CONTRACT_UNAVAILABLE" });
    expect(result.memoPayment).toMatchObject({ status: 503, code: "CONTRACT_UNAVAILABLE" });
    expect(result.log).toContain(reason);
    expect(result.log).not.toContain("vercel-test-");
    if (mode === "sdk-broken") expect(result.refund).toEqual({ message: "Refunds are not working right now. Nothing was sent.", definite: true });
  }, 40000);
});

test("only src/stellarSdk.js loads the Stellar SDK", () => {
  const files = fs.readdirSync(path.join(root, "src"), { recursive: true }).filter((file) => file.endsWith(".js"));
  const loads = files.filter((file) => /(require|import)\(\s*["'`]@stellar\/stellar-sdk/.test(fs.readFileSync(path.join(root, "src", file), "utf8").replace(/^\s*\/\/.*$/gm, "")));
  expect(loads).toEqual(["stellarSdk.js"]);
});
