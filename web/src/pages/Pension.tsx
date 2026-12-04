import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatUnits, type Address } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useReadContracts,
  useWriteContract,
} from "wagmi";

import { pensionVaultAbi } from "../abis/pensionVaultAbi";
import {
  addressUrl,
  chain,
  deployment,
  indexerUrl,
  txUrl,
} from "../lib/deployment";
import { demoApi } from "../lib/demoApi";
import { useMyFund } from "../lib/fund";
import { useGlide } from "../lib/glide";
import { useAgent } from "../lib/indexer";
import { AgentSavedSince, YourAgents } from "../components/YourAgents";
import { timeAgo, useEurUsd, useMoney, useUnit } from "../lib/money";
import { eq } from "../lib/swap";

const label = (token: string) =>
  eq(token, deployment.mSPY)
    ? { name: "S&P 500", color: "bg-pink" }
    : eq(token, deployment.mQQQ)
      ? { name: "Nasdaq", color: "bg-pink-2" }
      : eq(token, deployment.mUSDC)
        ? { name: "Cash (USDC)", color: "bg-cash" }
        : eq(token, deployment.mEURC)
          ? { name: "Cash (EURC)", color: "bg-cash" }
          : eq(token, deployment.mETH)
            ? { name: "ETH", color: "bg-warn" }
            : { name: "Other", color: "bg-dim" };

type Activity = {
  id: string;
  kind: "joined" | "saving" | "withdrawal";
  vintage: number | null;
  valueUsd: string | null;
  penaltyUsd: string | null;
  txHash: string;
  timestamp: string;
};

