// Settings for payments through the tuition contract. Stellar TESTNET only.
// Everything in testnet.json is public. No wallet secret key is used here.
const deployed = require("../../contracts/tuition/testnet.json");

const MIN_SECRET_LENGTH = 32;
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"; // Circle, Testnet

class ContractConfigError extends Error {}

const read = (env, name) => (typeof env[name] === "string" ? env[name].trim() : "");

// Read each time, like the other Stellar settings. Never logs or returns the private code
// in an error message.
function loadContractConfig(env = process.env) {
  const secret = read(env, "CONTRACT_INVOICE_SECRET");
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new ContractConfigError(`CONTRACT_INVOICE_SECRET must be set to a private code of at least ${MIN_SECRET_LENGTH} characters`);
  }
  const stellarEnv = read(env, "STELLAR_ENV").toLowerCase();
  if (deployed.network !== "testnet" || (stellarEnv && stellarEnv !== "sandbox")) {
    throw new ContractConfigError("Contract payments work only on Stellar Testnet (STELLAR_ENV=sandbox)");
  }
  return Object.freeze({
    environment: "sandbox",
    networkPassphrase: NETWORK_PASSPHRASE,
    rpcUrl: read(env, "STELLAR_RPC_URL") || "https://soroban-testnet.stellar.org",
    contractId: deployed.contractId,
    admin: deployed.admin,
    treasury: deployed.treasury,
    assets: Object.freeze({ XLM: deployed.assets.XLM, USDC: deployed.assets.USDC }),
    usdcIssuer: USDC_ISSUER,
    secret,
  });
}

// null when contract payments are not set up. Memo payments work without them.
function contractConfigOrNull(env = process.env) {
  try {
    return loadContractConfig(env);
  } catch (error) {
    if (error instanceof ContractConfigError) return null;
    throw error;
  }
}

// Lets a phone wallet connect through WalletConnect. null = off: the option is hidden and the
// page never loads their file. The ID is public, not a secret.
function walletConnectProjectId(env = process.env) {
  if (read(env, "WALLETCONNECT_ENABLED") !== "true") return null;
  const id = read(env, "WALLETCONNECT_PROJECT_ID");
  return /^[0-9a-f]{32}$/.test(id) ? id : null;
}

module.exports = { walletConnectProjectId, ContractConfigError, loadContractConfig, contractConfigOrNull, USDC_ISSUER };
