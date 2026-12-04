import { useQuery } from "@tanstack/react-query";

import { indexerUrl } from "./deployment";

// All "Usd" fields: USD with 18 decimals, as strings (see indexer/README.md).
export type Totals = {
  savingSwaps: number;
  contributedUsd: string;
  cashbackUsd: string;
  withdrawnUsd: string;
  leftByLeaversUsd: string;
  members: number;
  clockOffset: string;
};

export type Saving = {
  txHash: string;
  user: string;
  vintage: number;
  poolId: string | null;
  inputCurrency: string | null;
  swapAmountIn: string | null;
  swapUsd: string | null;
  contributionAmount: string | null;
  contributionUsd: string;
  cashbackUsd: string;
  etfBought: number;
  etfFailed: number;
  timestamp: string;
};

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${indexerUrl}${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

/** Refreshes every few seconds so Home feels live during the demo. */
export const useTotals = () => useQuery({ queryKey: ["totals"], queryFn: () => get<Totals>("/totals"), refetchInterval: 5_000 });

export const useLatest = (limit = 3) =>
  useQuery({ queryKey: ["latest", limit], queryFn: () => get<Saving[]>(`/latest?limit=${limit}`), refetchInterval: 5_000 });

export type FundRow = {
  vintage: number;
  depositors: number;
  deposits: number;
  contributedUsd: string;
  cashbackUsd: string;
  withdrawnUsd: string;
  leftByLeaversUsd: string;
};

export const useFunds = () =>
  useQuery({
    queryKey: ["funds"],
    queryFn: () => get<{ funds: FundRow[]; membersByYear: { targetYear: number; members: number }[] }>("/funds"),
    refetchInterval: 10_000,
  });

export type LpRow = { kind: "member" | "saver" | "other" | "hook"; swaps: number; volumeUsd: string; lpFeeUsd: string };

export const useLp = () =>
  useQuery({ queryKey: ["lp"], queryFn: () => get<{ byKind: LpRow[]; cashbackUsd: string }>("/lp"), refetchInterval: 10_000 });

export type AgentState = { manager: string; paused: boolean; cooldown: number; slippageBps: number; rebalances: number };

export type Rebalance = {
  id: string;
  vintage: number;
  sell: string;
  buy: string;
  amountIn: string;
  amountOut: string;
  valueUsd: string;
  receivedUsd: string;
  equityBpsBefore: number;
  equityBpsAfter: number;
  reason: string;
  txHash: string;
  timestamp: string;
};

/** The fund manager: state and latest trades (all funds, or one). */
export const useAgent = (vintage?: number, limit = 8) =>
  useQuery({
    queryKey: ["agent", vintage ?? 0, limit],
    queryFn: () => get<{ state: AgentState | null; log: Rebalance[] }>(`/agent?limit=${limit}${vintage ? `&vintage=${vintage}` : ""}`),
    refetchInterval: 5_000,
  });

export type Mandate = {
  owner: string;
  agent: string;
  maxBps: number;
  vintage: number;
  dailyVolumeUsd: string;
  expiry: string;
  active: boolean;
  saves: number;
  volumeUsd: string;
  setAt: string;
  lastSaveAt: string | null;
};

export const useMandates = (owner?: string) =>
  useQuery({
    queryKey: ["mandates", owner],
    queryFn: () => get<{ mandates: Mandate[] }>(`/mandates/${owner}`),
    enabled: !!owner,
    refetchInterval: 5_000,
  });
