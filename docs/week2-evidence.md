# Week 2 evidence: contract payments and watcher

Updated on December 31, 2026.

Everything here happened on Stellar **Testnet**, with no real money. Testnet is erased a few times a year, so the links will stop working.

## What the SOW asks for, and where the proof is

| Item | Status | Proof |
| --- | --- | --- |
| Wallet payments: one in XLM and one in USDC, through the contract | Done, with real wallets and with test wallets | [Our team's payments](#our-teams-own-payments-with-real-wallets), [wallet-paid.png](./week2-screenshots/wallet-paid.png) and [test payments](#test-payments-signed-by-a-program) |
| One payment from a phone | Done three times with Albedo, on a real phone: two in XLM and one in USDC. The last two (b162c0a5 and c419072a) used our QR code and a SEP-7 link. The first one (f7439338) did not | [All three payments](#our-teams-own-payments-with-real-wallets), [phone-paid.png](./week2-screenshots/phone-paid.png), [qr-phone-paid.png](./week2-screenshots/qr-phone-paid.png) and [usdc-phone-paid.png](./week2-screenshots/usdc-phone-paid.png) |
| Payment link and QR code (SEP-7) | Done for XLM and USDC, on a real phone. The QR code opens our page, and our page sends the SEP-7 request to Albedo | [How we solved it](#solved-sep-7-on-a-real-phone), [qr-phone-approve.png](./week2-screenshots/qr-phone-approve.png), [usdc-phone-approve.png](./week2-screenshots/usdc-phone-approve.png), and [4 test payments](#test-payments-signed-by-a-program) with a simulated phone |
| An admin registers invoices | Done | [Registrations](#invoices-registered-by-the-admin), and [admin-register-done.png](./week2-screenshots/admin-register-done.png) shows one on the live website. [admin-page.png](./week2-screenshots/admin-page.png) shows the invoice list |
| Watcher log | Done | [Watcher log](#watcher-log) |
| Restart | Done | [Watcher log](#watcher-log): the payment made while the server was off |
| Duplicate replay: the same events read again | Done | [Watcher log](#watcher-log): nothing was counted twice |
| Webhook | Done on a computer: one `payment.completed` webhook for each of 6 paid invoices, and none again after two restarts. Not sent by the Vercel website ([why](./stellar/contract-payments.md#paid-automatically-the-watcher)) | [Receiver's log](#webhook-log) and automated tests |
| Memo payment as a backup | Done, with a test wallet | [Memo payment](#memo-payment-the-backup), [memo-paid.png](./week2-screenshots/memo-paid.png) and automated tests |
| Merged pull request with tests | Done | [Pull requests](#pull-requests) and [test results](#test-results) |

Every test case of the SOW, with its result, is in [test-scenarios.md](./test-scenarios.md).

## Solved: SEP-7 on a real phone

| | |
| --- | --- |
| Status | Solved on December 31, 2026, for invoices in XLM and in USDC, with our own phone page and Albedo |
| Proof | A team member paid 12.5 XLM ([transaction b162c0a5](https://stellar.expert/explorer/testnet/tx/b162c0a5810b2d715b6857f0b6a17b133476b393c4bad84deb6c44af2662b174)) and later 5 USDC ([transaction c419072a](https://stellar.expert/explorer/testnet/tx/c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe)) with a real Android phone, and we have [pictures](#our-teams-own-payments-with-real-wallets) |
| How it works | The QR code is a normal web address. It is **not** a SEP-7 code: it opens our own page. Our page then makes the payment request (SEP-7, `web+stellar:tx`) and opens it in Albedo, a wallet website. Albedo signs it and sends it ([all steps](./stellar/contract-payments.md#with-a-qr-code-and-the-phones-camera)) |
| What the blocker was | We found no phone wallet that could scan our full SEP-7 QR code and pay a contract invoice. The Varial app could not open these links ([request #709](https://github.com/stellar/freighter-mobile/issues/709), checked on December 29, 2026) |
| Bug in Albedo's own scanner | Albedo's scanner reads our full SEP-7 QR code, but then shows a blank page because Albedo refuses the `wallet_redirect=/` value that its own scanner adds. A team member saw this on a real phone on December 31, 2026. Nothing was paid. Our page does not use that scanner, so it does not have this problem |
| Still open | No phone wallet has paid by scanning the full SEP-7 QR code itself. That code stays as a second choice, under **Use another wallet app**. We tested one Android phone with Chrome, and **no iPhone**. On a real phone, nobody has closed Albedo in the middle of **Allow USDC** yet: we tested that only with a simulated wallet |

## Payments

Contract: [CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK](https://stellar.expert/explorer/testnet/contract/CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK). We read every payment below back from Testnet. All succeeded, without a memo.

### Our team's own payments, with real wallets

**These 7 payments are from our own team. They are not testers.** We checked them again on December 31, 2026.

| Transaction | Amount | Network fee | Ledger | Date and time (UTC) | How |
| --- | --- | --- | --- | --- | --- |
| [5c1dc437...](https://stellar.expert/explorer/testnet/tx/5c1dc437fa5001a2f98dbf921c69a3a4257f404b8175b9b5999aa38042ed2e5a) | 5 USDC | 0.0114898 XLM | 6496887 | 2026-12-29 01:34:56 | Real wallet |
| [f7439338...](https://stellar.expert/explorer/testnet/tx/f743933889c34d7d0bed114662abffa4c99c8d780defd8e78a4256af6ef3688e) | 12.5 XLM | 0.0118349 XLM | 6524032 | 2026-12-30 15:17:02 | Real phone, with Albedo |
| [6f7a8047...](https://stellar.expert/explorer/testnet/tx/6f7a8047669b9adda4e72f70dda06531f61e01ad6a21b3b7d9bd91b9041d05ed) | 12.5 XLM | 0.0118337 XLM | 6524349 | 2026-12-30 15:43:27 | Laptop, with a real wallet |
| [bf85d7f3...](https://stellar.expert/explorer/testnet/tx/bf85d7f3d6f227ecc63bb4c201344a7330a13457418499b47cd5de0a6dd206fc) | 12.5 XLM | 0.0119669 XLM | 6525680 | 2026-12-30 17:34:22 | Real Varial wallet in Firefox, in the student guide, through Stellar Wallets Kit |
| [b162c0a5...](https://stellar.expert/explorer/testnet/tx/b162c0a5810b2d715b6857f0b6a17b133476b393c4bad84deb6c44af2662b174) | 12.5 XLM | 0.0139238 XLM | 6531641 | 2026-12-31 01:51:07 | Real Android phone: our QR code, then Albedo through the SEP-7 link |
| [9eca970f...](https://stellar.expert/explorer/testnet/tx/9eca970ff4e05846c3cda94ec184abae12927487179cef83eb6cc8715b627e1e) | 5 USDC | 0.0137433 XLM | 6532103 | 2026-12-31 02:29:37 | Laptop, with a real Varial wallet, in the student guide |
| [c419072a...](https://stellar.expert/explorer/testnet/tx/c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe) | 5 USDC | 0.0137157 XLM | 6532284 | 2026-12-31 02:44:42 | Real Android phone: our QR code, then Albedo through the SEP-7 link |

Testnet proves the amount, the fee, the date and the wallet address. It does not show the device or the wallet app: that part is what our team reports.

**The first phone payment (f7439338) was not made on the live website.** The website ran on a team member's computer (`npm start`), and the phone opened it through VS Code port forwarding. It was the version of the `albedo-phone-payment` branch, before pull request #12 was merged. Two screenshots from that phone: [Albedo asks to approve](./week2-screenshots/phone-albedo.png), and [the website after the payment](./week2-screenshots/phone-paid.png).

**The Varial payment (bf85d7f3) was not made on the live website either.** The website ran on a team member's computer. It was made shortly before pull request #16 was merged. December 30, 17:34 UTC is December 31, 1:34 AM in the Philippines. [Screenshot](./week2-screenshots/wallet-paid.png).

**The QR code payment (b162c0a5) was not made on the live website either.** The website ran on a team member's laptop, with the `qr-phone` branch, and the phone opened it through VS Code port forwarding. December 31, 01:51 UTC is 9:51 AM in the Philippines. The steps, as our team reports them:

1. Scan the QR code on the laptop with the normal camera of an Android phone.
2. Our page opens in Chrome ([picture](./week2-screenshots/qr-phone-page.png)).
3. Our page opens the payment link (SEP-7) in Albedo. Albedo shows the payment, on Testnet ([picture](./week2-screenshots/qr-phone-approve.png)), and sends it ([picture](./week2-screenshots/qr-phone-success.png)).
4. The phone ([picture](./week2-screenshots/qr-phone-paid.png)) and the laptop ([picture](./week2-screenshots/qr-laptop-paid.png)) both say "Payment successful!".

**The two USDC payments (9eca970f and c419072a) were not made on the live website either.** The website ran on a team member's laptop, with the `usdc-guide` branch and VS Code port forwarding. December 31, 02:29 and 02:44 UTC is 10:29 and 10:44 AM in the Philippines.

- **Laptop (9eca970f).** The Varial wallet had used USDC before, so **Allow USDC** and **Get free test USDC** already had check marks. Pictures: [Varial asks to approve](./week2-screenshots/usdc-laptop-pay.png), and [our page after the payment](./week2-screenshots/usdc-laptop-paid.png).
- **Phone (c419072a).** This Albedo wallet had never used USDC. So the team member did every step on the phone:

| Step on the phone | On Testnet (UTC) | Pictures |
| --- | --- | --- |
| Allow USDC. This is not a payment | [2b5d5a66...](https://stellar.expert/explorer/testnet/tx/2b5d5a6682831a15d0911eddbec19cd2fdf7121016344e70ffddcd8984b804e8), 02:35:27, network fee 0.00001 XLM | [Our page](./week2-screenshots/usdc-phone-allow.png), [Albedo asks to approve](./week2-screenshots/usdc-phone-allow-approve.png) |
| Get 20 test USDC from the faucet | [1eb8de0e...](https://stellar.expert/explorer/testnet/tx/1eb8de0eede8c68fd1de6c17bccaadc49508567269a2c960a309bba4b129b168), 02:42:17 | [20 test USDC in the wallet](./week2-screenshots/usdc-phone-pay.png) |
| Pay 5 USDC | [c419072a...](https://stellar.expert/explorer/testnet/tx/c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe), 02:44:42 | [Albedo asks to approve](./week2-screenshots/usdc-phone-approve.png), [the phone after paying](./week2-screenshots/usdc-phone-paid.png), [the laptop after that](./week2-screenshots/usdc-qr-laptop-paid.png) |

**The faucet was slow.** Our team reports a wait of up to about 8 minutes. Testnet shows that the USDC arrived almost 7 minutes after the wallet allowed it. After this test we changed the page: it now says that it can take up to 10 minutes, and it checks by itself about every 15 seconds. We tested this change with a simulated wallet, not with the real faucet.

### Test payments, signed by a program

These 12 are our own tests from December 28, 2026 (times in UTC). A program signed them with test wallets. They are not testers, and "simulated phone" is not a real phone. The network fee was about 0.012 test XLM each.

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

### Memo payment, the backup

This is the older way to pay, without our contract.

**A program made this payment for our own test. It is not a tester.** It used a new throwaway wallet, on a website running on our computer, not on the live website.

| Transaction | Amount | Network fee | Ledger | Date and time (UTC) |
| --- | --- | --- | --- | --- |
| [bc674d2e...](https://stellar.expert/explorer/testnet/tx/bc674d2edbd9364e81956976556809d2ee366809802fb17a9fac9a541c9ba4e0) | 12.5 XLM, with a memo | 0.00001 XLM | 6525173 | 2026-12-30 16:52:07 |

1. The program clicked **Pay with a memo** on the website. It showed the address, the amount and the memo.
2. The program sent exactly that payment on Testnet.
3. The website found it by its memo, and showed **Completed – payment received** and the invoice as **Paid** ([screenshot](./week2-screenshots/memo-paid.png)).

The memo starts with `PL-`, but it is a random code for one payment. It is not the invoice's ID in the contract. The payment is not in the live results on `/pay`: we checked, and they count only payments made with our contract.

An older memo payment, from before Week 2: [4dbc3ad9...](https://stellar.expert/explorer/testnet/tx/4dbc3ad9bbc828a68ae34ece5b3c573738e26a37e855662230af13ffc936f74d), 125 XLM, November 22, 2026.

Automated tests also check that memo payments still work for invoices that are not in the contract, and are refused for invoices that are (`tests/contract-routes.test.js`).

## The phone page for testers

On a phone, <https://www.pluglytics.xyz/public/pay.html> used to send people to the dashboard. Since pull request #20 (December 31, 2026), the live website shows a short welcome and one button, **Start the test payment**. The button signs in as a random demo student with an unpaid XLM invoice, and opens the step-by-step guide directly. After a payment, **Give feedback** is the main button, with a button to copy the wallet address next to it ([more](./stellar/contract-payments.md#one-link-for-testers)).

**Checked on a real phone, before it was live.** On December 31, 2026, a team member opened the page on an Android phone with Chrome. As our team reports: the welcome appeared, the button opened the guide directly and not the dashboard, Albedo connected, and the button **Pay 12.5 test XLM** was ready. The team member stopped there, so nothing was paid. This was not the live website: it ran on a laptop, with the `phone-testers` branch and VS Code port forwarding.

**Checked on a real phone, on the live website.** On December 31, 2026, after pull request #20 was live, a team member opened the live page on the Android phone, tapped **Start the test payment**, and reloaded the page many times. As our team reports, the invoice code stayed the same. Nothing was paid.

**Not tested on a real phone:**

- the page after paying, with the new feedback button
- making a new Albedo account on this page
- private links (`/pay?invoice=...`)
- an iPhone

We checked the page after paying and the private link only in Microsoft Edge at phone size, and with automated tests. No wallet was connected and nothing was paid there: we filled the page after paying with example data. A new Albedo account and an iPhone were not tested at all for this page.

## Invoices registered by the admin

**These are not payments.** All were signed by the admin wallet, on December 29 and 31, 2026.

**One by one.** Testnet shows the admin wallet, but not that the admin page was used. For the USDC invoice of December 31 we have a picture: [admin-register-done.png](./week2-screenshots/admin-register-done.png) shows a team member registering it with the admin wallet, on the live website. We have no picture of the other four.

| Transaction | Invoice amount | Network fee | Date and time (UTC) |
| --- | --- | --- | --- |
| [84a25519...](https://stellar.expert/explorer/testnet/tx/84a255191c883269c670b99151e202fe77fbe281b798163583ea0049a57876e0) | 12.5 XLM | 0.0242148 XLM | 2026-12-29 00:45:26 |
| [72b0f93c...](https://stellar.expert/explorer/testnet/tx/72b0f93c6a3421de074d5bb811985b14ed2f7295d3a5a53cdc77c305336c9860) | 5 USDC | 0.0242149 XLM | 2026-12-29 00:47:06 |
| [2af16ce3...](https://stellar.expert/explorer/testnet/tx/2af16ce3a927c06d6b1c3cbaeadf443d96d14073721a9a6193490fcb9ee722d2) | 5 USDC | 0.0302783 XLM | 2026-12-31 00:56:42 |
| [e78ec061...](https://stellar.expert/explorer/testnet/tx/e78ec061f80c8ae0e68d53ed044909aff8aae089a0497d2d57bb06798fddffeb) | 12.5 XLM | 0.0303207 XLM | 2026-12-31 01:03:37 |
| [ec8dbcd6...](https://stellar.expert/explorer/testnet/tx/ec8dbcd6ca1774c611e004b4a759dd6849bbcdbb271339f6db43ae3cfe9c3761) | 5 USDC | 0.0298816 XLM | 2026-12-31 02:25:22 |

**30 at once, with our script.** On December 29, at about 01:15 UTC, we registered 30 invoices for testers, 12.5 XLM each, so they are ready to be paid.

| Item | Result |
| --- | --- |
| Registered | 30 of 30, checked again in the contract afterwards |
| Total network fee | 0.7332 test XLM, paid by the admin wallet |
| Script | `contracts/tuition/scripts/tester-invoices.js` |

**The admin's invoice list.** [admin-page.png](./week2-screenshots/admin-page.png) is from the live website, on December 31, 2026. It shows 12 invoices: 2 paid, 4 registered and not paid yet, and 6 not registered. It does not show the moment of registering: [admin-register-done.png](./week2-screenshots/admin-register-done.png) does.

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

**Webhooks.** In that first run, our test webhook address was not set up correctly, so it received nothing. We fixed the test and ran it again with two payments: the receiver got 2 webhooks, one for each. We did not save its log then, so we repeated the test, see below.

## Webhook log

From our own test on December 30, 2026, 16:51-16:53 UTC, on our computer. A small program was the receiver. It also checked the signature of every webhook.

**Which payments.** We started with a new copy of the demo database, so the server found the contract payments of the last 7 days again and sent their webhooks. We made no new contract payment, so the live results did not change. **Only the memo payment is new, and a program made it.** The 5 contract payments were already on Testnet: 3 are [our team's own](#our-teams-own-payments-with-real-wallets), and this test does not say who made the other 2.

| Step | Webhooks received |
| --- | --- |
| Run 1: 5 contract payments and 1 memo payment | 6 `payment.completed`, one for each, and 1 `payment.pending` for the memo payment |
| Run 2: the server starts again | 0 |
| Run 3: we deleted the saved position, so it read all events again | 0 |

All 7 had a valid signature and a different event ID. The lines are copied from the test. We left out the `New payment` and `Confirmed as paid` lines, because they contain real `PL-` IDs, and the payers' wallets.

```
=== RUN 1: the watcher reads the contract for the first time ===
2026-12-30T16:51:45.175Z [watcher] Started for the first time. Reads the last 7 days.
2026-12-30T16:51:57.126Z [receiver] #1 payment.pending event=evt_6A5432TT6GA0PB40 payment=pay_NPYTF7E757K4SQWP 12.5000000 XLM memo transaction=- signature=valid
2026-12-30T16:52:00.388Z [receiver] #2 payment.completed event=evt_7F7R1HE0QM2F1ZSA payment=pay_XRAB72ZWA740TQ6W 5.0000000 USDC contract transaction=5c1dc437fa5001a2f98dbf921c69a3a4257f404b8175b9b5999aa38042ed2e5a signature=valid
2026-12-30T16:52:00.390Z [receiver] #3 payment.completed event=evt_8DGX9EVX4V6156F9 payment=pay_FBYXD7B7J57K0E0P 12.5000000 XLM contract transaction=7ffdded9dd0712a930465aad9a452d7aae4735979481b49702d6f51832e2ed91 signature=valid
2026-12-30T16:52:00.404Z [receiver] #4 payment.completed event=evt_ED6GRZKN5Y7S3HG1 payment=pay_0VVXCTWAF5A8FB8G 12.5000000 XLM contract transaction=27efef8084957e350e6badf563760f5239ba46348ddc617e0b72126d9f2e7cb4 signature=valid
2026-12-30T16:52:00.420Z [receiver] #5 payment.completed event=evt_HFXHMZG9TSXQD2K8 payment=pay_5H2PN06KH7Q8R3R1 12.5000000 XLM contract transaction=6f7a8047669b9adda4e72f70dda06531f61e01ad6a21b3b7d9bd91b9041d05ed signature=valid
2026-12-30T16:52:00.436Z [receiver] #6 payment.completed event=evt_PB93VV9HYW6D9DV8 payment=pay_1B6NBE1B8YM0BWM9 12.5000000 XLM contract transaction=f743933889c34d7d0bed114662abffa4c99c8d780defd8e78a4256af6ef3688e signature=valid
2026-12-30T16:52:07.324Z [test program] memo payment sent: 12.5000000 XLM, transaction=bc674d2edbd9364e81956976556809d2ee366809802fb17a9fac9a541c9ba4e0
2026-12-30T16:52:08.360Z [receiver] #7 payment.completed event=evt_F7FY9FT6E0PESQTC payment=pay_NPYTF7E757K4SQWP 12.5000000 XLM memo transaction=bc674d2edbd9364e81956976556809d2ee366809802fb17a9fac9a541c9ba4e0 signature=valid
2026-12-30T16:52:48.927Z --- server stopped ---
=== RUN 2: the server starts again ===
2026-12-30T16:52:49.192Z [watcher] Started. Continues after ledger 6525180.
new webhooks after the restart: 0
2026-12-30T16:53:10.630Z --- server stopped ---
=== RUN 3: the saved position was deleted on purpose, so every event is read again ===
2026-12-30T16:53:10.874Z [watcher] Started for the first time. Reads the last 7 days.
2026-12-30T16:53:15.424Z [watcher] 12 payment event(s) were read again. Already recorded, so nothing was counted twice.
2026-12-30T16:53:15.667Z [watcher] 4 payment event(s) were read again. Already recorded, so nothing was counted twice.
2026-12-30T16:53:16.467Z [watcher] 4 payment event(s) were read again. Already recorded, so nothing was counted twice.
2026-12-30T16:53:16.852Z [watcher] 1 payment event(s) were read again. Already recorded, so nothing was counted twice.
new webhooks after reading everything again: 0
2026-12-30T16:53:37.304Z --- server stopped ---
```

## Pull requests

All are merged into `main`. The dates are in Philippine time.

| Pull request | Branch | Merged |
| --- | --- | --- |
| [#9](https://github.com/MitziReese04/PlugLytics/pull/9) | `week2-contract-payments` | December 29, 2026 |
| [#10](https://github.com/MitziReese04/PlugLytics/pull/10) | `fix-live-invoices` | December 29, 2026 |
| [#11](https://github.com/MitziReese04/PlugLytics/pull/11) | `register-tester-invoices` | December 29, 2026 |
| [#12](https://github.com/MitziReese04/PlugLytics/pull/12) | `albedo-phone-payment` | December 30, 2026 |
| [#13](https://github.com/MitziReese04/PlugLytics/pull/13) | `live-results-dashboard` | December 30, 2026 |
| [#14](https://github.com/MitziReese04/PlugLytics/pull/14) | `one-smooth-path` | December 31, 2026 |
| [#15](https://github.com/MitziReese04/PlugLytics/pull/15) | `week2-finish` | December 31, 2026 |
| [#16](https://github.com/MitziReese04/PlugLytics/pull/16) | `more-wallets` | December 31, 2026 |
| [#17](https://github.com/MitziReese04/PlugLytics/pull/17) | `week2-proofs` | December 31, 2026 |
| [#18](https://github.com/MitziReese04/PlugLytics/pull/18) | `qr-phone` | December 31, 2026 |
| [#19](https://github.com/MitziReese04/PlugLytics/pull/19) | `usdc-guide` | December 31, 2026 |
| [#20](https://github.com/MitziReese04/PlugLytics/pull/20) | `phone-testers` | December 31, 2026 |

On December 31, 2026 we checked the live website: contract payments are turned on, the step-by-step guide opens, and the **Student** button finds an unpaid invoice in the contract. We did not make a payment in this check.

## Test results

| Tests | Result (December 31, 2026) |
| --- | --- |
| Website (`npm test`), on the `phone-testers` branch, and again on `contract-checks` | 957 passed, 0 failed |
| Contract (`cargo test`) | 61 passed, 0 failed. The contract did not change in Week 2 |
| VS Code extension | Passed |
| Website, on the `qr-phone` branch | 902 passed, 0 failed |
| Website, on the `usdc-guide` branch | 933 passed, 0 failed |
| GitHub Actions on `main`, after pull request #20 | Passed (website and extension tests) |
| GitHub Actions on the `contract-checks` branch | [Passed](https://github.com/MitziReese04/PlugLytics/actions/runs/52912989247) (website, extension and contract tests) |

We also tested in Microsoft Edge: paying, the QR code in light and dark mode, the admin's finance totals, and the invoice list at 320, 390, 640 and 768 pixels wide.

## Screenshots

| Screenshot | Shows |
| --- | --- |
| [wallet-paid.png](./week2-screenshots/wallet-paid.png) | The student guide after our Varial payment bf85d7f3 |
| [phone-albedo.png](./week2-screenshots/phone-albedo.png) | Real phone: Albedo asks to approve payment f7439338, on Testnet |
| [phone-paid.png](./week2-screenshots/phone-paid.png) | Real phone: the website after that payment |
| [qr-phone-page.png](./week2-screenshots/qr-phone-page.png) | Real phone: our page after scanning the QR code |
| [qr-phone-approve.png](./week2-screenshots/qr-phone-approve.png) | Real phone: Albedo asks to approve payment b162c0a5, on Testnet |
| [qr-phone-success.png](./week2-screenshots/qr-phone-success.png) | Real phone: Albedo after sending it |
| [qr-phone-paid.png](./week2-screenshots/qr-phone-paid.png) | Real phone: our page after that payment |
| [qr-laptop-paid.png](./week2-screenshots/qr-laptop-paid.png) | The laptop after that payment |
| [usdc-laptop-pay.png](./week2-screenshots/usdc-laptop-pay.png) | Laptop: Varial asks to approve payment 9eca970f, on Testnet |
| [usdc-laptop-paid.png](./week2-screenshots/usdc-laptop-paid.png) | Laptop: the student guide after that payment |
| [usdc-phone-allow.png](./week2-screenshots/usdc-phone-allow.png) | Real phone: the step **Allow USDC** |
| [usdc-phone-allow-approve.png](./week2-screenshots/usdc-phone-allow-approve.png) | Real phone: Albedo asks to allow USDC, on Testnet |
| [usdc-phone-pay.png](./week2-screenshots/usdc-phone-pay.png) | Real phone: 20 test USDC arrived, and the payment is ready |
| [usdc-phone-approve.png](./week2-screenshots/usdc-phone-approve.png) | Real phone: Albedo asks to approve payment c419072a, on Testnet |
| [usdc-phone-paid.png](./week2-screenshots/usdc-phone-paid.png) | Real phone: our page after that payment |
| [usdc-qr-laptop-paid.png](./week2-screenshots/usdc-qr-laptop-paid.png) | The laptop after that payment |
| [admin-register-done.png](./week2-screenshots/admin-register-done.png) | The admin registered a USDC invoice on the live website, December 31, 2026 |
| [admin-page.png](./week2-screenshots/admin-page.png) | The admin's invoice list on the live website: paid, registered and not registered |
| [usdc-paid.png](./week2-screenshots/usdc-paid.png) | 5 USDC paid with a stand-in wallet in the browser |
| [phone-choices.png](./week2-screenshots/phone-choices.png) | The two ways to pay with a phone |
| [qr-code.png](./week2-screenshots/qr-code.png) | The full SEP-7 QR code of a payment, now under **Use another wallet app**. It worked for 5 minutes |
| [qr-paid.png](./week2-screenshots/qr-paid.png) | The page after that payment |
| [memo-paid.png](./week2-screenshots/memo-paid.png) | The website confirmed the memo payment. We covered the invoice numbers |
| [small-screen.png](./week2-screenshots/small-screen.png) | The invoice list on a phone-sized screen |
| [albedo-choose.png](./week2-screenshots/albedo-choose.png) | Albedo is the first choice on a phone-sized screen |
| [albedo-free-xlm.png](./week2-screenshots/albedo-free-xlm.png) | A new, empty Albedo wallet can get free test XLM |
| [albedo-ready.png](./week2-screenshots/albedo-ready.png) | The price and the fee, before paying |
| [albedo-approve.png](./week2-screenshots/albedo-approve.png) | Albedo asks to approve the payment, on Testnet |
| [live-results-laptop.png](./week2-screenshots/live-results-laptop.png) | The live results on the `/pay` page, December 30, 2026 |
| [live-results-phone.png](./week2-screenshots/live-results-phone.png) | The same on a phone-sized screen |
| [live-results-error.png](./week2-screenshots/live-results-error.png) | The message when the numbers cannot load |

The four `albedo-` screenshots are from a computer at phone size, with a throwaway wallet. That payment was not sent. They are not from the real phone payments above.

On December 31, 2026 we covered the invoice number and the `PL-` ID in four of these pictures, for privacy. In the real pictures (`wallet-paid`, `phone-albedo`, `phone-paid`, `admin-page`, `admin-register-done`, the five from payment b162c0a5, and the eight that start with `usdc-laptop`, `usdc-phone` and `usdc-qr`), grey boxes cover private details where needed.
