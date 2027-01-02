# Payments through the tuition contract

Stellar **Testnet** only, no real money. The contract is described in [contracts/tuition](../../contracts/tuition/README.md).

## How an invoice gets into the contract

1. In **Invoices**, the admin clicks **Register** and chooses XLM or USDC.
2. The admin connects the contract's admin wallet. Any other wallet is refused.
3. The page shows the invoice ID, the amount and the highest possible fee. Then the admin approves it in the wallet.
4. The server checks that the signed transaction is exactly this registration, and sends it.
5. The list shows **Registered** only after the contract confirms it.

The website and the server never see a wallet's secret key.

## One link for testers

Testers need only the website. Everything is on Stellar Testnet.

1. **On a phone**, send the link <https://www.pluglytics.xyz/public/pay.html>. It shows a short welcome and one button, **Start the test payment** (`public/tester-start.js`). It signs in like the Student button below, and opens the guide directly.
   **On a laptop**, the same link has the steps for Varial. Or, on the sign-in page, **Student** signs the visitor in to a random demo student with an unpaid invoice (`POST /api/v1/auth/demo-student`). The server asks the contract what is unpaid.
2. From the dashboard, **Pay with Stellar** in **Payments** opens the step-by-step guide.
3. After paying, **Give feedback** is the main button on every page, also in the dashboard box after a QR code. The form asks for the public wallet address, so a copy button is right next to it.

**Which accounts.** Only `student13@` to `student29@` (`src/demoStudents.js`). The visitor cannot choose, so this button can never open another account. When all are paid, a message says so, and the visitor can still look around.

**The guide is the /pay page.** `/public/student-pay.html` is the same file, `pay.html`. `public/tester-student.js` turns on what the student needs: the own invoice, and Albedo. On a phone, step 1 explains only Albedo. On a laptop, all the Varial steps stay.

**Coming back on a phone.** The sign-in is kept in the browser. After a reload, a visit to Albedo, or a new tap on **Start the test payment**, the visitor keeps the same student and invoice until it is paid. When there is nothing to pay, or the contract does not answer, the welcome says so and saves no sign-in.

**Private links on a phone.** `/pay?invoice=PL-...` is for Varial on a laptop. On a phone, the welcome says that the visitor gets a sample invoice instead.

**Two visitors with the same invoice.** The guide asks the contract again after the wallet signed, and just before it sends. If someone else was faster, nothing is sent, and the visitor gets another demo student. If both pay in the same second, the contract accepts only one. The other loses only a small network fee in test XLM. People with an own account are never moved to another one.

**Sample curriculum and calendar.** The page draws them for these students. Nothing is saved in the database, so the invoices and their `PL-` IDs stay the same (`tests/demo-student.test.js`).

## How a student pays

In **Payments**, the student clicks **Pay with Stellar** on an own invoice. This opens the step-by-step guide, for invoices in XLM and in USDC. The page reads the currency from the contract. The price is in the invoice's currency, and the network fee is always in XLM.

### Invoices in USDC: two more steps

The guide and the phone page show these steps only for an invoice in USDC (`public/tester-usdc.js`). A step that is already done gets a check mark.

1. **Allow USDC.** A Stellar wallet accepts only XLM at first. The student allows USDC once (a trustline). This is not a payment, but Stellar locks 0.5 test XLM in the wallet for it. The page allows only Circle's test USDC, the one that our contract takes.
2. **Get free test USDC.** The student copies the wallet address and opens <https://faucet.circle.com>, and chooses Stellar Testnet. One address can get test USDC every 2 hours. It can take up to 10 minutes to arrive, and the student does not need to ask again. While the page is open, it checks by itself about every 15 seconds. It also checks when the student comes back, and with **Check again**.

- **Test XLM:** the page asks for 5 test XLM before USDC is allowed, and for 1 after it. For an invoice in XLM nothing changed.
- **Two approvals:** the wallet asks first to allow USDC, and later to pay. The request is ready before the button is shown, so a phone does not block Albedo's window. The payment is always made after USDC was allowed.
- **Another wallet:** all steps are checked again for it.
- **Somebody else paid first:** the page says so. There is no other demo student, because those have only invoices in XLM.

