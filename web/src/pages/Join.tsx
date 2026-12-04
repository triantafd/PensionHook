import { TestFunds } from "../components/TestFunds";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAccount, useSwitchChain } from "wagmi";

import { chain, txUrl } from "../lib/deployment";
import { demoApi } from "../lib/demoApi";
import { storedYear, storeYear, useMyFund } from "../lib/fund";
import { useGlide } from "../lib/glide";

type Done = { verified: boolean; hash?: string };

export function Join() {
  const { isConnected, address, chainId } = useAccount();
  const { switchChain } = useSwitchChain();
  const fund = useMyFund();
  const glide = useGlide();

  const [year, setYear] = useState<number>(() => storedYear() ?? glide.thisYear + 45);
  const [birth, setBirth] = useState("");
  const [askBirth, setAskBirth] = useState(false);
  const [step, setStep] = useState<2 | 3>(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [wantVerify, setWantVerify] = useState(false);

  const wrongChain = isConnected && chainId !== chain.id;
  const minYear = glide.thisYear;
  const clampYear = (y: number) => Math.min(2150, Math.max(minYear, y));
  const pick = (y: number) => setYear(clampYear(y));

  // Already in a fund (position in the vault, or a verified member): nothing to choose.
  const alreadyIn = isConnected && !fund.isLoading && (fund.source === "vault" || fund.isMember) && !done && !wantVerify;

  async function verify() {
    if (!address) return;
    setBusy(true);
    setError(null);
    try {
      const y = fund.source === "vault" ? fund.vintage : year;
      const r = await demoApi.verify(address, y);
      storeYear(year);
      await fund.refetch();
      setDone({ verified: true, hash: r.hash });
      setWantVerify(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function skip() {
    storeYear(year);
    setDone({ verified: false });
  }

  const shownYear = fund.source === "vault" ? fund.vintage : done ? year : fund.vintage;
  const currentStep = !isConnected || wrongChain ? 1 : done || alreadyIn ? 4 : step;
  const verified = !!done?.verified || fund.isMember;

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 pb-20 pt-10 sm:px-5 md:px-8 md:pt-14">
      <header className="flex flex-col gap-3">
        <span className="font-mono text-xs uppercase tracking-[2px] text-pink">Join in a minute</span>
        <h1 className="m-0 font-display text-4xl font-black tracking-[-1px] text-bright md:text-[52px]">Open your pension</h1>
        <p className="m-0 text-muted">Three steps, about a minute.</p>
        <Stepper current={currentStep} verified={verified} />
      </header>

      <TestFunds className="max-w-[560px]" />

      {currentStep === 1 && (
        <section className="card flex max-w-[560px] flex-col items-start gap-4 p-6">
          <h2 className="m-0 text-xl font-semibold text-bright">{wrongChain ? "Switch to Unichain Sepolia" : "Connect your wallet"}</h2>
          <p className="m-0 text-sm leading-relaxed text-muted">
            {wrongChain
              ? "The demo runs on the Unichain Sepolia testnet."
              : "A testnet wallet is enough (MetaMask, Rabby…). Nothing is spent to join."}
          </p>
          {wrongChain ? (
            <button type="button" onClick={() => switchChain({ chainId: chain.id })} className="pill bg-pink px-6 py-3 font-semibold text-ink">
              Switch network
            </button>
          ) : (
            <ConnectButton label="Connect wallet" />
          )}
        </section>
      )}

      {currentStep === 2 && (
        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[1fr_1.1fr]">
          <section className="card flex min-w-0 flex-col gap-5 p-5 sm:p-7">
            <div className="flex flex-col gap-1.5">
              <h2 className="m-0 font-display text-2xl font-extrabold text-bright sm:text-[28px]">When do you want to use this money?</h2>
              <p className="m-0 text-sm text-muted">Most people pick the year they turn 65. Any year works.</p>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-[20px] bg-white/5 p-2.5 sm:gap-3 sm:p-3">
              <YearButton label="−" onClick={() => pick(year - 1)} disabled={year <= minYear} />
              <div className="flex flex-col items-center">
                <span className="font-mono text-[38px] leading-none text-bright sm:text-[52px]">{year}</span>
                <span className="mt-1 text-sm text-pink">Fund {year}</span>
              </div>
              <YearButton label="+" onClick={() => pick(year + 1)} disabled={year >= 2150} />
            </div>

            {askBirth ? (
              <label className="flex flex-wrap items-center gap-3 text-sm text-muted">
                Birth year
                <input
                  inputMode="numeric"
                  value={birth}
                  placeholder="2006"
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                    setBirth(v);
                    if (v.length === 4) pick(Number(v) + 65);
                  }}
                  className="w-24 rounded-xl border border-white/15 bg-transparent px-3 py-2 font-mono text-bright outline-none focus:border-pink"
                />
                {birth.length === 4 && <span className="text-bright">→ you turn 65 in {Number(birth) + 65}</span>}
              </label>
            ) : (
              <button type="button" onClick={() => setAskBirth(true)} className="self-start text-sm text-pink">
                Not sure? Enter your birth year
              </button>
            )}

            <Means year={year} glide={glide} />

            <div className="flex items-start gap-3 rounded-2xl border border-good/30 bg-good/5 p-4">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-good text-xs text-ink">✓</span>
              <span className="flex flex-col gap-0.5 text-sm">
                <span className="font-semibold text-bright">Contribution is on</span>
                <span className="text-muted">2% of each € ↔ $ swap · 1% of each ETH ↔ $ swap. You can change it (0–5%) on every swap.</span>
              </span>
            </div>

            <button type="button" onClick={() => { setStep(3); window.scrollTo({ top: 0 }); }} className="pill bg-pink py-4 text-lg font-semibold text-ink">
              Next: verify &amp; join
            </button>
          </section>

          <GlideChart year={year} glide={glide} />
        </div>
      )}

      {currentStep === 3 && (
        <section className="card flex max-w-[560px] flex-col gap-4 p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 font-display text-2xl font-extrabold text-bright">One person, one membership</h2>
            <span className="pill border border-dashed border-warn/60 px-3 py-1 font-mono text-xs text-warn">Demo · mock KYC</span>
          </div>
          <p className="m-0 text-sm leading-relaxed text-muted">
            In the real product this is an ID check. Here it is one click. Verified members get cashback from the pool fee.
          </p>
          <div className="flex flex-col gap-2 rounded-2xl bg-white/5 p-4 text-sm">
            <Row a="Your fund" b={`Fund ${year}`} />
            <Row a="Saved on each swap" b="2% on € ↔ $ · 1% on ETH ↔ $" />
            <Row a="Cashback" b="on, after verification" />
          </div>
          {error && <p className="m-0 text-sm text-warn">{error}</p>}
          <button
            type="button"
            disabled={busy}
            onClick={verify}
            className="pill bg-pink py-4 text-lg font-semibold text-ink disabled:opacity-60"
          >
            {busy ? "Verifying… (~5 seconds)" : `Verify & join Fund ${year}`}
          </button>
          <div className="flex flex-wrap justify-between gap-3 text-sm">
            {fund.source === "vault" ? (
              <span className="text-dim">Your savings are in Fund {fund.vintage}</span>
            ) : (
              <button type="button" onClick={() => setStep(2)} className="text-muted hover:text-bright">
                ← Change year
              </button>
            )}
            <button type="button" onClick={skip} className="text-muted hover:text-bright">
              Skip: save without cashback
            </button>
          </div>
        </section>
      )}

      {currentStep === 4 && (
        <section className="card flex max-w-[560px] flex-col gap-4 border-good/40 p-5 sm:p-7">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-good text-2xl text-ink">✓</span>
          <h2 className="m-0 font-display text-3xl font-black text-bright">You're in Fund {shownYear}</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[15px] text-text">
            <li>✓ Saving on: 2% of each € ↔ $ swap, 1% of each ETH ↔ $ swap (you can change it)</li>
            {done?.verified || fund.isMember ? (
              <li>✓ Cashback on, for your first €50,000 of swaps each year</li>
            ) : (
              <li className="text-muted">
                · Cashback off (not verified).{" "}
                <button
                  type="button"
                  className="text-pink"
                  onClick={() => {
                    setDone(null);
                    setWantVerify(true);
                    if (fund.source === "vault") setYear(fund.vintage);
                    setStep(3);
                  }}
                >
                  Verify now
                </button>
              </li>
            )}
            <li>✓ Withdraw anytime; no penalty from 1 Jan {shownYear}</li>
          </ul>
          {done?.hash && (
            <a href={txUrl(done.hash)} target="_blank" rel="noreferrer" className="text-sm">
              Membership on Uniscan ↗
            </a>
          )}
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <Link to="/swap" className="pill flex-1 bg-pink py-3.5 text-center font-semibold text-ink no-underline hover:text-ink">
              {fund.vintages.length > 0 ? "Make a saving swap" : "Make your first saving swap"}
            </Link>
            <Link to="/pension" className="pill flex-1 border border-white/20 py-3.5 text-center font-semibold text-bright no-underline hover:text-bright">
              See my pension
            </Link>
          </div>
          {fund.source === "vault" && (
            <p className="m-0 text-xs text-dim">Your savings already sit in Fund {fund.vintage}, so new swaps go there too.</p>
          )}
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function Stepper({ current, verified }: { current: number; verified: boolean }) {
  const steps = ["Connect", "Choose your year", "Verify & join"];
  return (
    <ol className="m-0 mt-2 flex list-none flex-wrap gap-x-6 gap-y-2 p-0 text-sm">
      {steps.map((s, i) => {
        const n = i + 1;
        const state = n === 3 && current > 3 && !verified ? "next" : current > n ? "done" : current === n ? "now" : "next";
        return (
          <li key={s} className={`flex items-center gap-2 ${state === "next" ? "text-dim" : "text-bright"}`}>
            <span
              className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs ${
                state === "done" ? "bg-good text-ink" : state === "now" ? "bg-pink text-ink" : "border border-white/20"
              }`}
            >
              {state === "done" ? "✓" : n}
            </span>
            {s}
          </li>
        );
      })}
    </ol>
  );
}

function YearButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label === "+" ? "Later year" : "Earlier year"}
      onClick={onClick}
      disabled={disabled}
      className="flex h-12 w-12 shrink-0 items-center sm:h-14 sm:w-14 justify-center rounded-2xl border border-white/15 font-mono text-2xl text-bright hover:border-pink disabled:opacity-30"
    >
      {label}
    </button>
  );
}

function Means({ year, glide }: { year: number; glide: ReturnType<typeof useGlide> }) {
  const now = Math.round(glide.equityBps(year) / 100);
  const atEnd = glide.end / 100;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-pink/30 p-4 text-sm" aria-live="polite">
      <span className="font-semibold text-bright">What {year} means</span>
      <Row a="Today" b={`${now}% stocks · ${100 - now}% cash`} />
      <Row a="Gets safer every year" b={`${atEnd}% stocks by ${year}`} />
      <Row a="Withdraw without penalty" b={`from 1 Jan ${year}`} />
    </div>
  );
}

function GlideChart({ year, glide }: { year: number; glide: ReturnType<typeof useGlide> }) {
  const from = glide.thisYear;
  const to = Math.max(year, from + 1);
  const W = 420;
  const H = 230;
  const x = (y: number) => 10 + ((y - from) / (to - from)) * (W - 20);
  const yv = (bps: number) => 20 + (1 - bps / 10_000) * (H - 60);
  const pts: string[] = [];
  for (let y = from; y <= to; y++) pts.push(`${x(y).toFixed(1)},${yv(glide.equityBps(year, y)).toFixed(1)}`);
  const area = `${x(from)},${yv(0)} ${pts.join(" ")} ${x(to)},${yv(0)}`;
  const mid = Math.round((from + to) / 2);
  const startEq = Math.round(glide.equityBps(year, from) / 100);

  return (
    <section className="card flex min-w-0 flex-col gap-3 p-5 sm:p-7">
      <h2 className="m-0 text-base font-semibold text-bright">Your glide path</h2>
      <p className="m-0 text-sm leading-relaxed text-muted">
        Far from retirement, mostly stocks. It gets safer every year, so a crash at 64 hurts less.
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Stocks go from ${startEq}% today to ${glide.end / 100}% in ${year}`} className="h-auto w-full">
        <rect x={x(from)} y={yv(10_000)} width={x(to) - x(from)} height={yv(0) - yv(10_000)} fill="#3A2E63" opacity="0.55" />
        <polygon points={area} fill="#FF4FA0" opacity="0.85" />
        <line x1={x(from)} y1={yv(0)} x2={x(to)} y2={yv(0)} stroke="#8A83A6" />
        <text x={x(from)} y={H - 16} fill="#BDB6D6" fontFamily="JetBrains Mono" fontSize="14">{from}</text>
        {to - from > 8 && (
          <text x={x(mid)} y={H - 16} fill="#BDB6D6" fontFamily="JetBrains Mono" fontSize="14" textAnchor="middle">{mid}</text>
        )}
        <text x={x(to)} y={H - 16} fill="#BDB6D6" fontFamily="JetBrains Mono" fontSize="14" textAnchor="end">{to}</text>
        <text x={x(from) + 8} y={yv(glide.equityBps(year, from)) + 30} fill="#100C24" fontFamily="Inter" fontSize="14" fontWeight="600">
          {startEq}% stocks
        </text>
        <text x={x(to) - 8} y={yv(glide.end) + 22} fill="#100C24" fontFamily="Inter" fontSize="14" fontWeight="600" textAnchor="end">
          {glide.end / 100}% stocks
        </text>
        <text x={x(to) - 8} y={yv(10_000) + 20} fill="#EDE9F7" fontFamily="Inter" fontSize="14" textAnchor="end">
          {100 - glide.end / 100}% cash
        </text>
      </svg>
      <div className="flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-pink" />
          Stocks: {glide.spyShare / 100}% S&amp;P 500, {100 - glide.spyShare / 100}% Nasdaq
        </span>
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-cash" />
          Cash (USDC)
        </span>
      </div>
    </section>
  );
}

function Row({ a, b }: { a: string; b: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted">{a}</span>
      <span className="text-right text-bright">{b}</span>
    </div>
  );
}
