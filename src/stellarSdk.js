// Loads the Stellar SDK. Always use this, never require("@stellar/stellar-sdk").
//
// The SDK depends on packages that are ES modules only. require() can load those only when
// Node's "require(esm)" is on. It is off on some hosts, such as Vercel, and then require()
// fails with ERR_REQUIRE_ESM. import() works everywhere. Node remembers the loaded SDK.
//
// Jest cannot run import(), so tests that need the real SDK start plain Node.
const loadStellarSdk = () => import("@stellar/stellar-sdk");

module.exports = { loadStellarSdk };
