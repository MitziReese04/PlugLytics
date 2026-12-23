// Shows when the contract's stored data must be renewed. Reads only; sends nothing.
// Run in contracts/tuition: node scripts/expiry.js
const { Address, Contract, nativeToScVal, xdr } = require("@stellar/stellar-sdk");
const { rpc, requireState, main } = require("./lib");

const HORIZON_LEDGERS = "https://horizon-testnet.stellar.org/ledgers";

async function closeTime(ledger) {
  const response = await fetch(`${HORIZON_LEDGERS}/${ledger}`);
  if (!response.ok) throw new Error(`Horizon answered ${response.status} for ledger ${ledger}`);
  return Date.parse((await response.json()).closed_at);
}

// The last ledger is exact. The date is worked out from the speed of the last 10,000 ledgers.
async function expiries(state) {
  const invoiceKey = (id) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(state.contractId).toScAddress(),
    key: xdr.ScVal.scvVec([nativeToScVal("Invoice", { type: "symbol" }), nativeToScVal(id, { type: "string" })]),
    durability: xdr.ContractDataDurability.persistent,
  }));
  const keys = {
    "Contract code": xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(state.wasmHash, "hex") })),
    "Contract settings": new Contract(state.contractId).getFootprint(),
  };
  for (const { id } of [...state.sampleInvoices, ...(state.publicInvoices || [])]) keys[`Invoice ${id}`] = invoiceKey(id);

  const names = Object.keys(keys);
  const encoded = names.map((name) => keys[name].toXDR("base64"));
  const { entries, latestLedger } = await rpc("getLedgerEntries", { keys: encoded });
  const recent = latestLedger - 5; // Horizon can be a few ledgers behind.
  const [end, start] = await Promise.all([closeTime(recent), closeTime(recent - 10000)]);
  const msPerLedger = (end - start) / 10000;
  return names.map((name, index) => {
    const entry = entries.find((item) => item.key === encoded[index]);
    if (!entry) throw new Error(`${name} was not found on Testnet`);
    const ledger = entry.liveUntilLedgerSeq;
    return { name, ledger, date: new Date(end + (ledger - recent) * msPerLedger) };
  });
}

module.exports = { expiries };

if (require.main === module) {
  main(async () => {
    for (const { name, ledger, date } of await expiries(requireState())) {
      console.log(`${name}: ledger ${ledger}, about ${date.toISOString().slice(0, 16).replace("T", " ")} UTC`);
    }
  });
}
