import { createContext, useContext, useState, type ReactNode } from "react";
import { formatUnits } from "viem";
import { useReadContract } from "wagmi";

import { priceFeedAbi } from "../abis/priceFeedAbi";
import { chain, deployment } from "./deployment";

export type Unit = "EUR" | "USD";

const Ctx = createContext<{ unit: Unit; setUnit: (u: Unit) => void }>({ unit: "EUR", setUnit: () => {} });

export function UnitProvider({ children }: { children: ReactNode }) {
  const [unit, setUnitState] = useState<Unit>(() => {
    try {
      return (localStorage.getItem("unit") as Unit) || "EUR";
    } catch {
      return "EUR";
    }
  });
  const setUnit = (u: Unit) => {
    setUnitState(u);
    try {
      localStorage.setItem("unit", u);
    } catch {
      /* storage unavailable: keep it in memory */
    }
  };
  return <Ctx.Provider value={{ unit, setUnit }}>{children}</Ctx.Provider>;
}

export const useUnit = () => useContext(Ctx);

/** USD per 1 EUR from the EURC feed (8 decimals). Falls back to 1.08 until it loads. */
export function useEurUsd(): number {
  const { data } = useReadContract({
    abi: priceFeedAbi,
    address: deployment.feedEURC,
    functionName: "latestRoundData",
    chainId: chain.id,
    query: { staleTime: 60_000 },
  });
  return data ? Number(data[1]) / 1e8 : 1.08;
}

/** Formats a USD-1e18 value (as the vault reports it) in the chosen unit. */
export function useMoney() {
  const { unit } = useUnit();
  const eurUsd = useEurUsd();
  return (usd18: string | bigint | null | undefined, opts: { sign?: boolean; digits?: number } = {}) => {
    if (usd18 === null || usd18 === undefined) return "—";
    const usd = Number(formatUnits(BigInt(usd18), 18));
    const v = unit === "EUR" ? usd / eurUsd : usd;
    const digits = opts.digits ?? (Math.abs(v) >= 1000 ? 0 : 2);
    const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const sign = v < 0 && s !== (0).toFixed(digits) ? "−" : opts.sign ? "+" : "";
    return `${sign}${unit === "EUR" ? "€" : "$"}${s}`;
  };
}

export function timeAgo(unixSeconds: string | number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - Number(unixSeconds)));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
