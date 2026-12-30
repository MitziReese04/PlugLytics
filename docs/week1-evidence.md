# Week 1 evidence: tuition contract on Stellar Testnet

Every item below was checked on Testnet by `contracts/tuition/scripts/evidence.js` on 2026-12-22 17:10 UTC.
Testnet is erased a few times a year, so these links will stop working after the next reset.

## Contract

| Item | Value |
| --- | --- |
| Contract ID | [CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK](https://stellar.expert/explorer/testnet/contract/CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK) |
| WASM hash (fingerprint of the code) | `4d7c6bc3e5a165dda2f8f79eb562edfd03fca3f2072425d6a9a80ab65cb058b7` |
| Admin wallet | [GDFLVPMHEQ6EMBCINJ4LAXKJVZDE3BBVB5E4JBN3CJS2I6VPH24AXQNU](https://stellar.expert/explorer/testnet/account/GDFLVPMHEQ6EMBCINJ4LAXKJVZDE3BBVB5E4JBN3CJS2I6VPH24AXQNU) |
| Treasury wallet | [GBGZAJT6GAUVQF7ETEDETDVYZYLUTQI33YNXWFBHINU67ARJHJO6DWYV](https://stellar.expert/explorer/testnet/account/GBGZAJT6GAUVQF7ETEDETDVYZYLUTQI33YNXWFBHINU67ARJHJO6DWYV) |
| Student test wallet | [GAYXRELVPK2NJEMXVU7H2HEWESZFHZJNS2TWPUJ7GN2RDDEBDADXIEQH](https://stellar.expert/explorer/testnet/account/GAYXRELVPK2NJEMXVU7H2HEWESZFHZJNS2TWPUJ7GN2RDDEBDADXIEQH) |
| XLM token contract | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| USDC token contract ([Circle Testnet issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses)) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |

## Test results

`cargo test`: **61 passed, 0 failed.**

| Tests | Passed |
| --- | --- |
| `constructor` | 6 |
| `anchor_report` | 9 |
| `pay` | 16 |
| `reads` | 4 |
| `refund` | 13 |
| `register_invoice` | 9 |
| `upgrade` | 4 |

## Deployment and function calls

| Step | Transaction | Date (UTC) | Fee (test XLM) |
| --- | --- | --- | --- |
| Upload contract code | [9759a69d...](https://stellar.expert/explorer/testnet/tx/9759a69d0ba034467c8487bd52fa648d68bec7d1b27b0d4cc15e500c5a184139) | 2026-12-22 17:03 | 3095.1884606 |
| Deploy contract (constructor) | [1c000fa1...](https://stellar.expert/explorer/testnet/tx/1c000fa15ae996431ab8851819a291fed7573243971ebeb33deb9d572050576b) | 2026-12-22 17:03 | 56.5747314 |
| register_invoice | [dde4cd69...](https://stellar.expert/explorer/testnet/tx/dde4cd69f436f9a61de2ddcc3f69859fa67c36364d986bc301fdada491381110) | 2026-12-22 17:04 | 51.1579725 |
| pay | [d2ff985e...](https://stellar.expert/explorer/testnet/tx/d2ff985e659ec39ea6ac54ec418987a4633ec0dd583a2481523dffa4d28b4c9c) | 2026-12-22 17:04 | 22.2694347 |
| approve (treasury allows refunds up to 20 XLM, on the XLM token) | [cf554109...](https://stellar.expert/explorer/testnet/tx/cf554109616d1cfbb96efc352f050b9c89d83549e420a94a764ee167a2101891) | 2026-12-22 17:04 | 22.2690011 |
| refund | [333459c4...](https://stellar.expert/explorer/testnet/tx/333459c42bf8968db8d25a9e999f502b54eceaa5c2e30c6bf3dc0abffc189532) | 2026-12-22 17:05 | 0.0011309 |
| anchor_report | [aeb6dc53...](https://stellar.expert/explorer/testnet/tx/aeb6dc53b794ba3e608da6d3a41c927e17fb5c2bf004eaf9c121639de5ab5ab8) | 2026-12-22 17:05 | 45.7415733 |

These calls used our own student test wallet and invoice `PL-SU7W6G7B`: 5 XLM paid, 1 XLM refunded. They are not tester payments.

The report hash is the SHA-256 of [week1-sample-report.json](./week1-sample-report.json): `f6443773aae9ae035bf2a2f79d12c6e418499a34dd580a605bcc5ccc2e2457e5`.

Full transaction hashes:

- Upload contract code: `9759a69d0ba034467c8487bd52fa648d68bec7d1b27b0d4cc15e500c5a184139`
- Deploy contract (constructor): `1c000fa15ae996431ab8851819a291fed7573243971ebeb33deb9d572050576b`
- register_invoice: `dde4cd69f436f9a61de2ddcc3f69859fa67c36364d986bc301fdada491381110`
- pay: `d2ff985e659ec39ea6ac54ec418987a4633ec0dd583a2481523dffa4d28b4c9c`
- approve: `cf554109616d1cfbb96efc352f050b9c89d83549e420a94a764ee167a2101891`
- refund: `333459c42bf8968db8d25a9e999f502b54eceaa5c2e30c6bf3dc0abffc189532`
- anchor_report: `aeb6dc53b794ba3e608da6d3a41c927e17fb5c2bf004eaf9c121639de5ab5ab8`

## 20 sample invoices (5 XLM each)

| # | Invoice ID | Registration transaction |
| --- | --- | --- |
| 1 | `PL-8M78DPBF` | [49b3fdb3...](https://stellar.expert/explorer/testnet/tx/49b3fdb3b2ce39207f9d159292dfe6ffdc34cbb04df7beb18c3f0f32c2c6eab0) |
| 2 | `PL-GK9ZHXBD` | [eb284654...](https://stellar.expert/explorer/testnet/tx/eb2846544fa47eeaa9542412fe97d6f7da9e47a04c88065b9d7f2138e8933db5) |
| 3 | `PL-5FYBP7NQ` | [2916adce...](https://stellar.expert/explorer/testnet/tx/2916adcee592577351931def084c42795b426b2ce2010a4cb3f6e001aee8f059) |
| 4 | `PL-3Q8XAYQA` | [d0269ce0...](https://stellar.expert/explorer/testnet/tx/d0269ce0dfee6e188640b4d295629b5a85a98fc63a8fa9dbf030810e0a026a97) |
| 5 | `PL-FNZ9PXLB` | [c7364d4f...](https://stellar.expert/explorer/testnet/tx/c7364d4f18b89a422aeec28dacc9983c5b61da73e0d508765b6ce4b64d8cadbf) |
| 6 | `PL-XBX3F4F4` | [b6275945...](https://stellar.expert/explorer/testnet/tx/b6275945d8c892ae1f09719ab01f096442610f01362704b215815018adc1d39f) |
| 7 | `PL-3RRMGDSE` | [55624729...](https://stellar.expert/explorer/testnet/tx/55624729ad034228983cb973721c2df18e2ab6afebd4887a0fadaa2324044fe1) |
| 8 | `PL-9NVLRULZ` | [b646d656...](https://stellar.expert/explorer/testnet/tx/b646d6562b5ae27c7b4ac1b6cc169cf274e9f6a0b3a8307c0581ad12dfa03cd9) |
| 9 | `PL-SDB8H4CY` | [e32cbfad...](https://stellar.expert/explorer/testnet/tx/e32cbfad81057ab4b3daa4958eec2ead4ab60a7e4ea17a5c1a158d7b94719818) |
| 10 | `PL-WWYXAL3J` | [23f91b9b...](https://stellar.expert/explorer/testnet/tx/23f91b9bfeba936c937107afd243139822d847cf177974526856d935272864da) |
| 11 | `PL-E82764QU` | [dabffbf9...](https://stellar.expert/explorer/testnet/tx/dabffbf967da17da840896fee2c47c927d9d4b2420068cc208145b7648551672) |
| 12 | `PL-DU4AGQ3K` | [c46e8595...](https://stellar.expert/explorer/testnet/tx/c46e8595642d4d68e3593f33f7a29b88d4cd654454129d0a3d71400c1618a87b) |
| 13 | `PL-Z7F6MRQG` | [c91c9f96...](https://stellar.expert/explorer/testnet/tx/c91c9f96306302c277f671cbcdffe35432e4fc7c0a75a9e2d52c0d07a4dc2630) |
| 14 | `PL-3BHNR2P7` | [6c96fea0...](https://stellar.expert/explorer/testnet/tx/6c96fea068acdd9c835e570e2cc4cc2d5d080472abfc5fa2b335f247d1c3a635) |
| 15 | `PL-49M3Z464` | [2ba3fc72...](https://stellar.expert/explorer/testnet/tx/2ba3fc723d6bd042f4281b833155d0eb8b253409f29b47921edbb5fedd0e7cd0) |
| 16 | `PL-CFQF7QMJ` | [a9cb4b86...](https://stellar.expert/explorer/testnet/tx/a9cb4b862c0782b59cdfef784fa131e262ff4153be6f917607bad80c06af35b3) |
| 17 | `PL-MM6WZKV7` | [97edd7d5...](https://stellar.expert/explorer/testnet/tx/97edd7d5c433a16f5b366c3c3c85bce6efd9a73f421cb6c2751372a2f235719c) |
| 18 | `PL-T3D89W9X` | [d5edb649...](https://stellar.expert/explorer/testnet/tx/d5edb64907e9f2d231acca231c98045fd93ec7c736e9666d560d8d986243058b) |
| 19 | `PL-ES5VTEDW` | [eac27743...](https://stellar.expert/explorer/testnet/tx/eac27743b66b81486df25eba5036cdf895faaec79b60211977ecd3b1d1e56e9a) |
| 20 | `PL-UM7XYGJ7` | [50dcb8a1...](https://stellar.expert/explorer/testnet/tx/50dcb8a1d655f8de20f78cd7aa8b939339260f3da45140282e66d901f04fe4f0) |

The full hashes are in [testnet.json](../contracts/tuition/testnet.json).

## Storage that must be renewed

Checked on Testnet on December 31, 2026. The ledger is exact. The date is an estimate from the ledger speed.

| Data | Last ledger | Date (UTC) |
| --- | --- | --- |
| Contract code | 7077514 | 2027-01-31 16:00 |
| Contract settings | 7077515 | 2027-01-31 16:00 |
| All 50 invoices of the `/pay` page | 7077515 | 2027-01-31 16:00 |
| **First dashboard invoice to expire (Week 2)** | 7014693 | **2027-01-28 00:45** |

The data was renewed after the first check. On December 22, 2026 the dates were: contract code December 29, 2026, contract settings and the first sample invoice January 21, 2027.

Check again at any time with `node scripts/expiry.js` in `contracts/tuition`. It does not list the dashboard invoices.

## Fee for one tester payment

The real `pay` call above cost **22.2694347 test XLM**. The price changes with how full Testnet is.
