// Only the part of WalletConnect that connects a phone and asks it to sign.
import { SignClient } from "@walletconnect/sign-client";

globalThis.WalletConnectClient = SignClient;
