# Test scenarios

Updated on January 2, 2027. Everything is on Stellar **Testnet**, with no real money.

This is the list of test cases that our SOW asks for. Every case has one of these results: **Pass**, **Fail**, **Blocked** (we tried, but something outside our work stopped us) or **Not run**.

The column **How** says what kind of proof it is:

- **Automated**: a test in this repository. It uses a simulated network or stand-in answers. We ran all of them on December 31, 2026, on our computer: contract 61 passed, website 957 passed, 0 failed. On January 2, 2027, on the `week3-reconciliation` branch: contract 61 passed, website 1081 passed, 0 failed.
- **Program on Testnet**: a program signed it with a test wallet, on the real Testnet.
- **Person, real wallet**: someone from our team did it by hand. These are not outside testers.

| Result | Test cases |
| --- | --- |
| Pass | 52 |
| Fail | 0 |
| Blocked | 0 |
| Not run | 7 |
| Total | 59 |

## Contract: every function

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 1 | Setup: the constructor saves the administrator, the treasury and the allowed assets | The settings are saved | **Pass** | Automated, and program on Testnet | [constructor.rs](../contracts/tuition/src/test/constructor.rs): `saves_settings`, `emits_event`. Testnet: [1c000fa1](https://stellar.expert/explorer/testnet/tx/1c000fa15ae996431ab8851819a291fed7573243971ebeb33deb9d572050576b) |
| 2 | Register an invoice | The invoice is saved with its asset and amount | **Pass** | Automated, and program on Testnet | [register_invoice.rs](../contracts/tuition/src/test/register_invoice.rs): `admin_saves_invoice`, `accepts_every_allowed_asset`. Testnet: [dde4cd69](https://stellar.expert/explorer/testnet/tx/dde4cd69f436f9a61de2ddcc3f69859fa67c36364d986bc301fdada491381110) |
| 3 | Pay an invoice, in full or in parts | The money goes straight to the treasury, and the invoice shows it | **Pass** | Automated, and program on Testnet | [pay.rs](../contracts/tuition/src/test/pay.rs): `full_payment_goes_to_the_treasury`, `part_payments_add_up`, `usdc_invoice_is_paid_in_usdc`. Testnet: [d2ff985e](https://stellar.expert/explorer/testnet/tx/d2ff985e659ec39ea6ac54ec418987a4633ec0dd583a2481523dffa4d28b4c9c) |
| 4 | Refund a payment, called directly on the contract | The money goes back to the wallet that paid | **Pass** | Automated, and program on Testnet | [refund.rs](../contracts/tuition/src/test/refund.rs): `needs_only_the_admins_signature_after_the_allowance`, `usdc_refund_comes_back_in_usdc`. Testnet, in XLM: [333459c4](https://stellar.expert/explorer/testnet/tx/333459c42bf8968db8d25a9e999f502b54eceaa5c2e30c6bf3dc0abffc189532) |
| 5 | Save a report hash, called directly on the contract | The hash is saved. A correction gets a new version, and the old one stays | **Pass** | Automated, and program on Testnet | [anchor_report.rs](../contracts/tuition/src/test/anchor_report.rs): `admin_saves_a_report_hash`, `corrections_keep_every_older_version`. Testnet, with a sample report: [aeb6dc53](https://stellar.expert/explorer/testnet/tx/aeb6dc53b794ba3e608da6d3a41c927e17fb5c2bf004eaf9c121639de5ab5ab8) |
| 6 | Read functions: settings, invoice, reports and version | They give back what was saved | **Pass** | Automated | [reads.rs](../contracts/tuition/src/test/reads.rs): `invoice_shows_due_paid_and_refunded`, `every_report_version_can_be_read`. [constructor.rs](../contracts/tuition/src/test/constructor.rs): `saves_settings` |
| 7 | Upgrade the contract code | The new code runs, and the saved data stays | **Pass** | Automated | [upgrade.rs](../contracts/tuition/src/test/upgrade.rs): `admin_upgrade_keeps_the_saved_data`. Not done on Testnet |

## Contract: every failure

Every case must fail, and change nothing.

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 8 | Registering without permission | Refused | **Pass** | Automated | [register_invoice.rs](../contracts/tuition/src/test/register_invoice.rs): `rejects_anyone_but_the_admin`. On the website: [contract-routes.test.js](../tests/contract-routes.test.js): "only admins can use it", "another wallet is refused, with the address of the right one" |
| 9 | Refunding without permission | Refused | **Pass** | Automated | [refund.rs](../contracts/tuition/src/test/refund.rs): `rejects_anyone_but_the_admin` |
| 10 | Saving a report hash without permission | Refused | **Pass** | Automated | [anchor_report.rs](../contracts/tuition/src/test/anchor_report.rs): `rejects_anyone_but_the_admin_even_for_corrections` |
| 11 | Upgrading without permission | Refused | **Pass** | Automated | [upgrade.rs](../contracts/tuition/src/test/upgrade.rs): `rejects_anyone_but_the_admin` |
| 12 | Paying without the student's own signature | Refused. The student must sign their own payment | **Pass** | Automated | [pay.rs](../contracts/tuition/src/test/pay.rs): `rejects_payment_without_the_payers_signature`, `payer_signs_the_payment_and_the_transfer` |
| 13 | Overpayment: more than what is left to pay | Refused (`Overpayment`) | **Pass** | Automated | [pay.rs](../contracts/tuition/src/test/pay.rs): `rejects_overpayment` |
| 14 | Paying an invoice that is already paid | Refused (`AlreadyPaid`) | **Pass** | Automated | [pay.rs](../contracts/tuition/src/test/pay.rs): `rejects_invoice_already_paid` |
| 15 | Unknown invoice: paying, refunding and reading | Refused (`InvoiceNotFound`) | **Pass** | Automated | [pay.rs](../contracts/tuition/src/test/pay.rs): `rejects_unknown_invoice`. [refund.rs](../contracts/tuition/src/test/refund.rs): `rejects_unknown_invoice`. [reads.rs](../contracts/tuition/src/test/reads.rs): `unknown_invoice_is_not_found` |
| 16 | Paying in the wrong asset | Refused (`WrongAsset`) | **Pass** | Automated | [pay.rs](../contracts/tuition/src/test/pay.rs): `rejects_wrong_asset` |
| 17 | Registering an invoice in an asset that is not allowed | Refused (`AssetNotAllowed`) | **Pass** | Automated | [register_invoice.rs](../contracts/tuition/src/test/register_invoice.rs): `rejects_asset_that_is_not_allowed` |
| 18 | Amounts of zero or less: registering, paying and refunding | Refused (`InvalidAmount`) | **Pass** | Automated | `rejects_zero_and_negative_amounts` in [register_invoice.rs](../contracts/tuition/src/test/register_invoice.rs), [pay.rs](../contracts/tuition/src/test/pay.rs) and [refund.rs](../contracts/tuition/src/test/refund.rs) |
| 19 | Registering the same invoice twice | Refused (`InvoiceExists`), and the first one stays | **Pass** | Automated | [register_invoice.rs](../contracts/tuition/src/test/register_invoice.rs): `rejects_duplicate_and_keeps_the_first` |
| 20 | A refund above the amount paid | Refused (`RefundTooLarge`) | **Pass** | Automated | [refund.rs](../contracts/tuition/src/test/refund.rs): `never_returns_more_than_was_paid`, `one_payer_cannot_get_another_payers_money` |
| 21 | A refund to a wallet that did not pay | Refused (`PayerNotFound`) | **Pass** | Automated | [refund.rs](../contracts/tuition/src/test/refund.rs): `rejects_wallet_that_did_not_pay` |
| 22 | A refund when the treasury's permission is missing, too small or too old | Refused (`AllowanceTooLow`) | **Pass** | Automated | [refund.rs](../contracts/tuition/src/test/refund.rs): `rejects_missing_small_or_expired_allowance` |
| 23 | Not enough money in the student's wallet, or in the treasury | The payment or refund fails, and nothing is saved | **Pass** | Automated | [pay.rs](../contracts/tuition/src/test/pay.rs): `not_enough_money_saves_nothing`. [refund.rs](../contracts/tuition/src/test/refund.rs): `empty_treasury_saves_nothing` |
| 24 | The treasury pays itself, or an 11th wallet pays one invoice | Refused (`InvalidPayer`, `TooManyPayers`) | **Pass** | Automated | [pay.rs](../contracts/tuition/src/test/pay.rs): `rejects_the_treasury_paying_itself`, `rejects_an_eleventh_payer` |
| 25 | Setup with no assets, or with too many | Refused (`InvalidAssetList`) | **Pass** | Automated | [constructor.rs](../contracts/tuition/src/test/constructor.rs): `rejects_no_assets`, `rejects_too_many_assets` |
| 26 | A report with a wrong date, the same hash twice in a row, or a report that does not exist | Refused (`InvalidDate`, `ReportUnchanged`, `ReportNotFound`) | **Pass** | Automated | [anchor_report.rs](../contracts/tuition/src/test/anchor_report.rs): `checks_dates`, `rejects_the_same_hash_twice_in_a_row`. [reads.rs](../contracts/tuition/src/test/reads.rs): `unknown_report_is_not_found` |
| 27 | An upgrade to code that was never uploaded | Refused | **Pass** | Automated | [upgrade.rs](../contracts/tuition/src/test/upgrade.rs): `rejects_code_that_was_never_uploaded` |

## Contract and website together

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 28 | Amounts match exactly between the website and the contract | The student pays exactly what the contract says, not what the browser says | **Pass** | Automated | [contract-payments.test.js](../tests/contract-payments.test.js): "the amount comes from the contract, not from the browser", "after a part payment, only the rest is asked". [contract-pay.test.js](../tests/contract-pay.test.js): "the amount left is exact" |
| 29 | No names or personal data in the contract | Only random codes are accepted as invoice IDs. The contract keeps amounts, times, report hashes and public wallet addresses, and has no field for a name | **Pass** | Automated, and reading the code | [register_invoice.rs](../contracts/tuition/src/test/register_invoice.rs): `rejects_ids_that_are_not_random_codes`. [contract-routes.test.js](../tests/contract-routes.test.js): "uses the fixed school rate, and an ID that shows nothing about the student". [The saved fields](../contracts/tuition/src/types.rs) |

## Payments

"Our laptop" means that the website ran on a team member's laptop, not on the live website.

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 30 | Pay in XLM on a laptop | The invoice is paid in the contract | **Pass** | Person, real wallet | [bf85d7f3](https://stellar.expert/explorer/testnet/tx/bf85d7f3d6f227ecc63bb4c201344a7330a13457418499b47cd5de0a6dd206fc) (our laptop) and [6f7a8047](https://stellar.expert/explorer/testnet/tx/6f7a8047669b9adda4e72f70dda06531f61e01ad6a21b3b7d9bd91b9041d05ed) (we did not note where the website ran) |
| 31 | Pay in USDC on a laptop | The invoice is paid in the contract | **Pass** | Person, real wallet | [9eca970f](https://stellar.expert/explorer/testnet/tx/9eca970ff4e05846c3cda94ec184abae12927487179cef83eb6cc8715b627e1e) (our laptop), [picture](./week2-screenshots/usdc-laptop-paid.png) |
| 32 | Pay in XLM on a phone | The invoice is paid in the contract | **Pass** | Person, real wallet, Android | [f7439338](https://stellar.expert/explorer/testnet/tx/f743933889c34d7d0bed114662abffa4c99c8d780defd8e78a4256af6ef3688e) and, with a QR code, [b162c0a5](https://stellar.expert/explorer/testnet/tx/b162c0a5810b2d715b6857f0b6a17b133476b393c4bad84deb6c44af2662b174) (website on our laptop), [picture](./week2-screenshots/qr-phone-paid.png) |
| 33 | Pay in USDC on a phone | The invoice is paid in the contract | **Pass** | Person, real wallet, Android | [c419072a](https://stellar.expert/explorer/testnet/tx/c419072ad7659a5bb02b7542a236f3b04930e2fce3a529fe23804442d74f75fe) (website on our laptop), [picture](./week2-screenshots/usdc-phone-paid.png) |
| 34 | Pay on an iPhone | The invoice is paid in the contract | **Not run** | - | We have not tried an iPhone |
| 35 | The student refuses to sign in the wallet | Nothing is sent, and the student can try again | **Pass** | Automated, with stand-in wallets | [contract-pay.test.js](../tests/contract-pay.test.js): "a refused signature sends nothing, and can be tried again". [tester-student.test.js](../tests/tester-student.test.js): "a blocked, closed or refused Albedo window is explained, and nothing is sent". Not written down with a real wallet |
| 36 | The administrator refuses to sign, or uses the wrong wallet | Nothing is sent | **Pass** | Automated, with stand-in wallets | [contract-admin.test.js](../tests/contract-admin.test.js): "a refused signature or the wrong wallet sends nothing" |
| 37 | The signed payment was changed, or belongs to another invoice | The website refuses to send it | **Pass** | Automated | [contract-payments.test.js](../tests/contract-payments.test.js): "a wallet that changed anything, such as the fee, is refused", "a proof for another invoice, student or action is refused, and so is a missing one" |
| 38 | The memo payment still works as a backup | The website finds the payment by its memo, and marks the invoice as paid | **Pass** | Automated, and program on Testnet | [bc674d2e](https://stellar.expert/explorer/testnet/tx/bc674d2edbd9364e81956976556809d2ee366809802fb17a9fac9a541c9ba4e0), [picture](./week2-screenshots/memo-paid.png). [contract-routes.test.js](../tests/contract-routes.test.js): "still work for an invoice that is not registered" |

## Watcher

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 39 | One XLM payment, one USDC payment and one payment from a phone are confirmed by the watcher, without anyone clicking | The invoices are marked as paid, and one webhook is sent for each | **Pass** | Person, real wallet. The watcher ran later, on our computer | [webhook log](./week2-evidence.md#webhook-log), run 1: XLM [6f7a8047](https://stellar.expert/explorer/testnet/tx/6f7a8047669b9adda4e72f70dda06531f61e01ad6a21b3b7d9bd91b9041d05ed), USDC [5c1dc437](https://stellar.expert/explorer/testnet/tx/5c1dc437fa5001a2f98dbf921c69a3a4257f404b8175b9b5999aa38042ed2e5a), phone [f7439338](https://stellar.expert/explorer/testnet/tx/f743933889c34d7d0bed114662abffa4c99c8d780defd8e78a4256af6ef3688e) |
| 40 | Duplicate events: the watcher reads the same events again | No payment is recorded twice, and no webhook is sent twice | **Pass** | Automated, and program on Testnet | [watcher log](./week2-evidence.md#watcher-log) and [webhook log](./week2-evidence.md#webhook-log), run 3. [contract-watcher.test.js](../tests/contract-watcher.test.js): "events that are read again are recognised, and nothing is counted twice", "a payment is recorded, confirmed and announced once" |
| 41 | The watcher restarts | It continues where it stopped, finds what was paid in between, and sends no webhook twice | **Pass** | Automated, and program on Testnet | [watcher log](./week2-evidence.md#watcher-log) (a payment while the server was off) and [webhook log](./week2-evidence.md#webhook-log), run 2. [contract-watcher.test.js](../tests/contract-watcher.test.js): "continues after the saved position, and finds what was paid in between" |

**Limit:** the webhooks were tested on our computer. The live website on Vercel does not send webhooks for contract payments ([why](./stellar/contract-payments.md#paid-automatically-the-watcher)).

## Week 3

These are the reports about the contract ([how they work](./stellar/contract-reports.md)). The older reconciliation for **memo** payments is separate ([reconciliation.test.js](../tests/reconciliation.test.js)), and is not proof for these rows.

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 42 | Reconciliation with the contract, on clean data | Zero differences | **Pass** | Automated, and on real Testnet data | [contract-compare.test.js](../tests/contract-compare.test.js): "shows 0 differences". On January 2, 2027, our program compared January 1, 2027 with the real contract, with a test copy of the database: 1 payment, 0 differences. Making it again gave the same hash |
| 43 | Reconciliation with an injected difference: a payment is missing in our records | It is reported | **Pass** | Automated | [contract-compare.test.js](../tests/contract-compare.test.js): "a missing payment" |
| 44 | Reconciliation with an injected difference: our records have an extra payment | It is reported | **Pass** | Automated | [contract-compare.test.js](../tests/contract-compare.test.js): "an extra payment" |
| 45 | Reconciliation with an injected difference: an amount does not match | It is reported | **Pass** | Automated | [contract-compare.test.js](../tests/contract-compare.test.js): "a wrong amount" |
| 46 | The website saves the hash of the reconciliation report in the contract | The hash in the contract is the hash of the report | **Not run** | - | Built, and tested with a stand-in wallet ([contract-report-routes.test.js](../tests/contract-report-routes.test.js): "prepares, sends, and shows it as saved only when the contract has it"). The real approval in the admin wallet is not done yet |
| 47 | CSV export of the contract reconciliation | The file has every line of the report | **Pass** | Automated | [contract-report-routes.test.js](../tests/contract-report-routes.test.js): "the downloaded file has every line, and its hash is the report's hash" |
| 56 | Reconciliation with an injected difference: a wrong currency | It is reported | **Pass** | Automated | [contract-compare.test.js](../tests/contract-compare.test.js): "a wrong currency" |
| 57 | Reconciliation with an injected difference: a wrong, a missing or an extra refund | It is reported | **Pass** | Automated | [contract-compare.test.js](../tests/contract-compare.test.js): "a wrong, a missing and an extra refund" |
| 58 | Reconciliation with an injected difference: a payment is saved twice | It is reported as a duplicate | **Pass** | Automated | [contract-compare.test.js](../tests/contract-compare.test.js): "a duplicate payment" |
| 59 | Stellar does not answer, or leaves out events | The report says "cannot be made", and never 0 differences | **Pass** | Automated | [contract-reports.test.js](../tests/contract-reports.test.js): "when Stellar leaves out every event, or only one", "when Stellar stops in the middle of the events" |

## Week 4: not run yet

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 48 | One refund, signed in the administrator's wallet through the website | The money goes back to the wallet that paid | **Not run** | - | Week 4. Today, only our script can do it (row 4) |
| 49 | A refund above the amount paid, through the website | Refused | **Not run** | - | Week 4. The contract itself refuses it (row 20) |
| 50 | No Stellar secret key on the server | The server has none | **Not run** | - | Week 4. The older memo refunds still need one |
| 51 | The website runs on Render, with HTTPS and database backups | It runs there, and a backup can be restored | **Not run** | - | Week 4. Today it runs on Vercel |
| 52 | A reviewer pays on the public demo and sees the invoice marked as paid | The invoice is marked as paid | **Not run** | - | Week 4 |

## Always

| # | Test case | Expected result | Real result | How | Proof |
| --- | --- | --- | --- | --- | --- |
| 53 | Mainnet stays off | Without the Testnet setting, the website refuses to make payments | **Pass** | Automated | [contract-invoice-id.test.js](../tests/contract-invoice-id.test.js): "are refused outside Testnet". [payments.test.js](../tests/payments.test.js): "refuses to create requests when configured for production". [tester-security.test.js](../tests/tester-security.test.js): "use Testnet, and the contract we deployed" |
| 54 | Zero Mainnet transactions | None | **Pass**, for the two wallets we checked | Person, on Stellar Expert | On December 31, 2026, a team member opened the Mainnet pages of our [admin wallet](https://stellar.expert/explorer/public/account/GDFLVPMHEQ6EMBCINJ4LAXKJVZDE3BBVB5E4JBN3CJS2I6VPH24AXQNU) and our [treasury wallet](https://stellar.expert/explorer/public/account/GBGZAJT6GAUVQF7ETEDETDVYZYLUTQI33YNXWFBHINU67ARJHJO6DWYV). Both say "Account does not exist on the network". We will check again before the final report |
| 55 | GitHub runs all tests on every push | The website, extension and contract tests run on every branch | **Pass** | Automated, on GitHub | The first push of the `contract-checks` branch, without a pull request, on December 31, 2026: [both jobs passed](https://github.com/MitziReese04/PlugLytics/actions/runs/52912989247). Set up in [ci.yml](../.github/workflows/ci.yml) |
