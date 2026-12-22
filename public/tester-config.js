// Settings for the tester page (pay.html). Everything here is public.
// Never put a secret key (S...) or a recovery phrase in this file.
(function (root) {
  const config = {
    // Wallets of the PlugLytics team. Payments from them are never counted as testers.
    // To add one, paste its public address (starts with G) in quotes, with a comma after it.
    teamWallets: [
    ],

    // Our own admin, treasury and student test wallets. Never counted.
    projectWallets: [
      "GDFLVPMHEQ6EMBCINJ4LAXKJVZDE3BBVB5E4JBN3CJS2I6VPH24AXQNU",
      "GBGZAJT6GAUVQF7ETEDETDVYZYLUTQI33YNXWFBHINU67ARJHJO6DWYV",
      "GAYXRELVPK2NJEMXVU7H2HEWESZFHZJNS2TWPUJ7GN2RDDEBDADXIEQH",
    ],

    // One invoice for each tester. Only these are counted in the results.
    testerInvoices: [
      "PL-8M78DPBF", "PL-GK9ZHXBD", "PL-5FYBP7NQ", "PL-3Q8XAYQA", "PL-FNZ9PXLB", "PL-XBX3F4F4",
      "PL-3RRMGDSE", "PL-9NVLRULZ", "PL-SDB8H4CY", "PL-WWYXAL3J", "PL-E82764QU", "PL-DU4AGQ3K",
      "PL-Z7F6MRQG", "PL-3BHNR2P7", "PL-49M3Z464", "PL-CFQF7QMJ", "PL-MM6WZKV7", "PL-T3D89W9X",
    ],

    // For the PlugLytics team to try. Never counted.
    teamInvoices: ["PL-ES5VTEDW", "PL-UM7XYGJ7"],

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
