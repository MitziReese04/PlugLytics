// The wallets behind "More wallets" in the student guide. Varial and Albedo have their own buttons.
//
// on: true shows the wallet to students, false hides it. When every wallet is off, the
// "More wallets" button is hidden too.
// Turn a wallet on only after a real Testnet payment with it (docs/stellar/wallets.md).
(function (root) {
  const wallets = [
    {
      id: "hana", // Its name in Stellar Wallets Kit.
      module: "HanaModule", // Must also be in tools/wallet-kit/entry.js.
      name: "Hana",
      icon: "./vendor/hana.png", // Our own copy, so no other server is asked.
      website: "https://www.hanawallet.io/",
      on: false,
    },
  ];

  if (typeof module !== "undefined" && module.exports) module.exports = wallets;
  else root.TesterWalletList = wallets;
})(typeof window !== "undefined" ? window : globalThis);
