// Settings for the tester page (pay.html). Everything here is public.
// Never put a secret key (S...) or a recovery phrase in this file.
(function (root) {
  const config = {
    // Not real people, so never counted: our admin, treasury and student test wallets,
    // and the throwaway wallets of our automatic tests (docs/week1-notes.md, docs/week2-evidence.md).
    // An automatic test that really pays must use one of these wallets, or add its own here.
    notPeople: [
      "GDFLVPMHEQ6EMBCINJ4LAXKJVZDE3BBVB5E4JBN3CJS2I6VPH24AXQNU",
      "GBGZAJT6GAUVQF7ETEDETDVYZYLUTQI33YNXWFBHINU67ARJHJO6DWYV",
      "GAYXRELVPK2NJEMXVU7H2HEWESZFHZJNS2TWPUJ7GN2RDDEBDADXIEQH",
      "GCSYK43O2QF3QYL35QVKAA5NENTYCIMIEKJMFENGXXQUW52BGL7RKHPU",
      "GBRXB32ZKXRHIZJ42VEE6NHXBDBENCCIXTNM5SRGFYTZQEFYVLUHK2XI",
      // December 23, 2026: test of the public link.
      "GC2VCYFWASXGIOFZT3UUH2M4KI2BZSW5FFUY3EAZVT5EPAKIZ3VADSKC",
      "GC3TWGJPXQOKOBMSEPG6ZQRDA6S67S2RORSQEFEREMH7WXIC6JSXIZZW",
      "GD6FWT3KAIPRPUGXRE3Q3XKZUBNSXFCPQLCDGWSYXUAQADTUPVZJODL7",
      "GDOOFWUSMDVQXRCNL3VKYBA57YJOQE4LU3X5T2LQLA5MRYY4UWUAN4XL",
      // December 28, 2026: tests of the student dashboard, the watcher and the QR code.
      "GDFZ7KB55QMMOPEH4DYVTCIPVP6G2DYTZN3JJ6PJPXAWCXL5AGLCVY4X",
      "GD7E2CPG6XMEGMEOIGQ6TIPXQQ4Z46WS2LICHYPUTYUDPBHJGO6ECXGX",
      "GCJYDVGX3X5HDV4DE5LGS7DX4IKHC53BASTS6QUXXMMVN6ZZFEJRZNCE",
      "GB22IHBY7IBT6LY76YTP7KEV3Y3FPNREVEZB5VFBX6VRNZQEJNJ7AEDY",
      "GDDQ6SBZNJ263TCV2XDWQCH57KECIOYRBUBUPQ4UKAICMEPNASHSJQC7",
      "GAHZBIICQIUTGJRVVT7HXVYBAT65TVG3HOYINFPXKLRTDTYD427K22OP",
    ],

    // Private links that were already paid. The other 17 were moved to the public link on
    // December 30, 2026. The old private links still work.
    testerInvoices: ["PL-T3D89W9X"],

    // For the PlugLytics team to try.
    teamInvoices: ["PL-ES5VTEDW", "PL-UM7XYGJ7"],

    // The public link (/pay) gives each person a random unpaid one of these.
    publicInvoices: [
      "PL-SH7CB4BE", "PL-USWRG2JG", "PL-D3VP5XX5", "PL-2GVGKJUS", "PL-HYGXL6C7", "PL-V8D76ZW6",
      "PL-FD37P92M", "PL-ZZ7KTVGC", "PL-WNE8YZET", "PL-QWCRGJYU", "PL-ZZN6NMHD", "PL-36N83UEK",
      "PL-3SJLLL4A", "PL-5P83GFSZ", "PL-FQGEZRFD", "PL-XXYE2ZH9", "PL-P8C9DGKC", "PL-XQGHBS7G",
      "PL-9AY7FHLY", "PL-HVKDACP9", "PL-HPRRX8RY", "PL-GJFX8C5X", "PL-CZNLUHZN", "PL-BZ92B42D",
      "PL-LJUV54Q9", "PL-Q9LMRAMY", "PL-TT3RWPZK", "PL-KR2GWU23", "PL-SMMMGD22", "PL-HTJW4ZCA",
      // Moved from the private links.
      "PL-8M78DPBF", "PL-GK9ZHXBD", "PL-5FYBP7NQ", "PL-3Q8XAYQA", "PL-FNZ9PXLB", "PL-XBX3F4F4",
      "PL-3RRMGDSE", "PL-9NVLRULZ", "PL-SDB8H4CY", "PL-WWYXAL3J", "PL-E82764QU", "PL-DU4AGQ3K",
      "PL-Z7F6MRQG", "PL-3BHNR2P7", "PL-49M3Z464", "PL-CFQF7QMJ", "PL-MM6WZKV7",
    ],

    contractId: "CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK",
    xlmAssetId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    usdcAssetId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", // Circle, Testnet.
    treasury: "GBGZAJT6GAUVQF7ETEDETDVYZYLUTQI33YNXWFBHINU67ARJHJO6DWYV", // Receives every payment.
    networkPassphrase: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org", // The history of Testnet.
    friendbotUrl: "https://friendbot.stellar.org",
    explorerUrl: "https://stellar.expert/explorer/testnet",
  };

  if (typeof module !== "undefined" && module.exports) module.exports = config;
  else root.TesterConfig = config;
})(typeof window !== "undefined" ? window : globalThis);
