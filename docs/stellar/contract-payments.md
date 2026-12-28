# Payments through the tuition contract

Stellar **Testnet** only, no real money. The contract is described in [contracts/tuition](../../contracts/tuition/README.md).

## How an invoice gets into the contract

1. In **Invoices**, the admin clicks **Register** and chooses XLM or USDC.
2. The admin connects the contract's admin wallet. Any other wallet is refused.
3. The page shows the invoice ID, the amount and the highest possible fee. Then the admin approves it in the wallet.
4. The server checks that the signed transaction is exactly this registration, and sends it.
5. The list shows **Registered** only after the contract confirms it.

The website and the server never see a wallet's secret key.

## How a student pays

1. In **Payments**, the student clicks **Pay with Stellar** on an own invoice. Students see and pay only their own invoices.
2. The student connects a wallet. The page shows the amount, the asset and the estimated network fee.
3. The student approves the payment in the wallet, within 5 minutes.
4. The server checks that the signed payment is exactly for this invoice and the amount that is still due, and sends it.
5. The page thanks the student only after the contract confirms the payment.

A wallet needs a one-time permission (a trustline) before it can hold USDC. When it is missing, the page offers **Allow USDC**. Free test USDC: <https://faucet.circle.com>, choose Stellar Testnet.

An invoice that is not registered shows **Pay with a memo**, the older way to pay, which stays as a backup.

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
| `POST /api/v1/contract-payments/:id/submit` | Checks and sends the signed payment. Body: `signedTransaction` |
| `POST /api/v1/contract-payments/:id/allow-usdc/prepare` and `/submit` | The same two steps for the USDC permission |
| `GET /api/v1/contract-payments/:id` | The status from the contract. `?transaction=<hash>` adds the result of that transaction |
