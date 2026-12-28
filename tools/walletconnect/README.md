# WalletConnect

Lets a student pay with a phone wallet. This folder packs [WalletConnect's Sign Client](https://github.com/WalletConnect/walletconnect-monorepo) 2.23.0 into one file, so the website loads it from itself. Their code is packed, but not changed.

**License.** This is not open source. Portions © 2025 Reown, Inc. All Rights Reserved. The terms are in [LICENSE.md](../../public/vendor/walletconnect/LICENSE.md). Keep that file, `OTHER-LICENSES.txt` and the notices in the README and on the Pay panel for as long as we use this. Use is free for education, and for other apps up to 500 wallets a month.

To turn it off, replace it or remove it, see [Paying through the contract](../../docs/stellar/contract-payments.md#walletconnect-turn-off-replace-or-remove).

You only need this folder to update WalletConnect. Read the license of the new version first:

```
cd tools/walletconnect
npm ci --ignore-scripts
npm run build
```

Commit the new files, and raise the `?v=` number in `public/contract-phone.js`.

**Known warning (December 29, 2026).** `npm audit` reports a problem in `es-toolkit`, a helper that WalletConnect lists. No part of `es-toolkit` ends up in our packed file, so the website does not use it. A test checks this.
