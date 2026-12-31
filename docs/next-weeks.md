# What is left

Updated on December 31, 2026. Everything stays on Stellar **Testnet**.

## Week 2

Week 2 is merged and live on the website. The proof is in [week2-evidence.md](./week2-evidence.md). It has screenshots of a real wallet, a real phone and an admin registering an invoice. A real phone also paid with our QR code, through a SEP-7 link in Albedo ([how we solved it](./week2-evidence.md#solved-sep-7-on-a-real-phone)).

These settings are in Vercel, under Settings > Environment Variables. They work only after a new deployment:

| Setting | Value |
| --- | --- |
| `CONTRACT_INVOICE_SECRET` | The private code. It is set. Never change it, and never share it in GitHub or a group chat |
| `WALLETCONNECT_ENABLED` | `true`, or leave it out to keep WalletConnect off. It is off now |
| `WALLETCONNECT_PROJECT_ID` | The public project ID, only when WalletConnect is on |

## Week 3

- Compare our records with the contract every day (reconciliation).
- Save the fingerprint (hash) of each report in the contract automatically.

## Week 4

- Refunds of contract payments. Today they are only possible with the contract's own scripts.
- Remove the secret key from the server.
- Move to Render with one permanent database. Until then, on Vercel:
  - each copy of the website has its own database, so finance totals can miss payments, and a memo request made on one copy is not visible on another;
  - the watcher runs only when somebody opens a page that needs it;
  - webhooks for contract payments are not sent.

## Keep in mind

- **Storage on Testnet ends.** The dates are estimates, checked on December 31, 2026. **The dashboard invoices end first: from January 28, 2027, about 8:45 AM (Philippine time).** The contract code, its settings and the `/pay` invoices last until the end of January 31, 2027 (Philippine time). Renew everything by January 26. New invoices last about 30 days after registration.
- **Phone payments (SEP-7).** The new QR code opens our page on the phone, and that page opens the payment link in Albedo. A real Android phone with Chrome paid this way on December 31, 2026 ([transaction](https://stellar.expert/explorer/testnet/tx/b162c0a5810b2d715b6857f0b6a17b133476b393c4bad84deb6c44af2662b174)). That payment was in XLM. The same phone also paid 5 USDC this way ([transaction](https://stellar.expert/explorer/testnet/tx/c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe)). Not tested yet: an iPhone. Check again later if the Varial app can open the link ([request #709](https://github.com/stellar/freighter-mobile/issues/709)).
- **USDC in the guide and on the phone page.** Paid with a real wallet on a laptop and with a real Android phone, on December 31, 2026. Not tested yet: an iPhone, and closing Albedo in the middle of **Allow USDC** on a real phone ([how it works](./stellar/contract-payments.md#invoices-in-usdc-two-more-steps)).
- **WalletConnect.** It is off, and it has no button for now. It has its own license, which is not open source ([how to turn it off or replace it](./stellar/contract-payments.md#walletconnect-turn-off-replace-or-remove)).
- `GET /payments` lists memo payments only. One contract payment can be looked up by its ID.

## Before the final version

- Contract tests on GitHub: set up in `.github/workflows/ci.yml` on December 31, 2026. After the first push, check that they pass there, and update row 55 in [test-scenarios.md](./test-scenarios.md). Our SOW needs it.
- Before any real use, stop strangers from blocking an invoice by making tiny payments from 10 wallets.