export function Pension() {
  const { address, isConnected } = useAccount();
  const fund = useMyFund();
  const glide = useGlide();
  const money = useMoney();
  const [chosen, setChosen] = useState<number | null>(null);
  const vintage = chosen ?? fund.vintage;
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const me = address ?? "0x0000000000000000000000000000000000000000";
  const vault = {
    abi: pensionVaultAbi,
    address: deployment.pensionVault,
    chainId: chain.id,
  } as const;

  const core = useReadContracts({
    allowFailure: true,
    contracts: [
      { ...vault, functionName: "breakdown", args: [me, vintage] },
      { ...vault, functionName: "positionOf", args: [me, vintage] },
      { ...vault, functionName: "totalShares", args: [vintage] },
      { ...vault, functionName: "assets" },
    ],
    query: { enabled: isConnected, refetchInterval: 15_000 },
  });
  const bd = core.data?.[0]?.result as
    readonly [bigint, bigint, bigint, bigint, bigint, bigint] | undefined;
  const pos = core.data?.[1]?.result as
    { contributionShares: bigint; cashbackShares: bigint } | undefined;
  const supply = (core.data?.[2]?.result as bigint | undefined) ?? 0n;
  const assets =
    (core.data?.[3]?.result as readonly Address[] | undefined) ?? [];
  const myShares = pos ? pos.contributionShares + pos.cashbackShares : 0n;

  // My part of each asset of the fund, valued with the vault's feeds.
  const holdings = useReadContracts({
    allowFailure: true,
    contracts: assets.map(
      (a) =>
        ({ ...vault, functionName: "holdings", args: [vintage, a] }) as const,
    ),
    query: { enabled: assets.length > 0 },
  });
  const mine = assets.map((a, i) => {
    const h = (holdings.data?.[i]?.result as bigint | undefined) ?? 0n;
    return { token: a, amount: supply > 0n ? (h * myShares) / supply : 0n };
  });
  const values = useReadContracts({
    allowFailure: true,
    contracts: mine.map(
      (m) =>
        ({
          ...vault,
          functionName: "valueOf",
          args: [m.token, m.amount],
        }) as const,
    ),
    query: { enabled: mine.length > 0 },
  });
  const owned = mine
    .map((m, i) => ({
      ...m,
      usd: (values.data?.[i]?.result as bigint | undefined) ?? 0n,
    }))
    .filter((m) => m.usd > 0n)
    .sort((a, b) => (b.usd > a.usd ? 1 : -1));
  const ownedTotal = owned.reduce((s, m) => s + m.usd, 0n);

  const activity = useQuery({
    queryKey: ["me", address],
    enabled: !!address,
    refetchInterval: 10_000,
    queryFn: async () => {
      const r = await fetch(`${indexerUrl}/me/${address}`);
      if (!r.ok) throw new Error(String(r.status));
      return ((await r.json()) as { activity: Activity[] }).activity;
    },
  });

  const value = bd?.[0] ?? 0n;
  const contributed = bd?.[1] ?? 0n;
  const cashback = bd?.[2] ?? 0n;
  const returns = bd?.[3] ?? 0n;
  const vestedBps = Number(bd?.[5] ?? 0n);
  const agentLog = useAgent(vintage, 5);
  type Row =
    | (Activity & { kind: Activity["kind"] })
    | {
        kind: "rebalance";
        id: string;
        txHash: string;
        timestamp: string;
        vintage: number;
        before: number;
        after: number;
        reason: string;
      };
  const merged: Row[] = [
    ...((activity.data ?? []) as Row[]),
    ...(agentLog.data?.log ?? []).map(
      (r) =>
        ({
          kind: "rebalance",
          id: r.id,
          txHash: r.txHash,
          timestamp: r.timestamp,
          vintage: r.vintage,
          before: r.equityBpsBefore,
          after: r.equityBpsAfter,
          reason: r.reason,
        }) as Row,
    ),
  ].sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
  const yearsLeft = Math.max(0, vintage - glide.thisYear);

  async function moveClock(to: "plus5" | "target") {
    setAdvancing(true);
    setNote(null);
    try {
      const r =
        to === "plus5"
          ? await demoApi.advance(5)
          : await demoApi.jumpTo(vintage);
      await Promise.all([core.refetch(), holdings.refetch(), values.refetch()]);
      setNote(
        to === "plus5"
          ? "Moved the demo clock 5 years ahead. S&P 500 and Nasdaq prices rose 10% a year."
          : `It's now ${vintage}: no penalty, all cashback yours. S&P 500 and Nasdaq grew 10% a year for ${r.years} years.`,
      );
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setAdvancing(false);
    }
  }

  if (!isConnected) {
    return (
      <Shell>
        <section className="card flex max-w-[560px] flex-col items-start gap-4 p-6">
          <h2 className="m-0 text-xl font-semibold text-bright">
            Connect to see your pension
          </h2>
          <p className="m-0 text-sm text-muted">
            Your balance, what you own and what it could become.
          </p>
          <ConnectButton label="Connect wallet" />
        </section>
      </Shell>
    );
  }

  if (core.isError || (core.data && !bd)) {
    return (
      <Shell>
        <p className="m-0 text-warn">
          Could not read your pension from the chain right now. Check your
          connection and try again.
        </p>
      </Shell>
    );
  }
  const empty = !!bd && value === 0n && fund.vintages.length === 0;
  if (empty) {
    return (
      <Shell>
        <section className="card flex max-w-[560px] flex-col items-start gap-4 p-6">
          <span className="font-mono text-5xl text-dim">{money(0n)}</span>
          <h2 className="m-0 font-display text-2xl font-extrabold text-bright">
            Your first saving swap starts your pension
          </h2>
          <p className="m-0 text-sm text-muted">
            2% of a €2,500 swap is €50, invested at once in the S&amp;P 500 and
            Nasdaq.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/swap"
              className="pill bg-pink px-6 py-3 font-semibold text-ink no-underline hover:text-ink"
            >
              Make a saving swap
            </Link>
            {!fund.isMember && (
              <Link
                to="/join"
                className="pill border border-white/20 px-6 py-3 font-semibold text-bright no-underline hover:text-bright"
              >
                Pick your year first
              </Link>
            )}
          </div>
        </section>
      </Shell>
    );
  }

  return (
    <Shell>
      {fund.vintages.length > 1 && (
        <div role="tablist" className="flex flex-wrap gap-2">
          {fund.vintages.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={v === vintage}
              onClick={() => setChosen(v)}
              className={`pill px-4 py-2 font-mono text-sm ${v === vintage ? "bg-pink text-ink" : "border border-white/20 text-muted"}`}
            >
              Fund {v}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        {/* Two columns on desktop; on mobile the wrappers dissolve (contents) and `order` sets the stack. */}
        <div className="contents md:flex md:min-w-0 md:flex-col md:gap-6">
          <section className="flex min-w-0 flex-col gap-4 order-1 rounded-[24px] md:order-none border border-pink/35 bg-[linear-gradient(160deg,rgba(255,79,160,.14),rgba(255,255,255,.03)_60%)] p-5 sm:p-8">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-mono text-xs uppercase tracking-[2px] text-muted">
                Your pension
              </span>
              <span className="font-mono text-[13px] text-pink">
                Fund {vintage} ·{" "}
                {yearsLeft > 0
                  ? `${yearsLeft} years to go`
                  : "penalty-free now"}
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
              <span className="font-mono text-5xl leading-none text-bright sm:text-[64px]">
                {core.isLoading ? "…" : money(value)}
              </span>
              <span
                className={`font-mono text-lg ${returns < 0n ? "text-warn" : "text-good"}`}
              >
                {money(returns, { sign: true })}
              </span>
            </div>
            <span className="text-sm text-muted">
              {money(contributed)} saved · {money(cashback)} cashback ·{" "}
              {money(returns, { sign: true })} returns
            </span>
            <span className="text-[13px] text-dim">
              ✓ Held as tokens you own, visible on-chain ·{" "}
              <a
                href={addressUrl(deployment.pensionVault)}
                target="_blank"
                rel="noreferrer"
              >
                Uniscan ↗
              </a>
            </span>
            <div className="flex flex-col gap-2 border-t border-white/10 pt-4">
              <span className="text-sm text-text">
                Cashback from pool fees {money(cashback)} ·{" "}
                {vestedBps >= 10_000 ? (
                  <b className="text-warn">100% yours</b>
                ) : (
                  `unlocks 20% a year, all yours after 5 years or in ${vintage}`
                )}
              </span>
              <div
                aria-hidden="true"
                className="grid h-2 grid-cols-5 gap-[3px]"
              >
                {[0, 1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={`rounded ${vestedBps >= (i + 1) * 2000 ? "bg-warn" : "bg-white/10"}`}
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setWithdrawOpen(true)}
                className="pill border border-white/25 px-5 py-3 font-semibold text-bright hover:border-white/50"
              >
                Withdraw…
              </button>
              <button
                type="button"
                disabled={advancing}
                onClick={() => moveClock("plus5")}
                className="pill border border-dashed border-warn/60 bg-warn/10 px-4 py-3 font-mono text-sm font-semibold text-warn disabled:opacity-50"
              >
                Demo: +5 years
              </button>
              <button
                type="button"
                disabled={advancing || yearsLeft <= 0}
                onClick={() => moveClock("target")}
                className="pill border border-dashed border-warn/60 bg-warn/10 px-4 py-3 font-mono text-sm font-semibold text-warn disabled:opacity-50"
              >
                {yearsLeft <= 0
                  ? `It's ${vintage}`
                  : `Demo: jump to ${vintage}`}
              </button>
            </div>
            <p className="m-0 text-[12px] leading-snug text-dim">
              {advancing
                ? "Moving time… (~15 seconds)"
                : "Demo buttons move the clock and grow S&P 500 / Nasdaq prices 10% a year. New savings still come only from your swaps."}
            </p>
            {note && <p className="m-0 text-[13px] text-muted">{note}</p>}
          </section>
          {address && <AgentSavedSince owner={address} />}
          <section className="card order-4 flex min-w-0 flex-col gap-3.5 p-5 sm:p-7 md:order-none">
            <h2 className="m-0 text-base font-semibold text-bright">
              What you own
            </h2>
            {owned.length === 0 && (
              <span className="text-sm text-dim">Loading…</span>
            )}
            {owned.map((m) => {
              const l = label(m.token);
              const pct =
                ownedTotal > 0n ? Number((m.usd * 1000n) / ownedTotal) / 10 : 0;
              return (
                <div
                  key={m.token}
                  className="flex items-center gap-2.5 text-[15px]"
                >
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-sm ${l.color}`}
                  />
                  <span className="flex-1 text-text">{l.name}</span>
                  <span className="w-14 text-right font-mono text-muted">
                    {pct.toFixed(0)}%
                  </span>
                  <span className="w-20 text-right font-mono text-bright">
                    {money(m.usd)}
                  </span>
                </div>
              );
            })}
            <ManagerLine
              vintage={vintage}
              holdsBps={
                ownedTotal > 0n
                  ? Number(
                      (owned
                        .filter((m) => isEquity(m.token))
                        .reduce((s, m) => s + m.usd, 0n) *
                        10_000n) /
                        ownedTotal,
                    )
                  : undefined
              }
              targetBps={glide.equityBps(vintage)}
              lastAt={agentLog.data?.log[0]?.timestamp}
            />
            <MixBars vintage={vintage} glide={glide} />
          </section>

          <section className="card order-5 flex min-w-0 flex-col gap-3 p-5 sm:p-7 md:order-none">
            <h2 className="m-0 text-base font-semibold text-bright">
              Activity
            </h2>
            {activity.isLoading && (
              <span className="text-sm text-dim">Loading…</span>
            )}
            {activity.isError && (
              <span className="text-sm text-dim">
                History is offline right now.
              </span>
            )}
            {activity.data?.length === 0 && merged.length === 0 && (
              <span className="text-sm text-dim">Nothing yet.</span>
            )}
            {merged.slice(0, 8).map((a) =>
              a.kind === "rebalance" ? (
                <a
                  key={a.id}
                  href={txUrl(a.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  title={a.reason}
                  className="flex justify-between gap-3 border-b border-white/[.08] pb-2.5 text-sm text-muted no-underline last:border-0 hover:text-bright"
                >
                  <span className="min-w-0">
                    {timeAgo(a.timestamp)} · Fund manager rebalanced Fund{" "}
                    {a.vintage}
                  </span>
                  <span className="shrink-0 font-mono text-muted">
                    {Math.round(a.before / 100)}% → {Math.round(a.after / 100)}%
                  </span>
                </a>
              ) : (
                <a
                  key={a.id}
                  href={txUrl(a.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex justify-between gap-3 border-b border-white/[.08] pb-2.5 text-sm text-muted no-underline last:border-0 hover:text-bright"
                >
                  <span>
                    {timeAgo(a.timestamp)} ·{" "}
                    {a.kind === "saving"
                      ? "Saving swap"
                      : a.kind === "withdrawal"
                        ? "Withdrawal"
                        : `Joined Fund ${a.vintage}`}
                  </span>
                  <span
                    className={`font-mono ${a.kind === "withdrawal" ? "text-bright" : "text-pink"}`}
                  >
                    {a.valueUsd
                      ? a.kind === "withdrawal"
                        ? `−${money(a.valueUsd)}`
                        : money(a.valueUsd, { sign: true })
                      : "↗"}
                  </span>
                </a>
              ),
            )}
          </section>
        </div>
        <div className="contents md:flex md:min-w-0 md:flex-col md:gap-6">
          <div className="order-3 min-w-0 md:order-none">
            <Estimate
              vintage={vintage}
              balanceUsd={value}
              isMember={fund.isMember}
              glide={glide}
            />
          </div>
          {address && (
            <YourAgents
              owner={address}
              vintage={vintage}
              onSaved={() => {
                core.refetch();
                holdings.refetch();
                values.refetch();
              }}
            />
          )}
        </div>
      </div>

      {withdrawOpen && address && (
        <Withdraw
          user={address}
          vintage={vintage}
          onClose={() => setWithdrawOpen(false)}
          onDone={() => {
            core.refetch();
            holdings.refetch();
            values.refetch();
          }}
        />
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- pieces

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-3 pb-20 pt-8 sm:px-5 md:px-8 md:pt-12">
      <h1 className="m-0 font-display text-4xl font-black tracking-[-1.5px] text-bright md:text-[52px]">
        My pension
      </h1>
      {children}
    </div>
  );
}

function MixBars({
  vintage,
  glide,
}: {
  vintage: number;
  glide: ReturnType<typeof useGlide>;
}) {
  const bar = (eqBps: number) => {
    const spy = (eqBps * glide.spyShare) / 10_000 / 100;
    const qqq = eqBps / 100 - spy;
    return (
      <div aria-hidden="true" className="flex h-3.5 overflow-hidden rounded-md">
        <span className="bg-pink" style={{ width: `${spy}%` }} />
        <span className="bg-pink-2" style={{ width: `${qqq}%` }} />
        <span className="flex-1 bg-cash" />
      </div>
    );
  };
  return (
    <div className="mt-1 flex flex-col gap-2 border-t border-white/10 pt-3.5">
      <span className="text-[13px] text-dim">
        Target now · {Math.round(glide.equityBps(vintage) / 100)}% stocks
      </span>
      {bar(glide.equityBps(vintage))}
      <span className="text-[13px] text-dim">
        In {vintage} · safer, done for you · {glide.end / 100}% stocks
      </span>
      {bar(glide.end)}
    </div>
  );
}

/** Future value of the current balance plus a monthly saving, compounded monthly (nominal). */
function project(
  balance: number,
  monthly: number,
  ratePct: number,
  years: number,
) {
  const r = ratePct / 100 / 12;
  const n = Math.round(years * 12);
  const growth = (1 + r) ** n;
  return (
    balance * growth + (r === 0 ? monthly * n : (monthly * (growth - 1)) / r)
  );
}

function Estimate({
  vintage,
  balanceUsd,
  isMember,
  glide,
}: {
  vintage: number;
  balanceUsd: bigint;
  isMember: boolean;
  glide: ReturnType<typeof useGlide>;
}) {
  const { unit } = useUnit();
  const eurUsd = useEurUsd();
  const sym = unit === "EUR" ? "€" : "$";
  const toUnit = (usd: number) => (unit === "EUR" ? usd / eurUsd : usd);
  const [perYear, setPerYear] = useState(8750); // in the chosen unit
  const [pct, setPct] = useState(2);
  const [rate, setRate] = useState(10);

  const years = Math.max(1, vintage - glide.thisYear);
  const balance = toUnit(Number(formatUnits(balanceUsd, 18)));
  // Saving per year + member cashback (0.01% of the € ↔ $ volume).
  const yearly = (perYear * pct) / 100 + (isMember ? perYear * 0.0001 : 0);
  const total = project(balance, yearly / 12, rate, years);
  const today = total / 1.025 ** years;
  const alt = rate === 6 ? 10 : 6;
  const fmt = (v: number) => `${sym}${Math.round(v).toLocaleString("en-US")}`;
  const short = (v: number) =>
    v >= 1000 ? `${sym}${(v / 1000).toFixed(1)}k` : fmt(v);

  const W = 480;
  const H = 240;
  const max = Math.max(
    project(balance, yearly / 12, Math.max(rate, alt), years),
    1,
  );
  const line = (r: number) =>
    Array.from({ length: years + 1 }, (_, i) => {
      const x = 12 + (i / years) * (W - 24);
      const y = H - 28 - (project(balance, yearly / 12, r, i) / max) * (H - 60);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");

  return (
    <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 font-display text-2xl text-bright">
          In {vintage} you could have
        </h2>
        <span className="font-mono text-4xl text-pink">~{fmt(total)}</span>
        <span className="text-[13px] text-dim">
          if you keep swapping ~{fmt(perYear / 12)} a month · ≈ {fmt(today)} in
          today's money
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Projected balance ${fmt(total)} in ${vintage}`}
        className="h-auto w-full"
      >
        <line x1="12" y1={H - 28} x2={W - 12} y2={H - 28} stroke="#8A83A6" />
        <polyline
          points={line(alt)}
          fill="none"
          stroke="#BDB6D6"
          strokeWidth="2"
          strokeDasharray="6 5"
        />
        <polyline
          points={line(rate)}
          fill="none"
          stroke="#FF4FA0"
          strokeWidth="3"
        />
        <text
          x="12"
          y="18"
          fill="#FF4FA0"
          fontFamily="JetBrains Mono"
          fontSize="14"
        >
          {rate}% · {short(total)}
        </text>
        <text
          x="12"
          y="38"
          fill="#BDB6D6"
          fontFamily="JetBrains Mono"
          fontSize="13"
        >
          {alt}% · {short(project(balance, yearly / 12, alt, years))}
        </text>
        <text
          x="12"
          y={H - 8}
          fill="#BDB6D6"
          fontFamily="JetBrains Mono"
          fontSize="13"
        >
          {glide.thisYear}
        </text>
        <text
          x={W - 12}
          y={H - 8}
          textAnchor="end"
          fill="#BDB6D6"
          fontFamily="JetBrains Mono"
          fontSize="13"
        >
          {vintage}
        </text>
      </svg>
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        Swaps per year · {fmt(perYear)}
        <input
          type="range"
          min={0}
          max={100_000}
          step={250}
          value={perYear}
          onChange={(e) => setPerYear(Number(e.target.value))}
          className="accent-pink"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        Saved on each swap · {pct}%
        <input
          type="range"
          min={0}
          max={5}
          step={0.5}
          value={pct}
          onChange={(e) => setPct(Number(e.target.value))}
          className="accent-pink"
        />
      </label>
      <div
        role="group"
        aria-label="Yearly return"
        className="flex flex-wrap items-center gap-2 text-sm text-muted"
      >
        Yearly return
        {[10, 6, 4].map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={rate === r}
            onClick={() => setRate(r)}
            className={`pill px-3 py-2 text-[13px] font-semibold ${rate === r ? "bg-pink text-ink" : "border border-white/20 text-bright"}`}
          >
            {r}%{r === 10 ? " · S&P history" : ""}
          </button>
        ))}
      </div>
      <p className="m-0 text-[13px] text-dim">
        10% is the S&amp;P 500 historical average, nominal. Not a guarantee.
        Same swaps every year; today's money assumes 2.5% inflation.
      </p>
    </section>
  );
}

function Withdraw({
  user,
  vintage,
  onClose,
  onDone,
}: {
  user: Address;
  vintage: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const money = useMoney();
  const publicClient = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const [pct, setPct] = useState(100);
  const [state, setState] = useState<"edit" | "sending" | "done">("edit");
  const [hash, setHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bps = BigInt(pct * 100);

  const preview = useReadContract({
    abi: pensionVaultAbi,
    address: deployment.pensionVault,
    functionName: "previewWithdraw",
    args: [user, vintage, bps],
    chainId: chain.id,
  });
  const w = preview.data as
    | {
        grossValue: bigint;
        penaltyValue: bigint;
        forfeitedValue: bigint;
        payoutValue: bigint;
        vestedBps: bigint;
      }
    | undefined;
  const left = w ? w.penaltyValue + w.forfeitedValue : 0n;

  async function send() {
    setError(null);
    setState("sending");
    try {
      const h = await writeContractAsync({
        abi: pensionVaultAbi,
        address: deployment.pensionVault,
        functionName: "withdraw",
        args: [vintage, bps, user],
        chainId: chain.id,
      });
      setHash(h);
      const r = await publicClient!.waitForTransactionReceipt({ hash: h });
      if (r.status !== "success") throw new Error("The transaction reverted.");
      setState("done");
      onDone();
    } catch (e) {
      const m =
        (e as { shortMessage?: string; message?: string }).shortMessage ??
        (e as Error).message;
      setError(
        /rejected|denied/i.test(m)
          ? "You cancelled in your wallet. Nothing was sent."
          : m,
      );
      setState("edit");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
      onClick={state === "sending" ? undefined : onClose}
    >
      <div
        className="flex w-full max-w-[420px] flex-col gap-3 rounded-[24px] border border-white/12 bg-ink p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {state === "done" ? (
          <>
            <span className="text-sm font-semibold text-good">
              Withdrawal done
            </span>
            <span className="font-mono text-4xl text-bright">
              {money(w?.payoutValue)}
            </span>
            <span className="text-sm text-muted">
              sent to your wallet as mSPY, mQQQ and cash tokens
            </span>
            {left > 0n && (
              <span className="text-sm text-text">
                ✓ {money(left)} stayed with the other members of Fund {vintage}
              </span>
            )}
            <div className="mt-1 flex gap-2.5">
              {hash && (
                <a
                  href={txUrl(hash)}
                  target="_blank"
                  rel="noreferrer"
                  className="pill flex-1 border border-white/20 py-3 text-center font-semibold text-bright no-underline hover:text-bright"
                >
                  Uniscan ↗
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                className="pill flex-1 bg-pink py-3 font-semibold text-ink"
              >
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="m-0 font-display text-2xl font-extrabold text-bright">
              Withdraw from Fund {vintage}
            </h2>
            <label className="flex flex-col gap-1.5 text-sm text-muted">
              How much · {pct}%
              <input
                type="range"
                min={1}
                max={100}
                value={pct}
                onChange={(e) => setPct(Number(e.target.value))}
                className="accent-pink"
              />
            </label>
            <Line
              a="Your savings + returns"
              b={w ? money(w.grossValue) : "…"}
            />
            {w && w.penaltyValue > 0n && (
              <Line
                a={`Penalty 10% · before ${vintage}`}
                b={`−${money(w.penaltyValue)}`}
                warn
              />
            )}
            {w && w.forfeitedValue > 0n && (
              <Line
                a="Cashback not unlocked yet"
                b={`−${money(w.forfeitedValue)}`}
                warn
              />
            )}
            <hr className="my-1 border-white/10" />
            <Line a="You receive" b={w ? money(w.payoutValue) : "…"} strong />
            <p className="m-0 text-xs leading-normal text-dim">
              Paid as mSPY, mQQQ and cash tokens.
              {left > 0n
                ? ` The ${money(left)} you leave stays with the other members of Fund ${vintage}.`
                : ""}{" "}
              From 1 Jan {vintage}: no penalty.
            </p>
            {error && <p className="m-0 text-sm text-warn">{error}</p>}
            <div className="mt-1 flex gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={state === "sending"}
                className="pill flex-1 border border-white/20 py-3 font-semibold text-bright"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={send}
                disabled={!w || state === "sending"}
                className="pill flex-1 bg-pink py-3 font-semibold text-ink disabled:opacity-50"
              >
                {state === "sending"
                  ? "Confirm in wallet…"
                  : `Withdraw ${w ? money(w.payoutValue) : ""}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Line({
  a,
  b,
  warn,
  strong,
}: {
  a: string;
  b: string;
  warn?: boolean;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex justify-between gap-3 ${strong ? "text-base" : "text-sm"}`}
    >
      <span className="text-muted">{a}</span>
      <span
        className={`font-mono ${warn ? "text-warn" : strong ? "font-semibold text-bright" : "text-bright"}`}
      >
        {b}
      </span>
    </div>
  );
}

const isEquity = (token: string) =>
  token.toLowerCase() === deployment.mSPY.toLowerCase() ||
  token.toLowerCase() === deployment.mQQQ.toLowerCase();

/** One line from the fund manager: is this fund where its glide path says it should be? */
function ManagerLine({
  vintage,
  holdsBps,
  targetBps,
  lastAt,
}: {
  vintage: number;
  holdsBps?: number;
  targetBps: number;
  lastAt?: string;
}) {
  if (holdsBps === undefined) return null;
  const off = Math.abs(holdsBps - targetBps);
  const last = lastAt ? ` · last rebalanced ${timeAgo(lastAt)}` : "";
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
      {off <= 200 ? (
        <span className="pill bg-good/15 px-2.5 py-1 text-good">
          ✓ On target
        </span>
      ) : (
        <span className="pill bg-pink/15 px-2.5 py-1 text-pink">
          Off by {Math.round(off / 100)}%
        </span>
      )}
      <span className="text-dim">
        {off <= 200
          ? `The fund manager keeps Fund ${vintage} on its glide path${last}.`
          : `The fund manager moves Fund ${vintage} back on its next run${last}.`}
      </span>
    </div>
  );
}
