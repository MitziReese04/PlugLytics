# PlugLytics tuition contract

A small program (a *smart contract*) that takes tuition payments on the **Stellar Testnet**. Never use it on Mainnet.

Everything saved in a contract is public. Never put names, emails or student data in it. Invoice IDs must be random codes such as `PL-7K3M9QXA`.

## Functions

| Function | Who signs | What it does |
| --- | --- | --- |
| `__constructor` | Runs once, at deployment | Saves the admin, the school treasury and the allowed assets |
| `register_invoice` | Admin | Saves an invoice ID, asset and amount due |
| `pay` | Payer | Sends tokens from the payer to the treasury, in full or in part |
| `refund` | Admin | Sends tokens from the treasury back to a wallet that paid |
| `anchor_report` | Admin | Saves the SHA-256 hash of a day's report as a new version |
| `upgrade` | Admin | Replaces the contract code; the contract ID and data stay |
| `get_invoice` | Nobody | Amount due, paid, refunded, and what each wallet paid |
| `get_report`, `get_latest_report`, `get_report_versions` | Nobody | Saved report hashes |
| `get_config`, `version` | Nobody | Settings and code version |

Amounts are whole numbers in the asset's smallest unit: 1 XLM is `10000000`. Dates are `YYYYMMDD`, such as `20261223`.

## Rules

- An invoice can have up to 10 different payers. Payments can never add up to more than the amount due.
- A refund never returns more than that wallet paid, and it does not reopen the invoice.
- A saved report hash is never replaced or deleted. A correction for the same date becomes version 2, 3, and so on.
- Every change emits an event. Payment events hold the invoice ID, payer, asset and amount.
- Saved data expires if nobody renews it. New data lasts about 30 days. When less than 7 days are left, the next change to it renews it to about 30 days.
- The contract code expires too, and is much more expensive to renew. Payments never renew it: the school does that from its own wallet.

## Who signs a refund

The money is in the treasury wallet, so the treasury must give permission first:

1. **Treasury, once:** calls `approve` on the token, for example "this contract may return up to 100 XLM until this date".
2. **Admin, for each refund:** signs `refund`.

The allowance ends on its date and must then be approved again. Refunds without enough allowance fail with `AllowanceTooLow`.

## Build and test

Needs Rust 1.91 or newer with the `wasm32v1-none` target, and Stellar CLI 30 or newer. Run in this folder:

```bash
cargo test
stellar contract build
```

`src/test/fixtures/tuition_v2.wasm` is used only by the upgrade tests. It is this contract built with `VERSION` set to 2.

## Credit

The payment, storage renewal, upgrade and testing patterns, and a few short storage helpers, are adapted from [Doqtri](https://github.com/armlynobinguar/doqtri), used under the MIT License:

> MIT License
>
> Copyright (c) 2026 Doqtri contributors
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
