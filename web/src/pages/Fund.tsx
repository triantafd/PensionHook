import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useReadContracts } from "wagmi";

import { pensionVaultAbi } from "../abis/pensionVaultAbi";
import { demoApi, type FundManagerRun } from "../lib/demoApi";
import { addressUrl, chain, deployment, short, txUrl } from "../lib/deployment";
import { useMyFund } from "../lib/fund";
import { useGlide } from "../lib/glide";
import { useAgent, useFunds, useLp, useTotals, type Rebalance } from "../lib/indexer";
import { timeAgo, useMoney } from "../lib/money";

export function Fund() {
  const money = useMoney();
  const totals = useTotals();
  const funds = useFunds();
  const lp = useLp();
  const glide = useGlide();
  const mine = useMyFund();

  const rows = funds.data?.funds ?? [];
  const agent = useAgent();
  const values = useReadContracts({
    allowFailure: true,
    contracts: rows.flatMap((f) => [
      { abi: pensionVaultAbi, address: deployment.pensionVault, functionName: "vintageValue", args: [f.vintage], chainId: chain.id } as const,
      { abi: pensionVaultAbi, address: deployment.pensionVault, functionName: "equityBps", args: [f.vintage], chainId: chain.id } as const,
    ]),
    query: { enabled: rows.length > 0, refetchInterval: 8_000 },
  });
  const valueOf = (i: number) => values.data?.[2 * i]?.result as bigint | undefined;
  /** Stocks share the fund actually holds now (bps), read from the vault. */
  const holdsOf = (i: number) => {
    const r = values.data?.[2 * i + 1]?.result as bigint | undefined;
    return r === undefined ? undefined : Number(r);
  };
  const lastTradeOf = (vintage: number) => agent.data?.log.find((r) => r.vintage === vintage);
  const allValue = rows.reduce((s, _, i) => s + (valueOf(i) ?? 0n), 0n);
  const t = totals.data;
  const saved = t ? BigInt(t.contributedUsd) + BigInt(t.cashbackUsd) : undefined;

  const byKind = (k: string[]) =>
    (lp.data?.byKind ?? []).filter((r) => k.includes(r.kind)).reduce((s, r) => s + BigInt(r.lpFeeUsd), 0n);
  const feeSavers = byKind(["member", "saver", "hook"]);
  const feeOthers = byKind(["other"]);
  const feeAll = feeSavers + feeOthers;
  const share = (v: bigint) => (feeAll > 0n ? Number((v * 1000n) / feeAll) / 10 : 0);

  const contracts = [
    { name: "PensionHook", address: deployment.pensionHook },
    { name: "PensionVault", address: deployment.pensionVault },
    { name: "MemberRegistry", address: deployment.memberRegistry },
    { name: "FundRouter", address: deployment.fundRouter },
  ];

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-3 pb-20 pt-8 sm:px-5 md:px-8 md:pt-12">
      <header className="flex flex-col gap-2">
        <h1 className="m-0 font-display text-4xl font-black tracking-[-1.5px] text-bright md:text-[52px]">The fund</h1>
        <p className="m-0 text-muted">Every number here is read from the chain and links to it.</p>
      </header>

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="In all funds · incl. returns" value={values.isSuccess || rows.length === 0 ? money(allValue) : "…"} sub={`${money(saved)} saved + returns`} accent />
        <Stat label="Members" value={t ? t.members.toLocaleString("en-US") : "—"} sub="verified wallets" />
        <Stat label="Cashback paid by LPs" value={money(t?.cashbackUsd)} sub="to members' pensions" />
        <Stat label="Left by early leavers" value={money(t?.leftByLeaversUsd)} sub="stays in the same fund, shared by balance" />
      </section>

      <AgentCard state={agent.data?.state ?? null} last={agent.data?.log[0]} />

      <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 font-display text-2xl text-bright">Funds by retirement year</h2>
          <span className="font-mono text-xs text-dim">demo clock: {glide.thisYear}</span>
        </div>
        {funds.isError && <p className="m-0 text-sm text-dim">The fund list is offline right now.</p>}
        {rows.length === 0 && funds.isSuccess && <p className="m-0 text-sm text-dim">No savings yet.</p>}

        {/* desktop table */}
        {rows.length > 0 && (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[640px] border-collapse text-[15px]">
              <thead>
                <tr className="text-left text-[13px] uppercase tracking-wide text-dim">
                  <th className="px-2 py-2.5 font-medium">Fund</th>
                  <th className="px-2 py-2.5 font-medium">Value</th>
                  <th className="px-2 py-2.5 font-medium">Savers</th>
                  <th className="w-[28%] px-2 py-2.5 font-medium">Holds now</th>
                  <th className="px-2 py-2.5 font-medium">Target today</th>
                  <th className="px-2 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f, i) => {
                  const yours = mine.vintages.includes(f.vintage);
                  const eq = glide.equityBps(f.vintage);
                  return (
                    <tr key={f.vintage} className={`border-t border-white/[.08] ${yours ? "bg-pink/[.08] outline outline-1 outline-pink/50" : ""}`}>
                      <td className="px-2 py-3.5 font-mono">
                        <span className={yours ? "text-pink" : "text-bright"}>{f.vintage}</span>
                        {yours && <span className="pill ml-2 bg-pink px-2 py-0.5 font-sans text-[11px] font-semibold text-ink">your fund</span>}
                      </td>
                      <td className="px-2 py-3.5 font-mono text-bright">{money(valueOf(i))}</td>
                      <td className="px-2 py-3.5 text-text">{f.depositors}</td>
                      <td className="px-2 py-3.5">
                        <MixBar eqBps={holdsOf(i) ?? eq} spyShare={glide.spyShare} />
                        <span className="font-mono text-xs text-dim">{holdsOf(i) === undefined ? "…" : `${Math.round(holdsOf(i)! / 100)}% stocks`}</span>
                      </td>
                      <td className="px-2 py-3.5 font-mono text-muted">{Math.round(eq / 100)}% stocks</td>
                      <td className="px-2 py-3.5">
                        <Status holds={holdsOf(i)} target={eq} last={lastTradeOf(f.vintage)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* mobile cards */}
        <div className="flex flex-col gap-3 md:hidden">
          {rows.map((f, i) => {
            const yours = mine.vintages.includes(f.vintage);
            const eq = glide.equityBps(f.vintage);
            return (
              <div key={f.vintage} className={`flex flex-col gap-2 border-t border-white/[.08] pt-3 ${yours ? "rounded-xl border border-pink/50 bg-pink/[.08] p-3" : ""}`}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className={`font-mono ${yours ? "text-pink" : "text-bright"}`}>
                    {f.vintage}
                    {yours ? " · your fund" : ""} · {f.depositors} {f.depositors === 1 ? "saver" : "savers"}
                  </span>
                  <span className="font-mono text-bright">{money(valueOf(i))}</span>
                </div>
                <MixBar eqBps={holdsOf(i) ?? eq} spyShare={glide.spyShare} />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
                  <span>
                    {holdsOf(i) === undefined ? "…" : `${Math.round(holdsOf(i)! / 100)}%`} stocks now · target {Math.round(eq / 100)}%
                  </span>
                  <Status holds={holdsOf(i)} target={eq} last={lastTradeOf(f.vintage)} />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-muted">
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-pink" />
            S&amp;P 500
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-pink-2" />
            Nasdaq
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-cash" />
            Cash
          </span>
          <span>Target today comes from the glide path. The fund manager acts when a fund is more than 2% off.</span>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <AgentLog log={agent.data?.log ?? []} offline={agent.isError} loaded={agent.isSuccess} />
        <CanCant />
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7">
          <h2 className="m-0 font-display text-2xl text-bright">For LPs: who pays the fees</h2>
          <p className="m-0 text-[15px] leading-relaxed text-muted">
            Members pay a slightly lower fee, and their pension gets a small cashback. Bots and everyone else pay the full fee.{" "}
            <span className="text-[13px] text-dim">(€ ↔ $: 0.05% → 0.04% · ETH ↔ $: 0.30% → 0.20%)</span>
          </p>
          <FeeRow label="LP fees from savers" value={money(feeSavers)} pct={share(feeSavers)} color="bg-pink" />
          <FeeRow label="LP fees from everyone else, bots included" value={money(feeOthers)} pct={share(feeOthers)} color="bg-dim" />
          <div className="flex justify-between gap-3 border-t border-white/10 pt-3 text-sm">
            <span className="text-muted">Given back as cashback</span>
            <span className="font-mono text-pink">{money(lp.data?.cashbackUsd)}</span>
          </div>
        </section>

        <section className="card flex min-w-0 flex-col gap-3 p-5 sm:p-7">
          <h2 className="m-0 font-display text-2xl text-bright">Check it yourself</h2>
          {contracts.map((c) => (
            <div key={c.name} className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-bright">
                {c.name} <span className="text-good">· verified</span>
              </span>
              <a href={addressUrl(c.address)} target="_blank" rel="noreferrer" className="font-mono">
                {short(c.address)} ↗
              </a>
            </div>
          ))}
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <span className="text-bright">Pools</span>
            <span className="text-muted">EURC/USDC · mETH/USDC · USDC/mSPY · USDC/mQQQ</span>
          </div>
          <div className="mt-1 flex flex-col gap-1 border-t border-white/10 pt-3">
            <span className="text-[15px] font-semibold text-bright">Same rate as a normal swap</span>
            <span className="text-sm leading-relaxed text-muted">
              The quote matches what you get: tested, and checked live on Unichain Sepolia (2,637.70 quoted = executed). The code is
              open on{" "}
              <a href="https://github.com/triantafd/PensionHook" target="_blank" rel="noreferrer">
                GitHub
              </a>
              .
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="card flex min-w-0 flex-col gap-1 p-4 sm:p-5">
      <span className="text-[13px] text-muted sm:text-sm">{label}</span>
      <span className={`truncate font-mono text-2xl sm:text-3xl ${accent ? "text-pink" : "text-bright"}`}>{value}</span>
      <span className="text-xs text-dim">{sub}</span>
    </div>
  );
}

function MixBar({ eqBps, spyShare }: { eqBps: number; spyShare: number }) {
  const spy = (eqBps * spyShare) / 10_000 / 100;
  const qqq = eqBps / 100 - spy;
  return (
    <div aria-hidden="true" className="flex h-3 overflow-hidden rounded">
      <span className="bg-pink" style={{ width: `${spy}%` }} />
      <span className="bg-pink-2" style={{ width: `${qqq}%` }} />
      <span className="flex-1 bg-cash" />
    </div>
  );
}

function FeeRow({ label, value, pct, color }: { label: string; value: string; pct: number; color: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-3 text-sm">
        <span className="text-muted">{label}</span>
        <span className="font-mono text-bright">{value}</span>
      </div>
      <div aria-hidden="true" className="h-2 rounded bg-white/[.08]">
        <div className={`h-2 rounded ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const recent = (r?: Rebalance) => !!r && Date.now() / 1000 - Number(r.timestamp) < 15 * 60;

function Status({ holds, target, last }: { holds?: number; target: number; last?: Rebalance }) {
  if (holds === undefined) return <span className="text-xs text-dim">…</span>;
  const drift = Math.abs(holds - target);
  if (drift <= 200) return <span className="pill whitespace-nowrap bg-good/15 px-2.5 py-1 text-xs text-good">✓ On target</span>;
  return (
    <span className="pill whitespace-nowrap bg-pink/15 px-2.5 py-1 text-xs text-pink">
      Off by {Math.round(drift / 100)}% · {recent(last) ? "rebalancing" : "next run"}
    </span>
  );
}

function AgentCard({ state, last }: { state: { manager: string; paused: boolean; cooldown: number } | null; last?: Rebalance }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<FundManagerRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = !!state && state.manager !== "0x0000000000000000000000000000000000000000" && !state.paused;

  async function runNow() {
    setBusy(true);
    setError(null);
    try {
      setRun(await demoApi.runFundManager());
      await qc.invalidateQueries();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 font-display text-2xl text-bright">Fund manager agent</h2>
          <p className="m-0 text-sm text-muted">
            <span className={running ? "text-good" : "text-dim"}>● {!state ? "…" : state.paused ? "paused" : running ? "running" : "not set"}</span>
            {" · "}checks every fund every 10 minutes and keeps it on its glide path
            {last ? ` · last trade ${timeAgo(last.timestamp)}` : ""}
          </p>
        </div>
        <button type="button" className="pill shrink-0 border border-dashed border-warn/60 bg-warn/10 px-4 py-3 font-mono text-sm font-semibold text-warn disabled:opacity-50" disabled={busy} onClick={runNow}>
          {busy ? "Checking the funds…" : "Demo: run it now"}
        </button>
      </div>
      {error && <p className="m-0 text-sm text-bad">{error}</p>}
      {run && (
        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[.03] p-4 text-sm">
          <span className="text-dim">
            {run.arbitrage.some((a) => a.swapped)
              ? "Testnet arbitrage stand-in moved drifted pools back to the oracle price first (on mainnet, arbitrage bots do this)."
              : "Pools at the oracle price."}
          </span>
          {run.funds.length === 0 && <span className="text-muted">No funds with money yet.</span>}
          {run.funds.map((f) => (
            <div key={f.vintage} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="font-mono text-bright">{f.vintage}</span>
              <span className={f.action === "rebalanced" ? "text-pink" : f.action === "on target" ? "text-good" : "text-muted"}>
                {f.action}
              </span>
              <span className="min-w-0 text-muted">{f.note}</span>
              {f.tx && (
                <a href={txUrl(f.tx)} target="_blank" rel="noreferrer" className="font-mono text-xs">
                  tx ↗
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function AgentLog({ log, offline, loaded }: { log: Rebalance[]; offline: boolean; loaded: boolean }) {
  return (
    <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0 font-display text-2xl text-bright">Agent log</h2>
        <span className="text-xs text-dim">every trade, with its reason, from the chain</span>
      </div>
      {offline && <p className="m-0 text-sm text-dim">The log is offline right now.</p>}
      {loaded && log.length === 0 && <p className="m-0 text-sm text-dim">No trades yet: every fund is on target.</p>}
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {log.map((r) => (
          <li key={r.id} className="flex min-w-0 flex-col gap-1 border-t border-white/[.08] pt-3 first:border-0 first:pt-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-[15px] font-semibold text-bright">
                Fund {r.vintage} · {Math.round(r.equityBpsBefore / 100)}% → {Math.round(r.equityBpsAfter / 100)}% stocks
              </span>
              <span className="text-xs text-dim">
                {timeAgo(r.timestamp)} ·{" "}
                <a href={txUrl(r.txHash)} target="_blank" rel="noreferrer">
                  tx ↗
                </a>
              </span>
            </div>
            <span className="break-words text-sm leading-relaxed text-muted">{r.reason}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CanCant() {
  const can = [
    "Move a fund toward its glide-path target",
    "Invest cash a saving left waiting (EURC, ETH)",
    "Trade only through the Uniswap pools, at most 1% from the oracle price",
  ];
  const cant = [
    "Move money out of the vault, or touch anyone's wallet",
    "Move a fund away from its target, or past it",
    "Trade a fund more than once per cooldown (60 s in the demo)",
    "Keep going if the owner pauses it",
  ];
  return (
    <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7">
      <h2 className="m-0 font-display text-2xl text-bright">What it can and can't do</h2>
      <p className="m-0 text-sm text-muted">Checked by the vault contract on every trade, not by the agent's own code.</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
        {can.map((c) => (
          <li key={c} className="text-text">
            <span className="text-good">✓</span> {c}
          </li>
        ))}
        {cant.map((c) => (
          <li key={c} className="text-text">
            <span className="text-bad">✗</span> {c}
          </li>
        ))}
      </ul>
    </section>
  );
}