**Tested with real wallets.** On December 31, 2026 a team member paid 5 USDC in the guide on a laptop, with Varial ([transaction](https://stellar.expert/explorer/testnet/tx/9eca970ff4e05846c3cda94ec184abae12927487179cef83eb6cc8715b627e1e)), and 5 USDC on an Android phone, with Albedo ([transaction](https://stellar.expert/explorer/testnet/tx/c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe)). The phone wallet had never used USDC, so every step was done there. The website ran on a laptop, not on the live address ([details and pictures](../week2-evidence.md#our-teams-own-payments-with-real-wallets)).

**Not tested yet:** an iPhone, and closing Albedo in the middle of **Allow USDC** on a real phone. The automatic check every 15 seconds was added after these payments, and tested only with a simulated wallet.

### The older box in the dashboard

This was the way to pay in USDC before. Its wallet buttons have no way in anymore, and the code stays as a backup. The box itself still shows the QR codes (below).

1. In **Payments**, the student opened the box on an own invoice. Students see and pay only their own invoices.
2. The student connects a wallet: Varial in a laptop's browser, or Albedo on a phone. The page shows the amount, the asset and the estimated network fee.
3. The student approves the payment in the wallet, within 5 minutes.
4. The server checks that the signed payment is exactly the one it prepared, for this invoice and the amount that is still due, for Testnet, and signed by the wallet that pays. Then it sends it.
5. The page thanks the student only after the contract confirms the payment.

A wallet needs a one-time permission (a trustline) before it can hold USDC. When it is missing, the page offers **Allow USDC**. Free test USDC: <https://faucet.circle.com>, choose Stellar Testnet.

### With Albedo, for phones

The steps below use the button names of the older box. The guide works the same way.

[Albedo](https://albedo.link) is a wallet that is a website, so a phone needs no app. On a phone, **Pay with Albedo** is the first button. On a laptop, Varial stays first and Albedo is the second choice.

1. The student taps **Pay with Albedo**. Albedo opens in a new window.
2. A new student creates an account there: choose a password, then save the recovery phrase. PlugLytics never sees them.
3. If the wallet is new and empty, the page shows **Get free test XLM**. This comes from Stellar's own Testnet service.
4. The student checks the price, taps **Pay**, and approves it in Albedo's window.

**Tested on a real phone.** On December 30, 2026 a team member paid 12.5 XLM from a real phone with Albedo ([transaction](https://stellar.expert/explorer/testnet/tx/f743933889c34d7d0bed114662abffa4c99c8d780defd8e78a4256af6ef3688e)). The website ran on a computer, not on the live address ([details](../week2-evidence.md#our-teams-own-payments-with-real-wallets)). We did not write down which phone browser it was. A second payment, with the QR code below, was in Chrome on an Android phone. We have not tested Safari on an iPhone.

**How we make sure it is Testnet.** Varial tells us its network, and we check it. Albedo cannot do that. So we ask Albedo to sign for Testnet, and it shows "Network: testnet". Then our server checks the signature. A signature for another network does not fit, and is refused.

**Exactly our payment.** With every prepared payment, the server gives the page a proof (`preparedProof`), and the page sends it back with the signed payment. Only our server can make this proof. If a wallet changes anything, also the fee, the proof does not fit and nothing is sent. This is the same for every wallet.

**Security settings, only for the dashboard page, the student guide and the phone page** (`src/app.js`). `/pay` keeps the normal ones:

| Setting | Value | Why |
| --- | --- | --- |
| `Cross-Origin-Opener-Policy` | `same-origin-allow-popups` | With the normal value, `same-origin`, Albedo's window stays blank. All other pages keep `same-origin` |
| `connect-src` | our site and `friendbot.stellar.org`. The guide and the phone page have the same addresses as `/pay` | For the free test XLM. Albedo needs no address here |

**Good to know for developers.** A phone opens a new window only directly after a tap. So `public/contract-albedo.js` loads the wallet file before the tap, and nothing may wait between the tap and the window. A blocked or closed window gives a clear message.

### With a QR code and the phone's camera

On a laptop, a small link **Pay with a QR code** is under **Pay with Stellar**, for every unpaid invoice that is in the contract. A phone does not show this link. It works for invoices in XLM and in USDC:

1. The laptop shows a short QR code. It holds only `https://our-website/qr?invoice=PL-...`: no name, no invoice number and no wallet address. The code itself does not expire.
2. The student scans it with the phone's normal camera. Our phone page opens (`public/phone-pay.html`). It needs no login.
3. The student connects with Albedo, and gets free test XLM if needed. For USDC, the two extra steps come next. Allowing USDC opens Albedo in a small window, and then our page sends the request.
4. The page prepares a payment for that wallet, and makes a payment link (SEP-7, `web+stellar:tx?...`). **Pay** opens this link in Albedo in a new tab: `https://albedo.link/web-stellar-handler?sep0007link=...`. Albedo signs it and sends it.
5. Albedo does not send the student back. So the page says "come back to this tab", and asks the contract right away when the student returns. There is also a **Check my payment** button.
6. The laptop and the phone both say "Payment successful!" when the contract says that the invoice is paid.

**Never paid twice.** The page asks the contract before every new payment, and the contract refuses a payment for a paid invoice. A payment works for 5 minutes. The page makes a new one in time, and never opens one with less than 3 minutes left.

**Is this SEP-7?** The QR code itself is not: it is a normal web address. The payment request that our page sends to Albedo is.

**Why not Albedo's own scanner?** It adds `wallet_redirect=/` to our link, and then Albedo refuses that value and shows a blank page.

**Tested on a real phone.** On December 31, 2026 a team member scanned the code with an Android phone, opened our page in Chrome, and paid 12.5 XLM with Albedo ([transaction](https://stellar.expert/explorer/testnet/tx/b162c0a5810b2d715b6857f0b6a17b133476b393c4bad84deb6c44af2662b174)). The website ran on a laptop, not on the live address ([details and pictures](../week2-evidence.md#our-teams-own-payments-with-real-wallets)).

**USDC too.** Later that day, the same phone paid a 5 USDC invoice this way ([transaction](https://stellar.expert/explorer/testnet/tx/c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe)). We have not tested an iPhone.

### With another phone wallet

Click **Pay with a QR code** and then **Use another wallet app**. This shows only the payment link (SEP-7), and not the `PL-` ID.

Our code knows two ways:

- **Payment link (SEP-7).** The student pastes the public address of the phone wallet. The page shows a QR code and a link (`web+stellar:tx?...`) that hold the whole payment, ready to approve. The wallet app signs it and sends it to Stellar itself. The page sees the result in the contract. A code works for 5 minutes. The address is needed first, because a contract payment is prepared for one wallet.
- **WalletConnect.** The phone scans a code to connect to the page. Then it signs like a wallet in the browser, and our server checks and sends the payment. **It is off, and it has no button for now**, also when it is turned on: only the older box had one. The dashboard may then contact WalletConnect's relay, and no other page may.

**What we know about SEP-7 (checked on December 29, 2026).** Our link follows the standard: Stellar's own reader (`@stellar/typescript-wallet-sdk` 6.0.0) accepts it. In a test, we scanned the QR code from the screen, signed the payment with a throwaway key and sent it, as a wallet app would: [transaction](https://stellar.expert/explorer/testnet/tx/3313212f498c7c30fd623f9bd881833e2a7fa63558d4ac2df4eab05488eb093c). This was a computer program, not a phone. The Varial app does not open these links yet: see its open request [stellar/freighter-mobile #709](https://github.com/stellar/freighter-mobile/issues/709), where the team plans to start with simple payments. We have not found a phone wallet that can scan this full code and pay a contract invoice. So students use the short QR code above, which opens the same kind of link in Albedo. WalletConnect is the backup.

### WalletConnect: turn off, replace or remove

It is **off by default**, and **no button in the dashboard opens it for now**. To use it again, a developer must first add a button that opens the older box. We kept the code. Two settings turn it on, in `.env` on your computer or in Vercel under Settings > Environment Variables:

| Setting | Value |
| --- | --- |
| `WALLETCONNECT_ENABLED` | `true` |
| `WALLETCONNECT_PROJECT_ID` | The project ID from https://dashboard.reown.com. It is public, not a secret |

**Turn it off.** Set `WALLETCONNECT_ENABLED` to `false`, then restart the server (in Vercel: redeploy). The option disappears, the page no longer loads their file, and the browser blocks their relay. Wallets in the browser, the payment link and memo payments keep working.

**Replace it.** The rest of the page uses only `createPhoneWallet` in `public/contract-phone.js`. Write a new version that gives back the same functions, and change the relay addresses in `src/app.js`. Our server needs no other change, because it only receives a signed transaction and checks it.

**Remove it.**

1. Delete `public/vendor/walletconnect/` and `tools/walletconnect/`.
2. In `public/contract-phone.js`, delete `createPhoneWallet` and `loadWalletConnect`. In `public/contract-pay.js`, delete the code that uses them.
3. In `public/dashboard.html`, delete the box `contractPayPhoneConnectArea`.
4. Delete `walletConnectProjectId` in `src/contract/config.js`, and where `src/app.js` and `src/routes/payments.js` use it. Delete the two settings.
5. Delete the WalletConnect tests and the notice in the README, then run `npm test`.

The old file stays in the Git history. Their license is not open source: see [tools/walletconnect](../../tools/walletconnect/README.md).

### With a memo

An invoice that is not registered shows **Pay with a memo**, the older way to pay, which stays as a backup.

## Paid automatically: the watcher

The watcher (`src/contract/watcher.js`) is a small program that runs next to the website and looks at the contract every 5 seconds. It also finds payments that did not start on our website.

1. It reads the new payment events from Stellar RPC, and saves each event once, together with its position (after which event it stopped).
2. It asks the contract whether the invoice is fully paid. An event alone is not enough.
3. It saves one confirmation for the invoice and one `payment.completed` [webhook](./webhooks.md), in the same step. Either both are saved, or none.

| What can happen | What the watcher does |
| --- | --- |
| The server restarts | It continues from the saved position |
| The same event is read again | It recognises the event's ID and counts nothing twice |
| Two payments at the same time, or two watchers | Every invoice can have only one confirmation |
| An invoice is paid in parts | It is confirmed when everything is paid, with the last transaction |
| The server was off for more than about 7 days, so the events are gone | It asks the contract about every invoice. The payment is confirmed without a transaction link |
| Testnet does not answer | It writes that in the log once, and tries again every 5 seconds |

The log lines start with `[watcher]`. They contain invoice IDs and transactions, never names.

**Where it runs.** With `npm start`, all the time. **Vercel does not keep programs running** between visits, so there the check happens when somebody opens a list with a paid invoice that has no confirmation yet. The paid status itself always comes straight from the contract, so it is correct on Vercel too. Webhooks for contract payments need a server that stays on: they are sent by `npm start`, not by the Vercel demo, until we move to an always-on server (Week 4).

**Finance totals.** The admin's collected, outstanding and income totals include invoices paid through the contract or with a memo (`invoice_income` in `src/schema.sql`). Every invoice counts once, in its own currency: 12.5 XLM for a 5 USD invoice counts as 5 USD. An invoice that is only partly paid through the contract counts when it is fully paid. Like cash payments, a payment stays in "collected" when it is refunded later. On Vercel, a copy of the site only counts the payments it has confirmed, until we have a permanent database. The totals change when the watcher confirms the payment, usually a few seconds after the student sees it.

Not built yet: making refunds of contract payments on the website. The refund page refuses them with a clear message. The watcher does save refunds that were made directly with the contract, for the daily [contract reports](./contract-reports.md).

## Live results on the /pay page

The **Live Testnet results** box counts all payments made with our contract, from the `/pay` page and from the student dashboard. The visitor's browser reads the numbers from Testnet. Our database is not used.

1. `public/tester-history.js` reads the history of the school's test wallet, which receives every payment, and keeps only successful `pay` calls to our contract. This history also has past payments, while the contract's events are only kept for about 7 days.
2. `public/tester-results.js` checks these with the data that the contract saved. If the contract knows a payment that is not in the history yet, the totals include it, and the page says that the list is not complete.
3. If something cannot load, or the history is more than about 2 minutes old, the page shows "-" and a message. It never shows a part of the numbers.

**Tester page or student dashboard?** Invoices on the lists in `public/tester-config.js` belong to the `/pay` page. Every other invoice in the contract counts as **Student dashboard**. New dashboard invoices are counted automatically, and no list of them is saved in our public repository.

**Automated tests are not counted.** Their wallets are in `notPeople` in `public/tester-config.js`. **If a new automated test really pays on Testnet, add its wallet there**, or it will be counted.

**Privacy.** The list shows only the date, a short wallet address, the amount, the page and a link to Stellar Expert. As on every blockchain, that link shows the full wallet address and the contract's `PL-` ID, but never a name, an email or our own invoice number.

"Wallets paid" is not proof of different people, because one person can use many wallets.

## Who uses which demo account

The contract is shared by every computer and the live website. An invoice that was paid on one computer is therefore paid everywhere. So every use has its own accounts, all with the password `Demo123!` and with 5 USD invoices:

| Account | Invoices | For |
| --- | --- | --- |
| `student@` | 6 (#2002 to #2007) | Tests on a developer's computer |
| `student2@` to `student31@` | 2 each | 30 testers: one invoice for XLM, one for USDC. The **Student** button gives out only `student13@` to `student29@` |
| `student32@` | 6 (#2068 to #2073) | The phone test |
| `student33@` | 6 (#2074 to #2079) | Our own checks on the live website |

The addresses end in `pluglytics.local`. Give every tester one account, so nobody pays another tester's invoice. An admin must register the invoices before they can be paid. A registration stays for about 30 days, so do it shortly before the test.

To register the first invoice of `student2@` to `student31@` in one go, in XLM, run `node scripts/tester-invoices.js` in `contracts/tuition`. It only shows the plan and the fee, until you add `send`. It needs the saved admin wallet, `CONTRACT_INVOICE_SECRET`, and the two known IDs in `private/contract-id-check.json`, which is never saved in Git.

## Fixed school rate

The amount is calculated once, at registration, and saved in the contract: 1 USD = 1 USDC, and 1 USD = 2.5 XLM (`PAYMENT_MANUAL_RATE_USD_XLM`). After that, the price of the invoice cannot be edited.

## Invoice IDs reveal nothing

An ID such as `PL-7K3M9QXA` is calculated (HMAC-SHA256) from the invoice and a private code, `CONTRACT_INVOICE_SECRET`. Without the code, nobody can connect an ID to a student or invoice. Everything else in the contract is public: the ID, asset, amount, and the wallets that paid.

The server can always calculate the same ID again, so it finds a registered invoice even after the demo database was reset.

**Never change or lose the code.** With another code, the server calculates other IDs. Invoices that are already registered would look like "Not registered", could be registered a second time, and could then be paid twice. The money and the contract stay safe, but the link between old IDs and invoices is lost.

## Never paid twice

- A registered invoice, or one that is being registered, gets no new memo payment.
- An invoice with an open or completed memo payment cannot be registered.
- If Testnet cannot be reached, both are refused until we can check.

**Limit of the live demo:** on Vercel, each copy of the site has its own database until we have a permanent one (Week 4). A memo request that was made on one copy is not visible on another.

## Endpoints

For admins:

| Endpoint | What it does |
| --- | --- |
| `POST /api/v1/contract-invoices/:id/prepare` | Checks the invoice and returns the transaction to sign. Body: `asset`, `walletAddress` |
| `POST /api/v1/contract-invoices/:id/submit` | Checks and sends the signed transaction. Body: `asset`, `signedTransaction` |
| `GET /api/v1/contract-invoices/:id` | The status, straight from the contract: `not_registered`, `submitting`, `registered` or `paid` |

For students, and only for their own invoices:

| Endpoint | What it does |
| --- | --- |
| `POST /api/v1/contract-payments/:id/prepare` | Checks the invoice and the wallet's balance, and returns the payment to sign. Body: `walletAddress` |
| `POST /api/v1/contract-payments/:id/submit` | Checks and sends the signed payment. Body: `signedTransaction` and the `preparedProof` from `prepare` |
| `POST /api/v1/contract-payments/:id/allow-usdc/prepare` and `/submit` | The same two steps for the USDC permission |
| `GET /api/v1/contract-payments/:id` | The status from the contract. `?transaction=<hash>` adds the result of that transaction |

`GET /api/v1/payments/:id` also finds a confirmed contract payment by the `paymentId` from its webhook. The list `GET /api/v1/payments` contains memo payments only.
