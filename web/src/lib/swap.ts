import { type Address } from "viem";

import { deployment, type PoolJson } from "./deployment";

export const MIN_SQRT_PRICE = 4295128739n;
export const MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342n;
export const USE_DEFAULT = 65535;
export const MAX_CONTRIBUTION_BPS = 500;

export type Pair = {
  id: "eur" | "eth";
  label: string;
  pool: PoolJson;
  /** The non-dollar side, the default input. */
  base: Address;
  usdc: Address;
};

export const pairs: Pair[] = [
  { id: "eur", label: "€ ↔ $", pool: deployment.poolEURC_USDC, base: deployment.mEURC, usdc: deployment.mUSDC },
  { id: "eth", label: "ETH ↔ $", pool: deployment.poolETH_USDC, base: deployment.mETH, usdc: deployment.mUSDC },
];

export const poolKey = (p: PoolJson) => ({
  currency0: p.currency0,
  currency1: p.currency1,
  fee: p.fee,
  tickSpacing: p.tickSpacing,
  hooks: p.hooks,
});

export const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export { saveTypes, encodeHookData, randomNonce, type SaveIntent } from "./saveIntent";

export const saveDomain = (chainId: number) =>
  ({ name: "SwapToRetire", version: "1", chainId, verifyingContract: deployment.pensionHook }) as const;

/** Saved % per pool, remembered in the browser ("change" on the Swap screen). */
export function storedBps(pair: Pair["id"]): number | null {
  try {
    const v = localStorage.getItem(`bps:${pair}`);
    return v === null ? null : Math.min(MAX_CONTRIBUTION_BPS, Math.max(0, Number(v)));
  } catch {
    return null;
  }
}
export function storeBps(pair: Pair["id"], bps: number) {
  try {
    localStorage.setItem(`bps:${pair}`, String(bps));
  } catch {
    /* in-memory only */
  }
}
