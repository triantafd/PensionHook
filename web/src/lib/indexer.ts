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
