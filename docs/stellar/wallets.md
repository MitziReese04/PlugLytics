# Wallets

Which Stellar wallets a student can use to pay, which ones we left out, and why. Everything here is for Stellar **Testnet** only.

**Checked on December 31, 2026**, for [Stellar Wallets Kit](https://stellarwalletskit.dev) 2.8.0. We read the kit's code, official documents and the wallets' public code. "Not sure" means that we found no proof.

## Wallets we support

| Wallet | Laptop | Phone | Testnet | Signs our contract payment | Status |
| --- | --- | --- | --- | --- | --- |
| **Varial** (Freighter) | Yes | Not with our setup | Yes | Yes | On |
| **Albedo** | Yes | Yes | Yes | Yes | On. First choice on a phone |

In the student guide, both go through Stellar Wallets Kit. The **More wallets** button in step 2 is ready for other wallets. It is hidden, because Hana is the only wallet in its list and Hana is off.

## Our tests with real wallets

A team member did these tests on December 31, 2026, in the student guide on our own computer.

| Wallet | Browser | Result |
| --- | --- | --- |
| **Varial**, through Stellar Wallets Kit | Firefox | Connected and paid. The page said "Connected, and on Testnet." Then we paid 12.5 test XLM ([transaction](https://stellar.expert/explorer/testnet/tx/bf85d7f3d6f227ecc63bb4c201344a7330a13457418499b47cd5de0a6dd206fc), [screenshot](../week2-screenshots/wallet-paid.png)) |
| **Hana** | Edge | Not safe for our test. It has only two network choices, "Mainnet" and "BTP testnet". After a click on **Connect with Hana**, it said that continuing would connect to Mainnet. We stopped there, and did not pay |

## Why we do not show Hana to students

- We did not see a choice for Stellar Testnet in Hana. We do not know if "BTP testnet" has anything to do with Stellar Testnet.
- Hana told us that it would connect to Mainnet. Mainnet is for real money, and our students must never use it.
- [Another team's test](https://github.com/Astrea-Payouts/astrea/pull/145) says that Hana can pay on Stellar Testnet. It was not merged and it has no screenshots. We did not see the same thing, and we do not know why.

So Hana stays **off**. We can test it again when Hana clearly shows Stellar Testnet.

## Wallets we left out

| Wallet | Laptop | Phone | Testnet | Signs our contract payment | Why we left it out |
| --- | --- | --- | --- | --- | --- |
| **Hana** | Yes, but it said Mainnet | Not sure | We saw no Stellar Testnet choice. Another team says yes | Not sure. Another team says yes | It wanted to connect to Mainnet in our test. It is built in, but **off** |
| **xBull** | Yes | Not sure | Yes, says the same team | Yes, says the same team | License question. Its code on GitHub is open source (AGPL-3.0), but the package that the kit installs states no license |
| **D'CENT** | Not sure | Yes, in its own app | [Yes, in its app](https://dev-docs.dcentwallet.com/in-app-browser/stellar-network) | Not sure | No proof for our contract payment |
| **OneKey** | Yes | Not sure | [Yes, in its code](https://github.com/OneKeyHQ/app-monorepo) | Not sure | No proof for our contract payment |
| **GHOSTSIG** | Yes | Not sure | Yes, in the kit's code | Not sure | [Its website](https://ghostsig.dev) says it is beta and not audited |
| **Ledger** | Yes, needs the device | No | Yes, in the kit's code | Not sure | Needs a device, and may need "blind signing": approving without seeing the details |
| **Trezor** | Yes, needs the device | Not sure | Not sure | Not sure | Needs a device, and the kit asks us for a contact email |
| **Rabet** | Yes | Not sure | Yes | No | It refused a contract payment in the other team's test |
| **Klever** | Yes | Not sure | Yes, in that test | No | It refused a contract payment in that test |
| **LOBSTR** | Yes | Not sure | Not sure | Not sure | The kit cannot tell it to use Testnet. Its package has the GPL license |
| **MetaMask** | Yes | Not sure | No | No | The package that the kit uses lists only Mainnet |
| **HOT Wallet** | Not sure | Not sure | No | No | The kit always uses Mainnet for it. Its package states no license |
| **Bitget** | Yes | Not sure | Not sure | Not sure | No proof for Testnet |
| **Scopuly** | Not sure | Not sure | Not sure | Not sure | No proof for Testnet |
| **Cactus Link** | Yes | Not sure | Not sure | Not sure | No proof for Testnet. It may need a company account |
| **Fordefi** | Yes | Not sure | Not sure | Not sure | No proof for Testnet. It may need a company account |
| **WalletConnect** | Yes | Yes | Not checked | Not checked | Stays off. It needs a project ID, and its license is not open source |

## How we keep it on Testnet

- **Varial** tells us its network. We check it when the student connects, and again before paying.
- **Albedo** cannot tell us. We ask it to sign for Testnet.
- **Hana** is off. It cannot tell us its network through the kit. If we ever turn it on, we ask it to sign for Testnet, and then check the signature **before we send anything**. When it is for another network, another account or another payment, we send nothing and show a simple message.

We did not change any security setting for this. The Hana icon is our own copy.

## Turn Hana on or off

**Keep it off for now** (see [why](#why-we-do-not-show-hana-to-students)).

Open `public/tester-wallet-list.js` and change one word: `on: false` hides Hana, `on: true` shows it.

One test checks that Hana is off (`tests/tester-kit.test.js`, "Hana is off until..."). When we turn Hana on for students, change that test too.

## Test Hana again later

Do this only when Hana clearly shows a choice for **Stellar Testnet**. On December 31, 2026 it did not.

Use a **new** wallet with no real money. Never type a recovery phrase or secret key into our page.

1. In Chrome or Edge, install Hana from [its official website](https://www.hanawallet.io/). Make a **new** wallet and write the recovery phrase on paper.
2. Look in Hana's settings for the network, and choose **Stellar Testnet**. If you cannot find it, stop here.
3. In `public/tester-wallet-list.js`, change `on: false` to `on: true`, and save.
4. In the project folder, run `npm start`. Open <http://localhost:3000/dashboard> in the same browser.
5. Click **Student**. In Payments, click **Pay with Stellar**.
6. In step 2, click **More wallets**, then **Connect with Hana**. If Hana says Mainnet, refuse and stop. Check that the address is the same as in Hana.
7. In step 3, click **Get free test XLM**.
8. In step 4, click the pay button. Before you approve, check in Hana that it says **Testnet**. If it says Mainnet or Public, refuse.
9. When you see **Payment successful!**, click **View on Stellar Expert**. The address of that page must have `/testnet/` in it. Keep the transaction hash.
10. Change `on: true` back to `on: false`, and save. Press Ctrl+C to stop the website.

This is a real Testnet payment, so it uses one demo invoice and is counted in the live results.

If it fails, keep Hana off, and write down the message and the step.

## Add another wallet later

1. Check it first, and add what you found to the tables above.
2. Import its module in `tools/wallet-kit/entry.js`, and add it to the last line there.
3. Build the kit file (see `tools/wallet-kit/README.md`).
4. Save its icon in `public/vendor/`, and add the wallet to `public/tester-wallet-list.js` with `on: false`.
5. Raise the `?v=` number of `tester-wallet-list.js` in `public/pay.html`, and of the kit file in `public/contract-wallet.js`. Add the wallet to the lists in `tests/tester-kit.test.js`, and run the tests.
6. Make one real Testnet payment with it. Only then change it to `on: true`.
