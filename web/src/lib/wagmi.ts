import { connectorsForWallets, getDefaultConfig } from "@rainbow-me/rainbowkit";
import { injectedWallet, rabbyWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";

import { chain } from "./deployment";

const rpc = (import.meta.env.VITE_RPC_URL as string | undefined) ?? "https://sepolia.unichain.org";
const projectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID as string | undefined;

/**
 * With a WalletConnect project id: RainbowKit's full wallet list (QR / mobile included).
 * Without one: browser wallets only (MetaMask, Rabby, …), which need no id.
 */
export const wagmiConfig = projectId
  ? getDefaultConfig({ appName: "SwapToRetire", projectId, chains: [chain], transports: { [chain.id]: http(rpc) } })
  : createConfig({
      chains: [chain],
      transports: { [chain.id]: http(rpc) },
      connectors: connectorsForWallets(
        [{ groupName: "Browser wallets", wallets: [injectedWallet, rabbyWallet] }],
        { appName: "SwapToRetire", projectId: "none" },
      ),
    });
