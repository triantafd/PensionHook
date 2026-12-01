import { Link } from "react-router-dom";

import { direction } from "../lib/deployment";
import { useLatest, useTotals } from "../lib/indexer";
import { timeAgo, useMoney, useUnit } from "../lib/money";

/** Example numbers from the doc's scenario (€2,500 swap, 2%, member). Illustrative, not live. */
function ExampleSwap() {
  const { unit } = useUnit();
  const c = unit === "EUR" ? "€" : "$";
  const k = unit === "EUR" ? 1 : 1.08;
  const f = (v: number) => `${c}${(v * k).toFixed(2)}`;
  return (
    <div className="card flex min-w-0 flex-col gap-3 rounded-[24px] p-3 sm:rounded-[28px] sm:p-6" aria-label="Example saving swap">
      <div className="rounded-[18px] bg-white/5 p-4">
        <div className="text-sm text-muted">You pay</div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="min-w-0 font-mono text-2xl text-bright sm:text-3xl">2,500.00</span>
          <span className="pill shrink-0 bg-white/10 px-3 py-1.5 text-sm font-semibold text-bright">mEURC</span>
        </div>
      </div>
      <div className="rounded-[18px] bg-white/5 p-4">
        <div className="text-sm text-muted">You receive</div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="min-w-0 font-mono text-2xl text-bright sm:text-3xl">2,637.79</span>
          <span className="pill shrink-0 bg-white/10 px-3 py-1.5 text-sm font-semibold text-bright">mUSDC</span>
        </div>
      </div>
      <div className="flex flex-col gap-2 rounded-[18px] border border-pink/40 p-3.5 text-[15px] sm:p-4">
        <div className="flex justify-between gap-3">
          <span className="text-bright">{`+${f(50)} → S&P 500 & Nasdaq`}</span>
          <span className="font-mono text-muted">2%</span>
        </div>
        <div className="flex justify-between gap-3 text-sm">
          <span className="text-muted">{`+${f(0.25)} cashback from LPs`}</span>
          <span className="text-dim">for members</span>
        </div>
        <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-white/10 pt-3">
          <span className="font-semibold text-bright">Into your pension</span>
          <span className="font-mono text-2xl text-pink">+{f(50.25)}</span>
        </div>
      </div>
    </div>
  );
}

