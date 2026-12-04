/** Calls to the demo admin API (web/api on Vercel). Testnet only. */
async function post<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(data.error ?? `${path}: ${r.status}`);
  return data;
}

export const demoApi = {
  verify: (address: string, year: number) => post<{ already: boolean; hash?: string }>("verify", { address, year }),
  advance: (years = 5) => post<{ clock: string; years: number }>("advance", { years }),
  jumpTo: (toYear: number) => post<{ clock: string; years: number }>("advance", { toYear }),
  /** "Run now": arbitrage stand-in, then one fund-manager run (at most one trade per fund). */
  runFundManager: () => post<FundManagerRun>("fund-manager"),
  /** Fire and forget: keeps the hooked pools at the feed price between swaps. */
  realign: () => post("realign").catch(() => undefined),
};

export type FundManagerRun = {
  agent: string;
  at: number;
  arbitrage: { poolId: string; devBps: number; swapped: boolean; hash?: string }[];
  funds: {
    vintage: number;
    navUsd: string;
    equityBps: number;
    targetEquityBps: number;
    action: "rebalanced" | "on target" | "cooling down" | "waiting" | "failed";
    note: string;
    tx?: string;
  }[];
};
