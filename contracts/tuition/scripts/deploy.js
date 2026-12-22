// Builds the contract and deploys it to Stellar Testnet, once.
// Run in contracts/tuition: node scripts/deploy.js
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { rpc: { Server }, Address, Operation, TransactionBuilder, xdr } = require("@stellar/stellar-sdk");
const { RPC_URL, NETWORK, WALLETS, stellar, publicKey, send, read, loadState, saveState, main } = require("./lib");

// Circle's Testnet USDC: https://developers.circle.com/stablecoins/usdc-contract-addresses
const USDC = "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";


// The most we agree to pay, in test XLM.
const MAX_FEE = { upload: 4000, deploy: 150 };

// The CLI cannot build this transaction for a price check, so it is built here. Never signed or sent.
async function deployXdr({ admin, treasury, assets, wasmHash }) {
  const source = await new Server(RPC_URL).getAccount(admin);
  const address = (value) => new Address(value).toScVal();
  return new TransactionBuilder(source, { fee: "100", networkPassphrase: NETWORK[3] })
    .addOperation(Operation.createCustomContract({
      address: new Address(admin),
      wasmHash: Buffer.from(wasmHash, "hex"),
      constructorArgs: [address(admin), address(treasury), xdr.ScVal.scvVec(Object.values(assets).map(address))],
    }))
    .setTimeout(60)
    .build()
    .toXDR();
}

main(async () => {
  let state = loadState();
  if (state && state.contractId) {
    throw new Error("testnet.json already has a contract ID, so the contract is already deployed. Nothing was changed.");
  }

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "pluglytics-wasm-"));
  await stellar("contract", "build", "--out-dir", outDir);
  const wasm = path.join(outDir, "pluglytics_tuition.wasm");
  const bytes = fs.readFileSync(wasm);
  if (bytes.includes(os.userInfo().username)) throw new Error("The contract file contains your computer user name.");
  const wasmHash = crypto.createHash("sha256").update(bytes).digest("hex");

  // Upload the code once, even if a later step stopped last time.
  if (!state || state.wasmHash !== wasmHash) {
    const [admin, treasury, student] = await Promise.all(Object.values(WALLETS).map(publicKey));
    const assetId = async (asset) => (await stellar("contract", "id", "asset", "--asset", asset, ...NETWORK)).stdout;
    const assets = { XLM: await assetId("native"), USDC: await assetId(USDC) };
    const name = "Upload contract code";
    const upload = await send(name, MAX_FEE.upload,
      ["contract", "upload", "--wasm", wasm, "--source-account", WALLETS.admin, ...NETWORK]);
    if (upload.result !== wasmHash) throw new Error(`Testnet returned a different code hash: ${upload.result}`);
    state = { network: "testnet", wasmHash, admin, treasury, student, assets, transactions: [], sampleInvoices: [] };
    state.transactions.push({ name, hash: upload.hash });
    saveState(state);
  }

  const { admin, treasury, assets } = state;
  const name = "Deploy contract (constructor)";
  const deploy = await send(name, MAX_FEE.deploy,
    ["contract", "deploy", "--wasm-hash", wasmHash, "--source-account", WALLETS.admin, ...NETWORK,
      "--", "--admin", admin, "--treasury", treasury, "--assets", JSON.stringify(Object.values(assets))],
    await deployXdr(state));
  state.contractId = deploy.result;
  state.transactions.push({ name, hash: deploy.hash });
  saveState(state);

  const config = await read(state.contractId, WALLETS.admin, "get_config");
  if (config.admin !== admin || config.treasury !== treasury) throw new Error("The deployed settings are wrong.");
  console.log(`Deployed: ${state.contractId}`);
});
