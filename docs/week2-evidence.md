# Week 2 evidence: contract payments and watcher

> **Draft (December 29, 2026).** Still missing: a payment from a real phone, a payment with a real person's wallet, and the merged pull request.

Everything here happened on Stellar **Testnet**, with no real money. Testnet is erased a few times a year, so the links will stop working.

## What the SOW asks for

| Item | Status |
| --- | --- |
| At least one XLM payment through the contract, confirmed automatically | Done with test wallets |
| At least one USDC payment through the contract, confirmed automatically | Done with test wallets |
| One payment from a mobile wallet | **Not done yet** |
| Confirmed once each, also after a restart | Done, see the log below |
| Payment link and QR code (SEP-7) | Built. No phone wallet that we found can sign it yet ([details](./stellar/contract-payments.md#with-another-phone-wallet)) |
| Albedo, a wallet for phone browsers without an app | Built and tested on a computer at phone size. **Not tested on a real phone yet** ([details](./stellar/contract-payments.md#with-albedo-for-phones)) |
| Memo payments still work as a fallback | Covered by automated tests |
| Merged pull request with tests | **Not done yet** |

## Payments

Contract: [CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK](https://stellar.expert/explorer/testnet/contract/CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK). We read every payment back from Testnet: all 12 succeeded, without a memo. The network fee was about 0.012 test XLM each. The times are from December 28, 2026 (UTC).

These are our own tests. A program signed them with test wallets. They are not testers, and "simulated phone" is not a real phone.

| Transaction | Amount | Ledger | Time | Test |
| --- | --- | --- | --- | --- |
| [32132e45...](https://stellar.expert/explorer/testnet/tx/32132e45e5011dbc6a8200ac61739d9c6dbcd0bf77be4068f8885c35ec01762e) | 5 USDC | 6491541 | 18:09:26 | Pay panel, wallet in the browser |
| [ab05b786...](https://stellar.expert/explorer/testnet/tx/ab05b7863e6e93dcec38e490dcb611f1ed80d0df6163a81daa57662e078b0341) | 12.5 XLM | 6491543 | 18:09:36 | Pay panel, wallet in the browser |
| [491d5568...](https://stellar.expert/explorer/testnet/tx/491d5568563685da7ace94fa301214c82cb14be6e5b08407d25e327d70a110a4) | 12.5 XLM | 6491727 | 18:24:56 | Outside our website |
| [3ed77aa6...](https://stellar.expert/explorer/testnet/tx/3ed77aa6760ee2ffe60a296e45c21da5aeed6cb0e63189416d08597cf2be9394) | 12.5 XLM | 6491728 | 18:25:01 | Same moment as the next one |
| [56c6a88c...](https://stellar.expert/explorer/testnet/tx/56c6a88c028bcf6a48d3aff7ddf44d856f803dc8e47cbf1c7345501609d2c82a) | 5 USDC | 6491728 | 18:25:01 | Same moment as the one before |
| [a3a7e1b9...](https://stellar.expert/explorer/testnet/tx/a3a7e1b972704eadea7facb28af2863f89cdb99586914ad04e40cd15b489ea58) | 12.5 XLM | 6491730 | 18:25:11 | While our server was off |
| [2b82d6fd...](https://stellar.expert/explorer/testnet/tx/2b82d6fd315a3cc4c026b8372de2e0df7ef0d32f8de0cae26af9a453618a1c6d) | 12.5 XLM | 6491743 | 18:26:16 | Webhook test |
| [8916bfc8...](https://stellar.expert/explorer/testnet/tx/8916bfc81482f85e53817db89cc7561b6d32e8c113a01d02cfdabb401f4166d1) | 12.5 XLM | 6491743 | 18:26:16 | Webhook test |
| [3313212f...](https://stellar.expert/explorer/testnet/tx/3313212f498c7c30fd623f9bd881833e2a7fa63558d4ac2df4eab05488eb093c) | 12.5 XLM | 6491924 | 18:41:21 | QR code (SEP-7), simulated phone |
| [5870231e...](https://stellar.expert/explorer/testnet/tx/5870231e72231baa643d0b6a24f93be0edd94db2b682456893398e368d244e5c) | 12.5 XLM | 6491978 | 18:45:51 | QR code (SEP-7), simulated phone |
| [b44d67cc...](https://stellar.expert/explorer/testnet/tx/b44d67cc24f7356808b8379f9a66c5c376f34505a9bc54508afb9a343abb78d4) | 12.5 XLM | 6492130 | 18:58:31 | QR code (SEP-7), simulated phone |
| [befbe6bb...](https://stellar.expert/explorer/testnet/tx/befbe6bb1c09d7aac1b97cd8b39730baef78455bcf319cbff56a5adc201a88ec) | 12.5 XLM | 6492146 | 18:59:51 | QR code (SEP-7), simulated phone |

## Tester invoices registered

**These are not payments.** On December 29, 2026 (about 01:15 UTC), we registered 30 invoices for testers in the contract, 12.5 XLM each, so they are ready to be paid.

| Item | Result |
| --- | --- |
| Registered | 30 of 30, checked again in the contract afterwards |
| Total network fee | 0.7332 test XLM, paid by the admin wallet |
| Script | `contracts/tuition/scripts/tester-invoices.js` |

A registration lasts about 30 days. We do not publish which invoice number has which ID in the contract.

## Watcher log

From the test on December 28, 2026, 18:24-18:26 UTC. The lines are copied from the server. We left out the older payments that it read at the start.

**Automatic confirmation, and a restart.** Three payments were confirmed. Then we stopped the server, and paid another invoice while it was off. After the start, it continued from its saved position and confirmed that payment.

```
[watcher] New payment: PL-6UVZ9RUK, 12.5000000 XLM, ledger 6491727, transaction 491d5568563685da7ace94fa301214c82cb14be6e5b08407d25e327d70a110a4
[watcher] Confirmed as paid: PL-6UVZ9RUK
[watcher] New payment: PL-4RS34EHP, 5.0000000 USDC, ledger 6491728, transaction 56c6a88c028bcf6a48d3aff7ddf44d856f803dc8e47cbf1c7345501609d2c82a
[watcher] New payment: PL-XEZ5QBBR, 12.5000000 XLM, ledger 6491728, transaction 3ed77aa6760ee2ffe60a296e45c21da5aeed6cb0e63189416d08597cf2be9394
[watcher] Confirmed as paid: PL-4RS34EHP
[watcher] Confirmed as paid: PL-XEZ5QBBR
PlugLytics API listening on http://localhost:3100
[watcher] Started. Continues after ledger 6491728.
[watcher] New payment: PL-V8PBYTGJ, 12.5000000 XLM, ledger 6491730, transaction a3a7e1b972704eadea7facb28af2863f89cdb99586914ad04e40cd15b489ea58
[watcher] Confirmed as paid: PL-V8PBYTGJ
```

**Repeated events.** We deleted the saved position on purpose, so the watcher read everything again. It confirmed nothing twice.

```
PlugLytics API listening on http://localhost:3100
[watcher] Started for the first time. Reads the last 7 days.
[watcher] 5 payment event(s) were read again. Already recorded, so nothing was counted twice.
[watcher] 4 payment event(s) were read again. Already recorded, so nothing was counted twice.
[watcher] 6 payment event(s) were read again. Already recorded, so nothing was counted twice.
```

**Webhooks.** In that first run, our test webhook address was not set up correctly, so it received nothing. We fixed the test and ran it again with two payments: the receiver got 2 webhooks, one for each.

## Test results

| Tests | Result (December 29, 2026) |
| --- | --- |
| Website (`npm test`) | 733 passed, 0 failed |
| Contract (`cargo test`) | 61 passed, 0 failed. The contract did not change in Week 2 |
| VS Code extension | Passed |

We also tested in Microsoft Edge: paying, the QR code in light and dark mode, the admin's finance totals, and the invoice list at 320, 390, 640 and 768 pixels wide.

## Screenshots

| Screenshot | Shows |
| --- | --- |
| [usdc-paid.png](./week2-screenshots/usdc-paid.png) | 5 USDC paid with a stand-in wallet in the browser |
| [phone-choices.png](./week2-screenshots/phone-choices.png) | The two ways to pay with a phone |
| [qr-code.png](./week2-screenshots/qr-code.png) | The QR code of a payment. It worked for 5 minutes |
| [qr-paid.png](./week2-screenshots/qr-paid.png) | The page after that payment |
| [small-screen.png](./week2-screenshots/small-screen.png) | The invoice list on a phone-sized screen |
| [albedo-choose.png](./week2-screenshots/albedo-choose.png) | Albedo is the first choice on a phone-sized screen |
| [albedo-free-xlm.png](./week2-screenshots/albedo-free-xlm.png) | A new, empty Albedo wallet can get free test XLM |
| [albedo-ready.png](./week2-screenshots/albedo-ready.png) | The price and the fee, before paying |
| [albedo-approve.png](./week2-screenshots/albedo-approve.png) | Albedo asks to approve the payment, on Testnet |
| [live-results-laptop.png](./week2-screenshots/live-results-laptop.png) | The live results on the `/pay` page, December 30, 2026 |
| [live-results-phone.png](./week2-screenshots/live-results-phone.png) | The same on a phone-sized screen |
| [live-results-error.png](./week2-screenshots/live-results-error.png) | The message when the numbers cannot load |

The Albedo screenshots are from a computer at phone size, with a throwaway wallet. That payment was not sent.

On December 31, 2026 we covered the invoice number and the `PL-` ID in four of these pictures, for privacy.

Still to add: screenshots with a real wallet and a real phone.
