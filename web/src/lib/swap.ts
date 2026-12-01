import { encodeAbiParameters, type Address, type Hex } from "viem";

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

/** EIP-712 Save intent, as PensionHook.hashSaveIntent expects it. */
export const saveTypes = {
  Save: [
    { name: "user", type: "address" },
    { name: "contributionBps", type: "uint16" },
    { name: "vintage", type: "uint16" },
    { name: "deadline", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export type SaveIntent = { user: Address; contributionBps: number; vintage: number; deadline: bigint; nonce: bigint };

export const saveDomain = (chainId: number) =>
  ({ name: "SwapToRetire", version: "1", chainId, verifyingContract: deployment.pensionHook }) as const;

/** hookData = abi.encode(SaveIntent, bytes signature). */
export function encodeHookData(s: SaveIntent, signature: Hex): Hex {
  return encodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "user", type: "address" },
          { name: "contributionBps", type: "uint16" },
          { name: "vintage", type: "uint16" },
          { name: "deadline", type: "uint256" },
          { name: "nonce", type: "uint256" },
        ],
      },
      { type: "bytes" },
    ],
    [s, signature],
  );
}

export function randomNonce(): bigint {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return BigInt(`0x${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`);
}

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