function LiveRow() {
  const money = useMoney();
  const totals = useTotals();
  const latest = useLatest(3);
  const t = totals.data;
  const saved = t ? (BigInt(t.contributedUsd) + BigInt(t.cashbackUsd)).toString() : null;

  return (
    <section className="grid grid-cols-1 gap-6 md:grid-cols-[1.2fr_1fr]">
      <div className="card p-6">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-good opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-good" />
          </span>
          <h2 className="m-0 text-base font-semibold text-bright">Latest saving swaps</h2>
        </div>
        <ul className="mt-4 flex list-none flex-col gap-0 p-0">
          {latest.isLoading && <li className="py-3 text-sm text-dim">Loading…</li>}
          {latest.isError && <li className="py-3 text-sm text-dim">The live feed is offline right now.</li>}
          {latest.data?.length === 0 && <li className="py-3 text-sm text-dim">No saving swaps yet. Be the first.</li>}
          {latest.data?.map((s) => (
            <li key={s.txHash} className="flex items-center justify-between gap-3 border-b border-white/[.08] py-3 text-sm last:border-0">
              <span className="text-muted">
                {direction(s.poolId, s.inputCurrency)} · Fund {s.vintage}
              </span>
              <span className="flex items-center gap-4">
                <span className="font-mono text-pink">
                  {money(BigInt(s.contributionUsd) + BigInt(s.cashbackUsd), { sign: true })}
                </span>
                <span className="w-20 text-right text-dim">{timeAgo(s.timestamp)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-3 gap-4 md:grid-cols-1">
        <Stat value={money(saved)} label="saved into pensions so far" accent />
        <Stat value={t ? t.members.toLocaleString("en-US") : "—"} label="verified members" />
        <Stat value={money(t?.cashbackUsd)} label="cashback paid by LPs" />
      </div>
    </section>
  );
}

function Stat({ value, label, accent }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={`font-mono text-2xl md:text-[40px] md:leading-tight ${accent ? "text-pink" : "text-bright"}`}>{value}</span>
      <span className="text-[13px] text-muted md:text-sm">{label}</span>
    </div>
  );
}

const steps = [
  { n: 1, title: "You swap", big: "€2,500", text: "Exchange money for a trip, like on any exchange." },
  { n: 2, title: "2% is saved", big: "+€50", small: "+€0.25 cashback from LPs · members", text: "It goes to your own pension, automatically." },
  { n: 3, title: "Invested at once", big: "S&P 500 + Nasdaq", text: "In the same swap. No extra step." },
  { n: 4, title: "Years later", big: "~€153,700", text: "at 65, if you keep swapping like this. Historical average, not a guarantee." },
];

export function Home() {
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-16 px-4 pb-20 pt-10 sm:px-5 md:px-8 md:pt-16">
      <section className="grid grid-cols-1 items-center gap-10 md:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col gap-6">
          <span className="font-mono text-xs uppercase tracking-[2px] text-pink">A Uniswap v4 hook · testnet</span>
          <h1 className="m-0 font-display text-5xl font-black leading-[1.02] tracking-[-1.5px] text-bright md:text-[68px]">
            Every swap builds your pension.
          </h1>
          <p className="m-0 max-w-[520px] text-lg leading-relaxed text-muted">
            Exchange €2,500 for a trip and 2% goes into your own pension fund, invested in the S&amp;P 500 and Nasdaq in the
            same transaction.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/join" className="pill bg-pink px-6 py-3.5 text-base font-semibold text-ink no-underline hover:bg-pink-2 hover:text-ink">
              Start saving
            </Link>
            <Link to="/fund" className="pill border border-white/20 px-6 py-3.5 text-base font-semibold text-bright no-underline hover:border-white/40 hover:text-bright">
              See the fund
            </Link>
          </div>
          <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-sm text-muted">
            <li>✓ Withdraw anytime (10% before your year)</li>
            <li>✓ Verified contracts</li>
            <li>✓ Same price as any pool</li>
          </ul>
        </div>
        <ExampleSwap />
      </section>

      <LiveRow />

      <section className="flex flex-col gap-6">
        <h2 className="m-0 font-display text-3xl font-extrabold text-bright">How it works</h2>
        <ol className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => (
            <li key={s.n} className={`card flex flex-col gap-2 p-6 ${s.n === 4 ? "border-pink/40" : ""}`}>
              <span className="flex items-center gap-2 text-sm text-muted">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-pink/15 font-mono text-xs text-pink">{s.n}</span>
                {s.title}
              </span>
              <span className={`font-mono text-[28px] leading-tight ${s.n === 4 ? "text-pink" : "text-bright"}`}>{s.big}</span>
              {s.small && <span className="text-xs text-dim">{s.small}</span>}
              <span className="text-sm leading-relaxed text-muted">{s.text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid grid-cols-1 items-center gap-8 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h2 className="m-0 font-display text-3xl font-extrabold text-bright">What the bank keeps, you keep.</h2>
          <p className="m-0 text-base leading-relaxed text-muted">
            Banks keep 1–3% on currency. Here the pool fee is 0.05%, and the 2% goes into a fund you own.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="card flex flex-col gap-1 p-5">
            <span className="text-sm text-muted">Bank exchange</span>
            <span className="whitespace-nowrap font-mono text-2xl text-bright md:text-3xl">−€50</span>
            <span className="text-xs text-dim">~2% kept as fees. Gone.</span>
          </div>
          <div className="card flex flex-col gap-1 border-pink/40 p-5">
            <span className="text-sm text-muted">SwapToRetire</span>
            <span className="whitespace-nowrap font-mono text-2xl text-pink md:text-3xl">+€50.25</span>
            <span className="text-xs text-dim">into your pension, plus a €1.25 pool fee.</span>
          </div>
        </div>
      </section>
    </div>
  );
}
