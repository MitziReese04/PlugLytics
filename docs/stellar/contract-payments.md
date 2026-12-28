# Payments through the tuition contract

Stellar **Testnet** only, no real money. The contract is described in [contracts/tuition](../../contracts/tuition/README.md).

## How an invoice gets into the contract

1. In **Invoices**, the admin clicks **Register** and chooses XLM or USDC.
2. The admin connects the contract's admin wallet. Any other wallet is refused.
3. The page shows the invoice ID, the amount and the highest possible fee. Then the admin approves it in the wallet.
4. The server checks that the signed transaction is exactly this registration, and sends it.
5. The list shows **Registered** only after the contract confirms it.

The website and the server never see a wallet's secret key.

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

## Endpoints (admin only)

| Endpoint | What it does |
| --- | --- |
| `POST /api/v1/contract-invoices/:id/prepare` | Checks the invoice and returns the transaction to sign. Body: `asset`, `walletAddress` |
| `POST /api/v1/contract-invoices/:id/submit` | Checks and sends the signed transaction. Body: `asset`, `signedTransaction` |
| `GET /api/v1/contract-invoices/:id` | The status, straight from the contract: `not_registered`, `submitting`, `registered` or `paid` |
