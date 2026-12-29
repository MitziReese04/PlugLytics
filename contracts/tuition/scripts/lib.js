// Shared helpers for the contract scripts. TESTNET ONLY: the network is fixed here.
// Wallets are used by name. Their secret keys stay in the Stellar CLI's own folder
// and are never read, printed or saved by these scripts.
const { execFile } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const CONTRACT_DIR = path.join(__dirname, "..");
const STATE_FILE = path.join(CONTRACT_DIR, "testnet.json");
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const NETWORK = ["--rpc-url", RPC_URL, "--network-passphrase", "Test SDF Network ; September 2015"];
const WALLETS = { admin: "pluglytics-admin", treasury: "pluglytics-treasury", student: "pluglytics-student" };
const XLM = 10_000_000n; // 1 XLM in its smallest unit

function run(program, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(program, args, { cwd: CONTRACT_DIR, maxBuffer: 20 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) reject(new Error(`${program} ${args.slice(0, 3).join(" ")} failed:\n${stderr || error.message}`));
      else resolve({ stdout: stdout.trim(), stderr });
    });
  });
}

const stellar = (...args) => run("stellar", args);
const publicKey = async (wallet) => (await stellar("keys", "public-key", wallet)).stdout;

// How much XLM a wallet has.
async function balanceOf(address) {
  const response = await fetch(`${HORIZON_URL}/accounts/${address}`);
  if (!response.ok) throw new Error(`Horizon answered ${response.status} for the wallet balance`);
  return Number((await response.json()).balances.find((item) => item.asset_type === "native").balance);
}

async function rpc(method, params) {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await response.json();
  if (body.error) throw new Error(`Testnet ${method} failed: ${body.error.message}`);
  return body.result;
}

// Asks Testnet for the price first, and stops if it is above maxFee (in XLM).
// Then sends the transaction, and checks on Testnet that it was successful.
// priceXdr: the unsigned transaction to price, when the CLI cannot build it itself.
async function send(name, maxFee, args, priceXdr) {
  const split = args.includes("--") ? args.indexOf("--") : args.length;
  const xdr = priceXdr || (await stellar(...args.slice(0, split), "--build-only", ...args.slice(split))).stdout;
  const simulation = await rpc("simulateTransaction", { transaction: xdr });
  if (simulation.error) throw new Error(`${name} would fail, so it was not sent:\n${simulation.error}`);
  const price = Number(simulation.minResourceFee) / Number(XLM);
  if (price > maxFee) {
    throw new Error(`STOPPED: ${name} would cost up to ${price.toFixed(2)} XLM. The limit is ${maxFee} XLM. Nothing was sent.`);
  }
  const { stdout, stderr } = await stellar(...args);
  const hashes = [...stderr.matchAll(/(?:transaction: |\/tx\/)([0-9a-f]{64})/g)].map((m) => m[1]);
  if (hashes.length === 0) throw new Error(`${name}: no transaction hash found in the output:\n${stderr}`);
  const hash = hashes[hashes.length - 1];
  const { fee } = await confirm(hash);
  console.log(`${name}: confirmed, fee ${fee} XLM, ${hash}`);
  return { hash, fee, result: stdout };
}

const invoke = (name, maxFee, id, wallet, fn, ...args) =>
  send(name, maxFee, ["contract", "invoke", "--id", id, "--source-account", wallet, ...NETWORK, "--", fn, ...args.map(String)]);

// Reads from the contract without sending a transaction.
async function read(id, wallet, fn, ...args) {
  const { stdout } = await stellar(
    "contract", "invoke", "--id", id, "--source-account", wallet, ...NETWORK, "--send=no", "--", fn, ...args.map(String));
  return JSON.parse(stdout);
}

// Asks Testnet for the transaction. Fails unless it is there and was successful.
async function confirm(hash) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await fetch(`${HORIZON_URL}/transactions/${hash}`);
    if (response.ok) {
      const tx = await response.json();
      if (tx.successful !== true) throw new Error(`Transaction ${hash} failed on Testnet`);
      return { ledger: tx.ledger, date: tx.created_at, fee: (Number(tx.fee_charged) / Number(XLM)).toFixed(7) };
    }
    if (response.status !== 404) throw new Error(`Horizon answered ${response.status} for ${hash}`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`Transaction ${hash} was not found on Testnet`);
}

// A random invoice ID such as PL-7K3M9QXA. Leaves out 0, 1, I and O, which are easy to mix up.
function newInvoiceId() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `PL-${Array.from({ length: 8 }, () => letters[crypto.randomInt(letters.length)]).join("")}`;
}

// testnet.json holds public details only: contract ID, addresses and transaction hashes.
const loadState = () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : null);
const saveState = (state) => fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);

function requireState() {
  const state = loadState();
  if (!state || !state.contractId) throw new Error("Deploy the contract first: node scripts/deploy.js");
  return state;
}

function main(fn) {
  fn().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  CONTRACT_DIR, RPC_URL, HORIZON_URL, NETWORK, WALLETS, XLM, run, stellar, publicKey, balanceOf, rpc, send, invoke, read, confirm, newInvoiceId,
  loadState, saveState, requireState, main,
};
