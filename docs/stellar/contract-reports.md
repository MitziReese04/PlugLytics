# Contract reports

Stellar **Testnet** only. Every day, PlugLytics compares the payments and refunds that it saved with the tuition contract. The admin sees the result, downloads it as a CSV file, and can save the file's fingerprint (its SHA-256 hash) in the contract.

These reports are separate from the older [settlement reports](./settlement.md), which are only for memo payments.

## What is compared

A day is from midnight to midnight UTC. In the Philippines that is 8 AM to 8 AM.

1. Every payment and refund event of that day, with what we saved: invoice, amount, currency, wallet, transaction and time.
2. Every invoice that we marked as paid that day, and its price.
3. The contract's totals of every invoice of that day.

| Result | Meaning |
| --- | --- |
| Matched | Both are the same |
| Missing | The contract has it, but our records do not |
| Extra | Our records have it, but the contract does not |
| Mismatch | Both have it, but something is not the same |
| Duplicate | Our records have it more than once |

**The totals are from now, the report can be for an older day.** So payments and refunds made after that day are taken off first.

**Older invoices.** An invoice can have payments or refunds from before our records started. That is not a difference. The report says: "This invoice has history that is older than our records".

## When a report cannot be made

Then the page says why. It never shows "Everything matches" when something was not checked.

| Reason | What happens |
| --- | --- |
| Stellar does not answer, or its answer is not complete | Nothing is compared. The daily job tries again every 15 minutes |
| Our records started later than that day | That day gets no report |
| The day is older than about 7 days and has no report | Stellar deleted its events, so it is too late |
| The live website on Vercel | Its database is temporary, so it makes no reports |
| The day is not over | Wait until 8:15 AM in the Philippines |

To see that an answer is complete, we read all events twice, and add them up to the contract's own totals. One limit: for an invoice that is older than our records, the totals cannot prove this. Then only the second reading protects us.

**Older days.** A finished report is saved and never changes. A correction is a new version. When the server was off, the daily job makes the missed days later, as long as Stellar still has the events.

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Starts the website and the daily job |
| `npm run contract-report -- collect` | Saves every payment and refund that Stellar still has |
| `npm run contract-report -- status` | Shows since when our records are complete, and the last safe time for each day |
| `npm run contract-report` | Makes the report of every finished day that has none |
| `npm run contract-report -- 2026-12-31` | Makes the report of that day again |
| `npm run contract-report -- file 2026-12-31 report.csv` | Saves the CSV file of that day |
| `npm run demo:reports` | Opens a demo with wrong records on purpose, on port 3001 |

None of them pays, registers, refunds or approves anything.

## Saving the hash in the contract

Admins only, on the page **Contract reports**:

1. Click **View** at the day, then **Connect admin wallet**.
2. Check the hash and the fee, then click **Approve in my wallet**.
3. The page says "Done" only after the contract itself shows the hash.

The server prepares the transaction. The admin's own wallet signs it. The server then checks that it is exactly this date and hash, and sends it. The server has no secret key for this.

A saved hash can be read from the contract for about 30 days, unless it is renewed. The transaction stays in the history of Testnet until Testnet is erased.

## Check a file yourself

Anyone can do this. No account is needed. Do not open and save the file in Excel first, because that can change it.

**1. Get the hash of the file.**

| Computer | Command |
| --- | --- |
| Windows (PowerShell) | `Get-FileHash report.csv` |
| Mac | `shasum -a 256 report.csv` |
| Linux | `sha256sum report.csv` |

**2. Get the hash from the contract.** Install the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli). Write the day as `YYYYMMDD`. This only reads:

```bash
stellar contract invoke --id CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK --network testnet --send=no --source-account GDFLVPMHEQ6EMBCINJ4LAXKJVZDE3BBVB5E4JBN3CJS2I6VPH24AXQNU -- get_latest_report --date 20261222
```

**3. Compare them.** The same letters and numbers mean that the file was not changed. Capital letters do not matter.

You can try it now with our Week 1 sample, [week1-sample-report.json](../week1-sample-report.json), and the day `20261222`. Both hashes are `f6443773aae9ae035bf2a2f79d12c6e418499a34dd580a605bcc5ccc2e2457e5`.

An admin can do the same on the page, under **Check a report file**.

## What is in the file

Only public data: the invoice ID in the contract (`PL-...`), wallets, amounts, transactions and times. No names, and none of our own invoice numbers. The same data always gives the same file, so also the same hash.

## Endpoints

For admins only, under `/api/v1/contract-reports`: `GET /`, `GET /:id`, `GET /:id/report.csv`, `GET /hashes?date=`, `POST /run`, `POST /:id/prepare`, `POST /:id/submit` and `GET /:id/anchor`.
