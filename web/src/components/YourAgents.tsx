import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { isAddress, type Address } from "viem";
import { usePublicClient, useWriteContract } from "wagmi";

import { pensionHookAbi } from "../abis/pensionHookAbi";
import { AgentToPiggy } from "./Piggy";
import { chain, deployment, short, txUrl } from "../lib/deployment";
import { useMandates, type Mandate } from "../lib/indexer";
import { timeAgo, useMoney } from "../lib/money";

const E18 = 10n ** 18n;

type BotTrade = { bot: string; hash: string; eur: number; bps: number; vintage: number };

/**
 * "Your agents": mandates. Allow an agent once; every swap it makes for you also saves into your pension,
 * within your limits. The hook checks the limits on every swap; you can revoke at any time.
 */
export function YourAgents({ owner, vintage, onSaved }: { owner: Address; vintage: number; onSaved: () => void }) {
  const money = useMoney();
  const qc = useQueryClient();
  const publicClient = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const mandates = useMandates(owner);
  const bot = useQuery({
    queryKey: ["demo-bot"],
    queryFn: async () => ((await (await fetch("/api/demo-trader")).json()) as { bot?: string }).bot ?? null,
    staleTime: Infinity,
  });

  const [open, setOpen] = useState(false);
  const [agent, setAgent] = useState("");
  const [pct, setPct] = useState(2);
  const [daily, setDaily] = useState(2000);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trade, setTrade] = useState<BotTrade | null>(null);

  const isBot = (a: string) => !!bot.data && a.toLowerCase() === bot.data.toLowerCase();
  const active = (mandates.data?.mandates ?? []).filter((m) => m.active && Number(m.expiry) > Date.now() / 1000);
  const agentAddr = agent || bot.data || "";

  async function write(label: string, fn: () => Promise<`0x${string}`>) {
    setBusy(label);
    setError(null);
    try {
      const hash = await fn();
      await publicClient!.waitForTransactionReceipt({ hash });
      await qc.invalidateQueries({ queryKey: ["mandates"] });
      return true;
    } catch (e) {
      setError((e as { shortMessage?: string }).shortMessage ?? (e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function allow() {
    if (!isAddress(agentAddr)) return setError("Enter the agent's wallet address.");
    const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86_400);
    const ok = await write("allow", () =>
      writeContractAsync({
        abi: pensionHookAbi,
        address: deployment.pensionHook,
        functionName: "setMandate",
        args: [agentAddr as Address, pct * 100, vintage, BigInt(daily) * E18, expiry],
        chainId: chain.id,
      }),
    );
    if (ok) setOpen(false);
  }

  const revoke = (a: string) =>
    write(`revoke:${a}`, () =>
      writeContractAsync({ abi: pensionHookAbi, address: deployment.pensionHook, functionName: "revokeMandate", args: [a as Address], chainId: chain.id }),
    );

  async function botTrade() {
    setBusy("bot");
    setError(null);
    setTrade(null);
    try {
      const r = await fetch("/api/demo-trader", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner, eur: 1000 }),
      });
      const data = (await r.json()) as BotTrade & { error?: string };
      if (!r.ok) throw new Error(data.error ?? "The bot could not trade.");
      setTrade(data);
      await qc.invalidateQueries();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7 md:col-start-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-base font-semibold text-bright">Your agents</h2>
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="pill border border-white/20 px-4 py-2 text-sm font-semibold text-bright">
            + Allow an agent
          </button>
        )}
      </div>
      <p className="m-0 text-sm leading-relaxed text-muted">
        Let a trading agent save for you: every swap it makes also puts a little into your pension, within your limits. It uses its
        own money and can't touch your wallet or your fund.
      </p>

      {open && (
        <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-white/10 bg-white/[.03] p-4">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
            Agent wallet
            <input
              value={agentAddr}
              onChange={(e) => setAgent(e.target.value.trim())}
              placeholder="0x…"
              className="min-w-0 rounded-lg border border-white/15 bg-ink-2 px-3 py-2 font-mono text-sm text-bright"
            />
            <span className="text-xs text-dim">
              Any agent can be allowed: it saves for you whenever it trades. On this demo, the demo trading bot
              {bot.data ? ` (${short(bot.data)}, prefilled)` : ""} trades when you press its button.
            </span>
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
              Save up to
              <select value={pct} onChange={(e) => setPct(Number(e.target.value))} className="rounded-lg border border-white/15 bg-ink-2 px-3 py-2 text-bright">
                {[1, 2, 3, 4, 5].map((p) => (
                  <option key={p} value={p}>
                    {p}% of each swap
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
              Swaps per day, max
              <select value={daily} onChange={(e) => setDaily(Number(e.target.value))} className="rounded-lg border border-white/15 bg-ink-2 px-3 py-2 text-bright">
                {[500, 2000, 10_000].map((v) => (
                  <option key={v} value={v}>
                    ${v.toLocaleString("en-US")}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
              For
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-white/15 bg-ink-2 px-3 py-2 text-bright">
                {[7, 30, 90].map((v) => (
                  <option key={v} value={v}>
                    {v} days
                  </option>
                ))}
              </select>
            </label>
          </div>
          <span className="text-xs text-dim">Into your Fund {vintage} only. You can revoke it any time.</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== null} onClick={allow} className="pill bg-pink px-5 py-2.5 text-sm font-semibold text-ink disabled:opacity-50">
              {busy === "allow" ? "Confirm in your wallet…" : "Allow this agent"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="pill border border-white/20 px-4 py-2.5 text-sm text-muted">
              Cancel
            </button>
          </div>
        </div>
      )}

      {active.length === 0 && !open && mandates.isSuccess && <span className="text-sm text-dim">No agents yet.</span>}
      {active.map((m) => (
        <AgentRow
          key={m.agent}
          m={m}
          label={isBot(m.agent) ? "Demo trading bot" : short(m.agent)}
          money={money}
          busy={busy}
          onRevoke={() => revoke(m.agent)}
          onTrade={isBot(m.agent) ? botTrade : undefined}
        />
      ))}

      {trade && (
        <div key={trade.hash} className="flex min-w-0 flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[.03] px-4 py-3">
          <AgentToPiggy />
          <span className="min-w-0 text-sm text-text">
            Saved <b className="text-pink">{trade.bps / 100}%</b> for you into Fund {trade.vintage} · the bot swapped €
            {trade.eur.toLocaleString("en-US")} with its own money ·{" "}
            <a href={txUrl(trade.hash)} target="_blank" rel="noreferrer">
              tx ↗
            </a>
          </span>
        </div>
      )}
      {error && <span className="text-sm text-bad">{error}</span>}
    </section>
  );
}

function AgentRow({
  m,
  label,
  money,
  busy,
  onRevoke,
  onTrade,
}: {
  m: Mandate;
  label: string;
  money: ReturnType<typeof useMoney>;
  busy: string | null;
  onRevoke: () => void;
  onTrade?: () => void;
}) {
  const until = new Date(Number(m.expiry) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-white/[.08] pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold text-bright">{label}</span>
        <span className="text-xs text-dim">
          {m.saves} {m.saves === 1 ? "saving" : "savings"} · {money(m.volumeUsd)} traded{m.lastSaveAt ? ` · last ${timeAgo(m.lastSaveAt)}` : ""}
        </span>
      </div>
      {onTrade && (
        <span className="text-[13px] text-text">
          Strategy: DCA, €250 → $ every 10 minutes, on its own. Each trade saves for you until your daily limit.
        </span>
      )}
      <span className="text-[13px] text-muted">
        Up to {m.maxBps / 100}% of each swap · Fund {m.vintage} · {money(m.dailyVolumeUsd)} a day · until {until}
      </span>
      <div className="flex flex-wrap gap-2">
        {onTrade && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={onTrade}
            className="pill border border-dashed border-warn/60 bg-warn/10 px-4 py-2 font-mono text-sm font-semibold text-warn disabled:opacity-50"
          >
            {busy === "bot" ? "The bot is trading…" : "Demo: let the bot trade €1,000"}
          </button>
        )}
        <button
          type="button"
          disabled={busy !== null}
          onClick={onRevoke}
          className="pill border border-white/20 px-4 py-2 text-sm text-muted disabled:opacity-50"
        >
          {busy === `revoke:${m.agent}` ? "Revoking…" : "Revoke"}
        </button>
      </div>
    </div>
  );
}

/**
 * My pension, under the balance: what your agents saved for you while you were away (counted from the indexer,
 * compared with what this browser saw last time). Shows once per new batch.
 */
export function AgentSavedSince({ owner }: { owner: Address }) {
  const money = useMoney();
  const mandates = useMandates(owner);
  const [news, setNews] = useState<{ saves: number; approxUsd: bigint } | null>(null);
  const rows = mandates.data?.mandates;
  const ready = !!rows;
  useEffect(() => {
    if (!rows) return;
    const key = `agentSaves:${owner.toLowerCase()}`;
    let seen: Record<string, { saves: number; volume: string }> = {};
    try {
      seen = JSON.parse(localStorage.getItem(key) ?? "{}");
    } catch {
      /* first visit or storage unavailable */
    }
    let saves = 0;
    let approxUsd = 0n;
    const next: typeof seen = {};
    for (const m of rows) {
      const before = seen[m.agent] ?? { saves: m.saves, volume: m.volumeUsd }; // first visit: nothing is "new"
      if (m.saves > before.saves) {
        saves += m.saves - before.saves;
        approxUsd += ((BigInt(m.volumeUsd) - BigInt(before.volume)) * BigInt(Math.min(m.maxBps, 200))) / 10_000n;
      }
      next[m.agent] = { saves: m.saves, volume: m.volumeUsd };
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    if (saves > 0) setNews({ saves, approxUsd });
    // once per page visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, owner]);
  if (!news) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-2xl border border-pink/35 bg-pink/[.07] px-4 py-3 md:col-start-1">
      <AgentToPiggy />
      <span className="min-w-0 text-sm text-text">
        While you were away, your agent saved about <b className="text-pink">{money(news.approxUsd)}</b> for you ({news.saves}{" "}
        {news.saves === 1 ? "saving" : "savings"}).
      </span>
    </div>
  );
}
