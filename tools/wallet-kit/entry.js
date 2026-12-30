// Only the parts of Stellar Wallets Kit that the dashboard uses.
// LOBSTR and xBull are left out: LOBSTR's package has the GPL license, and xBull's has none.
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { VarialModule } from "@creit.tech/stellar-wallets-kit/modules/varial";

globalThis.StellarWallets = { StellarWalletsKit, AlbedoModule, VarialModule };
