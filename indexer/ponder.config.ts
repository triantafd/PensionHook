import { readFileSync } from "node:fs";
import { createConfig } from "ponder";
import type { Address, Hex } from "viem";

import { DemoClockAbi } from "./abis/DemoClockAbi";
import { MemberRegistryAbi } from "./abis/MemberRegistryAbi";
import { PensionHookAbi } from "./abis/PensionHookAbi";
import { PensionVaultAbi } from "./abis/PensionVaultAbi";
import { PoolManagerAbi } from "./abis/PoolManagerAbi";

// Which deployment to index: 1301 = Unichain Sepolia (default), 31337 = local Anvil.
const chainId = Number(process.env.PONDER_CHAIN_ID ?? 1301);
const rpc = process.env[`PONDER_RPC_URL_${chainId}`] ?? (chainId === 31337 ? "http://127.0.0.1:8545" : undefined);
if (!rpc) throw new Error(`Set PONDER_RPC_URL_${chainId} in .env`);

// Addresses come from the deploy script's output, so there is one source of truth.
type Pool = { poolId: Hex };
const d = JSON.parse(
  readFileSync(new URL(`../contracts/deployments/${chainId}.json`, import.meta.url), "utf8"),
) as Record<string, Address> & { poolEURC_USDC: Pool; poolETH_USDC: Pool };

// Block of the deployment. Scanning from 0 works but is slow on a live testnet:
// set PONDER_START_BLOCK to the block of the PensionHook creation tx (see indexer/README.md).
const startBlock = Number(process.env.PONDER_START_BLOCK ?? 0);
const chain = "main" as const;

export default createConfig({
  chains: {
    [chain]: { id: chainId, rpc, ...(chainId === 31337 ? { disableCache: true } : {}) },
  },
  contracts: {
    PensionHook: { chain, abi: PensionHookAbi, address: d.pensionHook, startBlock },
    PensionVault: { chain, abi: PensionVaultAbi, address: d.pensionVault, startBlock },
    MemberRegistry: { chain, abi: MemberRegistryAbi, address: d.memberRegistry, startBlock },
    DemoClock: { chain, abi: DemoClockAbi, address: d.demoClock, startBlock },
    // Swaps of the two pools that use the hook, for "who pays LP fees" on The fund.
    PoolManager: {
      chain,
      abi: PoolManagerAbi,
      address: d.poolManager,
      startBlock,
      filter: { event: "Swap", args: { id: [d.poolEURC_USDC.poolId, d.poolETH_USDC.poolId] } },
    },
  },
});
