// Settings for the tester page (pay.html). Everything here is public.
// Never put a secret key (S...) or a recovery phrase in this file.
(function (root) {
  const config = {
    // Not real people, so never counted: our admin, treasury and student test wallets,
    // and the throwaway wallets of our automatic browser tests.
    notPeople: [
      "GDFLVPMHEQ6EMBCINJ4LAXKJVZDE3BBVB5E4JBN3CJS2I6VPH24AXQNU",
      "GBGZAJT6GAUVQF7ETEDETDVYZYLUTQI33YNXWFBHINU67ARJHJO6DWYV",
      "GAYXRELVPK2NJEMXVU7H2HEWESZFHZJNS2TWPUJ7GN2RDDEBDADXIEQH",
      "GCSYK43O2QF3QYL35QVKAA5NENTYCIMIEKJMFENGXXQUW52BGL7RKHPU",
      "GBRXB32ZKXRHIZJ42VEE6NHXBDBENCCIXTNM5SRGFYTZQEFYVLUHK2XI",
    ],

    // Private links: one invoice for each tester. Never given out by the public link.
    testerInvoices: [
      "PL-8M78DPBF", "PL-GK9ZHXBD", "PL-5FYBP7NQ", "PL-3Q8XAYQA", "PL-FNZ9PXLB", "PL-XBX3F4F4",
      "PL-3RRMGDSE", "PL-9NVLRULZ", "PL-SDB8H4CY", "PL-WWYXAL3J", "PL-E82764QU", "PL-DU4AGQ3K",
      "PL-Z7F6MRQG", "PL-3BHNR2P7", "PL-49M3Z464", "PL-CFQF7QMJ", "PL-MM6WZKV7", "PL-T3D89W9X",
    ],

    // For the PlugLytics team to try.
    teamInvoices: ["PL-ES5VTEDW", "PL-UM7XYGJ7"],

    // The public link (/pay) gives each person a random unpaid one of these.
    publicInvoices: [
      "PL-SH7CB4BE", "PL-USWRG2JG", "PL-D3VP5XX5", "PL-2GVGKJUS", "PL-HYGXL6C7", "PL-V8D76ZW6",
      "PL-FD37P92M", "PL-ZZ7KTVGC", "PL-WNE8YZET", "PL-QWCRGJYU", "PL-ZZN6NMHD", "PL-36N83UEK",
      "PL-3SJLLL4A", "PL-5P83GFSZ", "PL-FQGEZRFD", "PL-XXYE2ZH9", "PL-P8C9DGKC", "PL-XQGHBS7G",
      "PL-9AY7FHLY", "PL-HVKDACP9", "PL-HPRRX8RY", "PL-GJFX8C5X", "PL-CZNLUHZN", "PL-BZ92B42D",
      "PL-LJUV54Q9", "PL-Q9LMRAMY", "PL-TT3RWPZK", "PL-KR2GWU23", "PL-SMMMGD22", "PL-HTJW4ZCA",
    ],

    contractId: "CB4EXCX5T4PUZTB6XJMAZYB2Q3YZFAUH33GFIVAKCIRABH5LZ7LYMQVK",
    xlmAssetId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    networkPassphrase: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
    explorerUrl: "https://stellar.expert/explorer/testnet",
  };

  if (typeof module !== "undefined" && module.exports) module.exports = config;
  else root.TesterConfig = config;
})(typeof window !== "undefined" ? window : globalThis);
