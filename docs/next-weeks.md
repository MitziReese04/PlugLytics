# What is left

Updated on December 30, 2026. Everything stays on Stellar **Testnet**.

## Before Week 2 goes live

1. Pay one XLM and one USDC invoice with a real wallet, and at least one of them from a real phone with [Albedo](./stellar/contract-payments.md#with-albedo-for-phones). Add the transactions and screenshots to [week2-evidence.md](./week2-evidence.md).
2. In Vercel, under Settings > Environment Variables, add:

   | Setting | Value |
   | --- | --- |
   | `CONTRACT_INVOICE_SECRET` | The private code. Share it privately, never in GitHub or a group chat |
   | `WALLETCONNECT_ENABLED` | `true`, or leave it out to keep WalletConnect off |
   | `WALLETCONNECT_PROJECT_ID` | The public project ID, only when WalletConnect is on |

   Settings work only after a new deployment.
3. Merge the pull request with a merge commit, and run "Sync live repo".
4. Register the testers' invoices as an admin. Do this after step 2, because the invoice IDs depend on the private code.
5. Check the live website.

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

- **Storage on Testnet ends.** The contract code, its settings and the Week 1 invoices last until the end of January 31, 2027 (Philippine time). Renew them by January 29. New invoices last about 30 days after registration.
- **Phone payments (SEP-7).** Check again later if the Varial app can open our payment link ([request #709](https://github.com/stellar/freighter-mobile/issues/709)).
- **WalletConnect.** It has its own license, which is not open source ([how to turn it off or replace it](./stellar/contract-payments.md#walletconnect-turn-off-replace-or-remove)).
- `GET /payments` lists memo payments only. One contract payment can be looked up by its ID.

## Before the final version

- Run the contract tests on GitHub. Our SOW needs it.
- Before any real use, stop strangers from blocking an invoice by making tiny payments from 10 wallets.
