// Runs before every test file. Your own .env may turn on contract payments, but tests must
// never contact Stellar Testnet. Tests that need the private code set their own.
process.env.CONTRACT_INVOICE_SECRET = "";
