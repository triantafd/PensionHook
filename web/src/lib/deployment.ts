import type { Address, Hex } from "viem";
import { unichainSepolia } from "viem/chains";

import raw from "../../../contracts/deployments/1301.json";

export type PoolJson = {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
  poolId: Hex;
};

/** Addresses written by contracts/script/DeploySwapToRetire.s.sol (one source of truth). */
export const deployment = raw as unknown as Record<string, Address> & {
  poolEURC_USDC: PoolJson;
  poolETH_USDC: PoolJson;
  poolUSDC_SPY: PoolJson;
  poolUSDC_QQQ: PoolJson;
};

export const chain = unichainSepolia;
export const explorer = "https://sepolia.uniscan.xyz";
export const txUrl = (hash: string) => `${explorer}/tx/${hash}`;
export const addressUrl = (a: string) => `${explorer}/address/${a}`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const indexerUrl = (import.meta.env?.VITE_INDEXER_URL as string | undefined) ?? "https://pensionhook-production.up.railway.app";

const lower = (a: string) => a.toLowerCase();

/** Display info for the tokens a user can swap. */
export const tokens = {
  [lower(deployment.mEURC)]: { symbol: "mEURC", label: "€", decimals: 6 },
  [lower(deployment.mUSDC)]: { symbol: "mUSDC", label: "$", decimals: 6 },
  [lower(deployment.mETH)]: { symbol: "mETH", label: "ETH", decimals: 18 },
} as Record<string, { symbol: string; label: string; decimals: number }>;

/** "€ → $" for a swap that paid `input` in the given pool. */
export function direction(poolId: string | null, input: string | null): string {
  if (!poolId || !input) return "Swap";
  const pools = [deployment.poolEURC_USDC, deployment.poolETH_USDC];
  const p = pools.find((x) => lower(x.poolId) === lower(poolId));
  if (!p) return "Swap";
  const other = lower(p.currency0) === lower(input) ? p.currency1 : p.currency0;
  return `${tokens[lower(input)]?.label ?? "?"} → ${tokens[lower(other)]?.label ?? "?"}`;
}
