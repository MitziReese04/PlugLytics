# Notes for the Week 1 report

## Problem: storage rent on Testnet was very high

**What happened (December 22-23, 2026)**

- Stellar charges *rent* to keep data stored. Testnet was about 2.6% over its storage target, and above the target the price rises steeply. We calculated about 350 times the price at the target.
- The first code upload cost 3,435 test XLM. The deployment was then refused, because it needed about 47,032 test XLM.
- The main cause was in our contract: it asked for 90 days of storage for its settings and for its code. The code is by far the most expensive part.

**How we fixed it**

- Data is now stored for 30 days, not 90. It is renewed only when less than 7 days are left.
- Payments never renew the contract code. The school does that from its own wallet.
- We compared build settings. The chosen one made the file 12,005 bytes instead of 14,766, and about 11% cheaper to upload.
- The scripts ask Testnet for the price first and stop above a limit.
- New tests prove that a payer does not pay for renewal while there is enough time, and never pays to renew the code.

**Result**

| Cost in test XLM | Before | After |
| --- | --- | --- |
| Upload the code | 3,435.31 | 3,095.19 |
| Deploy | about 47,032 (refused) | 56.57 |
| One payment | not measured | 22.27 |

The upload was paid twice, because the first version could not be used.

**Still open**

- The contract code must be renewed again and again while we need it. The next date is in [week1-evidence.md](./week1-evidence.md#storage-that-must-be-renewed).
- Testnet prices can change at any time, so check them again before inviting testers.

## Tester page tests (December 23, 2026)

We tested the page in Microsoft Edge with a stand-in for the Varial wallet and new throwaway Testnet accounts. These are our own tests, not testers. They used two extra invoices, which are not part of the 20 and are never counted:

| Invoice | Payment transaction | Fee (test XLM) |
| --- | --- | --- |
| `PL-RCVHDHJR` | `81f23fee2b6c34d19d054fadf5df41d3c375496a487188dac11ab930843b508d` | 22.93 |
| `PL-SRSDLV73` | `0d617623d4a7ac4675a674080f84701943f830676c84ebb68f12b4a81ad57179` | 22.93 |

The page showed an estimated fee of 26.37 test XLM. The estimate is a maximum, so the real fee is a little lower.

## Public link test (December 23, 2026)

We tested the public link in Microsoft Edge with stand-in wallets and new throwaway Testnet accounts. These are our own tests, not testers. They used four extra invoices, which are not on any list and are never counted: `PL-F63EFDZL`, `PL-UWBGHLWR`, `PL-D7VACW5H`, `PL-TSAM7THT`.

- Two people approved a payment for the same invoice at the same moment. The contract accepted only one. The other person did not pay the 5 test XLM, but lost a network fee of 0.0008928 test XLM, and then got another invoice.
- One person approved late, after someone else had paid. The page did not send that payment.
- Registering the 30 public invoices cost 0.46 test XLM.

Limits: one person can use many wallets, so "different wallets" is not proof of different people. Someone could also use up the 30 invoices on purpose.

## To include in docs/next-weeks.md

- Run contract tests on GitHub. Our SOW needs it by the final version.
- Before any real use, stop strangers from blocking an invoice by making tiny payments from 10 wallets.
