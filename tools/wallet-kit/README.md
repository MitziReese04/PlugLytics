# Wallet kit

The dashboard connects to Stellar wallets with [Stellar Wallets Kit](https://stellarwalletskit.dev) 2.8.0 (MIT license). This folder packs it into one file, `public/vendor/stellar-wallets-kit.js`, so the website loads it from itself and not from another server.

You only need this to update the kit:

```
cd tools/wallet-kit
npm ci --ignore-scripts
npm run build
```

Commit the new file, and raise the `?v=` number in `public/contract-wallet.js`.
