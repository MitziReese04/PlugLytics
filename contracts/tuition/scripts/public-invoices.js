// Registers 30 sample invoices of 5 XLM on Testnet for the public link (/pay).
// Run in contracts/tuition:
//   node scripts/public-invoices.js        shows the price and the wallet balance, sends nothing
//   node scripts/public-invoices.js send   registers them
// Safe to run again: it continues where it stopped.
const { HORIZON_URL, NETWORK, WALLETS, XLM, stellar, publicKey, rpc, invoke, newInvoiceId, requireState, saveState, main } = require("./lib");

const COUNT = 30;
const AMOUNT = 5n * XLM;
const MAX_TOTAL = 2000; // The most we agree to pay for all of them, in test XLM.

async function balanceOf(address) {
  const response = await fetch(`${HORIZON_URL}/accounts/${address}`);
  if (!response.ok) throw new Error(`Horizon answered ${response.status} for the wallet balance`);
  return Number((await response.json()).balances.find((item) => item.asset_type === "native").balance);
}

main(async () => {
  const state = requireState();
  const list = [...(state.publicInvoices || [])];
  while (list.length < COUNT) list.push({ id: newInvoiceId() });
  const missing = list.filter((invoice) => !invoice.hash);
  if (missing.length === 0) return console.log(`All ${COUNT} public invoices are registered.`);

  const call = (id) => ["register_invoice", "--invoice_id", id, "--asset", state.assets.XLM, "--amount_due", AMOUNT];
  const { stdout: xdr } = await stellar("contract", "invoke", "--id", state.contractId, "--source-account", WALLETS.admin,
    ...NETWORK, "--build-only", "--", ...call(missing[0].id).map(String));
  const simulation = await rpc("simulateTransaction", { transaction: xdr });
  if (simulation.error) throw new Error(`Registering would fail:\n${simulation.error}`);
  const each = Number(simulation.minResourceFee) / Number(XLM);
  const total = each * missing.length;
  const admin = await publicKey(WALLETS.admin);
  const before = await balanceOf(admin);
  console.log(`${missing.length} invoices, up to ${each.toFixed(2)} each, ${total.toFixed(2)} in total. The admin wallet has ${before.toFixed(2)} test XLM.`);
  if (total > MAX_TOTAL) throw new Error(`STOPPED: that is more than ${MAX_TOTAL} test XLM. Nothing was sent.`);
  if (total + 20 > before) throw new Error("STOPPED: the admin wallet does not have enough test XLM. Nothing was sent.");
  if (process.argv[2] !== "send") return console.log("Nothing was sent. Add \"send\" to register them.");

  state.publicInvoices = list;
  saveState(state);
  let spent = 0;
  for (const invoice of missing) {
    const { hash, fee } = await invoke(`Public invoice ${list.indexOf(invoice) + 1} ${invoice.id}`, MAX_TOTAL - spent,
      state.contractId, WALLETS.admin, ...call(invoice.id));
    invoice.hash = hash;
    spent += Number(fee);
    saveState(state);
  }
  console.log(`Done. Spent ${spent.toFixed(2)} test XLM. The admin wallet has ${(await balanceOf(admin)).toFixed(2)} left.`);
});
