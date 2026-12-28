// Run by tests/vercel-app.test.js with plain Node, because Jest cannot load the Stellar SDK.
// Starts the real website like Vercel does, and prints what the invoice pages answer.
// Usage: node helpers-vercel-app.js <database copy> <working|sdk-broken|network-down>
const [databasePath, mode] = process.argv.slice(2);
Object.assign(process.env, {
  VERCEL: "1", DATABASE_PATH: databasePath, STELLAR_ENV: "sandbox", STELLAR_RPC_URL: "https://rpc.test",
  CONTRACT_INVOICE_SECRET: "vercel-test-".padEnd(40, "x"), WALLETCONNECT_ENABLED: "false",
  SANDBOX_MERCHANT_PUBLIC_KEY: `G${"A".repeat(55)}`, SANDBOX_MERCHANT_SECRET_KEY: `S${"A".repeat(55)}`, SANDBOX_WEBHOOK_SIGNING_SECRET: "webhook-test",
});

// A stand-in network: nothing outside this computer is contacted.
const realFetch = globalThis.fetch;
const outside = [];
globalThis.fetch = async (input, options) => {
  const url = new URL(input.url || input);
  if (url.hostname === "localhost") return realFetch(input, options);
  outside.push(url.hostname);
  if (url.hostname !== "rpc.test" || mode === "network-down") throw new Error("no network in this test");
  const { id, method } = JSON.parse(options && options.body ? options.body : await input.text());
  if (method !== "getLedgerEntries") throw new Error(`unexpected question: ${method}`);
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: { entries: [], latestLedger: 100 } }), { headers: { "content-type": "application/json" } });
};

if (mode === "sdk-broken") {
  require("../src/stellarSdk").loadStellarSdk = async () => { throw Object.assign(new Error("test: the SDK is broken"), { code: "ERR_REQUIRE_ESM" }); };
}
const app = require("../src/app");
const { sendRefundPayment, TESTNET_PASSPHRASE } = require("../src/stellarRefundSigner");
const WALLET = require("../contracts/tuition/testnet.json").admin;

const server = app.listen(0, async () => {
  const call = async (path, token, body) => {
    const response = await fetch(`http://localhost:${server.address().port}/api/v1${path}`, {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
    const json = await response.json();
    return { status: response.status, code: json.error && json.error.code, message: json.error && json.error.message, data: json.data, contract: json.meta && json.meta.contract };
  };
  const list = ({ data, ...rest }) => ({ ...rest, rows: data && data.length });
  const only = ({ status, code, message }) => ({ status, code, message });
  const login = async (name) => (await call("/auth/login", null, { email: `${name}@pluglytics.local`, password: "Demo123!" })).data.token;

  const student = await login("student");
  const admin = await login("admin");
  const studentList = await call("/payments/invoices", student);
  const { id } = studentList.data.find((invoice) => invoice.status === "due");
  const result = {
    requireEsm: process.features.require_module,
    studentList: list(studentList),
    adminList: list(await call("/invoices", admin)),
    contractPayment: only(await call(`/contract-payments/${id}/prepare`, student, { walletAddress: WALLET })),
    memoPayment: only(await call("/payments", student, { invoiceId: id, asset: "XLM" })),
    // The key is not valid, so this stops before anything could be sent.
    refund: await sendRefundPayment({ networkPassphrase: TESTNET_PASSPHRASE, merchantSecretKey: "not a key" }).catch((error) => ({ message: error.message, definite: error.definite })),
    outside: [...new Set(outside)],
  };
  console.log(JSON.stringify(result));
  process.exit(0);
});
