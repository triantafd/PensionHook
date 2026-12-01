import { useReadContracts } from "wagmi";

import { pensionVaultAbi } from "../abis/pensionVaultAbi";
import { addressUrl, chain, deployment, short } from "../lib/deployment";
import { useMyFund } from "../lib/fund";
import { useGlide } from "../lib/glide";
import { useFunds, useLp, useTotals } from "../lib/indexer";
import { useMoney } from "../lib/money";

export function Fund() {
  const money = useMoney();
  const totals = useTotals();
  const funds = useFunds();
  const lp = useLp();
  const glide = useGlide();
  const mine = useMyFund();

  const rows = funds.data?.funds ?? [];
  const values = useReadContracts({
    allowFailure: true,
    contracts: rows.map(
      (f) => ({ abi: pensionVaultAbi, address: deployment.pensionVault, functionName: "vintageValue", args: [f.vintage], chainId: chain.id }) as const,
    ),
    query: { enabled: rows.length > 0, refetchInterval: 15_000 },
  });
  const valueOf = (i: number) => values.data?.[i]?.result as bigint | undefined;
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

      <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7">
        <h2 className="m-0 font-display text-2xl text-bright">Funds by retirement year</h2>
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
                  <th className="w-[34%] px-2 py-2.5 font-medium">Stocks / cash now</th>
                  <th className="px-2 py-2.5 font-medium">In target year</th>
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
                        <MixBar eqBps={eq} spyShare={glide.spyShare} />
                        <span className="font-mono text-xs text-dim">
                          {Math.round(eq / 100)} / {100 - Math.round(eq / 100)}
                        </span>
                      </td>
                      <td className="px-2 py-3.5 font-mono text-muted">
                        {Math.round(glide.end / 100)} / {100 - Math.round(glide.end / 100)}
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
                <MixBar eqBps={eq} spyShare={glide.spyShare} />
                <span className="text-xs text-dim">
                  {Math.round(eq / 100)}% stocks now · {Math.round(glide.end / 100)}% in {f.vintage}
                </span>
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
          <span>Mix shown is each fund's target today, from the glide path.</span>
        </div>
      </section>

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
