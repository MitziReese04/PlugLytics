// Only the parts of Stellar Wallets Kit that we use: the dashboard and the student guide.
// To add a wallet: import its module here, build, and add it to public/tester-wallet-list.js.
// Which wallets we left out, and why: docs/stellar/wallets.md.
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
import { VarialModule } from "@creit.tech/stellar-wallets-kit/modules/varial";

globalThis.StellarWallets = { StellarWalletsKit, AlbedoModule, HanaModule, VarialModule };
