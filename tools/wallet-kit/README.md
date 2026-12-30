# Wallet kit

The dashboard and the student guide connect to Stellar wallets with [Stellar Wallets Kit](https://stellarwalletskit.dev) 2.8.0 (MIT license). This folder packs it into one file, `public/vendor/stellar-wallets-kit.js`, so the website loads it from itself and not from another server.

It holds three wallets: Varial, Hana (both need nothing extra), and Albedo (`@albedo-link/intent` 0.12.0, MIT license, see `public/vendor/albedo-LICENSE.txt`).

You only need this to update the kit:

```
cd tools/wallet-kit
npm ci --ignore-scripts
npm run build
```

Commit the new file, and raise the `?v=` number in `public/contract-wallet.js`.

To add a wallet, follow [docs/stellar/wallets.md](../../docs/stellar/wallets.md).
