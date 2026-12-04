import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { isAddress, type Address } from "viem";
import { usePublicClient, useReadContracts, useWriteContract } from "wagmi";

import { pensionHookAbi } from "../abis/pensionHookAbi";
import { demoClockAbi } from "../abis/demoClockAbi";
import { AgentToPiggy } from "./Piggy";
import { chain, deployment, short, txUrl } from "../lib/deployment";
import { useMandates, type Mandate } from "../lib/indexer";
import { timeAgo, useMoney } from "../lib/money";

const E18 = 10n ** 18n;

type BotTrade = {
  bot: string;
  hash: string;
  eur: number;
  direction: "eur_to_usd" | "usd_to_eur";
  bps: number;
  mandateBps: number;
  vintage: number;
  saved: boolean;
  skipReason: number | null;
  before?: Snapshot;
  after?: Snapshot;
};
type Snapshot = { pensionUsd: string; botEur: string; botUsd: string };
type Plan = {
  direction: "eur_to_usd" | "usd_to_eur";
  amount: number;
  saveBps: number;
  reason: string;
};

/**
 * "Your agents": mandates. Allow an agent once; every swap it makes for you also saves into your pension,
 * within your limits. The hook checks the limits on every swap; you can revoke at any time.
 */
export function YourAgents({
  owner,
  vintage,
  onSaved,
}: {
  owner: Address;
  vintage: number;
  onSaved: () => void;
}) {
  const money = useMoney();
  const qc = useQueryClient();
  const publicClient = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const mandates = useMandates(owner);
  const bot = useQuery({
    queryKey: ["demo-bot"],
    queryFn: async () =>
      ((await (await fetch("/api/demo-trader")).json()) as { bot?: string })
        .bot ?? null,
    staleTime: Infinity,
  });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // agent address being edited
  const [agent, setAgent] = useState("");
  const [pct, setPct] = useState(2);
  const [daily, setDaily] = useState(2000);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trade, setTrade] = useState<BotTrade | null>(null);
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<{
    plan: Plan;
    mandateBps: number;
    vintage: number;
  } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  // After a confirmed allow / edit / revoke, the indexer takes a few seconds to show it: keep a placeholder until it does.
  const [pending, setPending] = useState<{
    kind: "add" | "edit" | "remove";
    agent: string;
    snap: string;
    at: number;
  } | null>(null);
  const snapNow = JSON.stringify(mandates.data?.mandates ?? []);
  useEffect(() => {
    if (
      pending &&
      (snapNow !== pending.snap || Date.now() - pending.at > 30_000)
    )
      setPending(null);
  }, [snapNow, pending]);
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(
      () => qc.invalidateQueries({ queryKey: ["mandates"] }),
      2_000,
    );
    return () => clearInterval(t);
  }, [pending, qc]);

  const isBot = (a: string) =>
    !!bot.data && a.toLowerCase() === bot.data.toLowerCase();
  const active = (mandates.data?.mandates ?? []).filter(
    (m) => m.active && Number(m.expiry) > Date.now() / 1000,
  );
  const agentAddr = editing ?? (agent || bot.data || "");
  const dailyOptions = [500, 2000, 10_000];

  function startEdit(m: Mandate) {
    setEditing(m.agent);
    setPct(Math.max(1, Math.round(m.maxBps / 100)));
    const d = Number(BigInt(m.dailyVolumeUsd) / E18);
    setDaily(
      dailyOptions.includes(d)
        ? d
        : dailyOptions.reduce((a, b) =>
            Math.abs(b - d) < Math.abs(a - d) ? b : a,
          ),
    );
    const daysLeft = Math.max(
      1,
      Math.round((Number(m.expiry) - Date.now() / 1000) / 86_400),
    );
    setDays(
      [7, 30, 90].reduce((a, b) =>
        Math.abs(b - daysLeft) < Math.abs(a - daysLeft) ? b : a,
      ),
    );
    setOpen(true);
  }

  async function write(label: string, fn: () => Promise<`0x${string}`>) {
    setBusy(label);
    setError(null);
    try {
      const hash = await fn();
      await publicClient!.waitForTransactionReceipt({ hash });
      await qc.invalidateQueries({ queryKey: ["mandates"] });
      return true;
    } catch (e) {
      setError(
        (e as { shortMessage?: string }).shortMessage ?? (e as Error).message,
      );
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function allow() {
    if (!isAddress(agentAddr))
      return setError("Enter the agent's wallet address.");
    const snap = snapNow;
    const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86_400);
    const ok = await write("allow", () =>
      writeContractAsync({
        abi: pensionHookAbi,
        address: deployment.pensionHook,
        functionName: "setMandate",
        args: [
          agentAddr as Address,
          pct * 100,
          vintage,
          BigInt(daily) * E18,
          expiry,
        ],
        chainId: chain.id,
      }),
    );
    if (ok) {
      setPending({
        kind: editing ? "edit" : "add",
        agent: agentAddr,
        snap,
        at: Date.now(),
      });
      setOpen(false);
      setEditing(null);
      setTrade(null);
      setPlan(null);
    }
  }

  const revoke = async (a: string) => {
    const snap = snapNow;
    const ok = await write(`revoke:${a}`, () =>
      writeContractAsync({
        abi: pensionHookAbi,
        address: deployment.pensionHook,
        functionName: "revokeMandate",
        args: [a as Address],
        chainId: chain.id,
      }),
    );
    // The last trade's result and any pending plan belonged to the old mandate.
    if (ok) {
      setPending({ kind: "remove", agent: a, snap, at: Date.now() });
      setTrade(null);
      setPlan(null);
    }
  };

  async function ask() {
    setBusy("ask");
    setError(null);
    setPlan(null);
    setTrade(null);
    try {
      const r = await fetch("/api/agent-ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner, text }),
      });
      const data = (await r.json()) as {
        plan: Plan;
        mandateBps: number;
        vintage: number;
        left: number;
        error?: string;
      };
      if (!r.ok) throw new Error(data.error ?? "The agent could not answer.");
      setPlan(data);
      setLeft(data.left);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function botTrade(p?: Plan) {
    setBusy("bot");
    setError(null);
    setTrade(null);
    try {
      const r = await fetch("/api/demo-trader", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          p
            ? { owner, eur: p.amount, direction: p.direction, bps: p.saveBps }
            : { owner, eur: 1000 },
        ),
      });
      const data = (await r.json()) as BotTrade & { error?: string };
      if (!r.ok) throw new Error(data.error ?? "The bot could not trade.");
      setTrade(data);
      setPlan(null);
      await qc.invalidateQueries();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card order-6 flex min-w-0 flex-col gap-4 p-5 sm:p-7 md:order-none">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-base font-semibold text-bright">Your agents</h2>
        {!open && (
          <button
            type="button"
            onClick={() => (setEditing(null), setOpen(true))}
            className="pill border border-white/20 px-4 py-2 text-sm font-semibold text-bright"
          >
            + Allow an agent
          </button>
        )}
      </div>
      <p className="m-0 text-sm leading-relaxed text-muted">
        Let a trading agent save for you: every swap it makes also puts a little
        into your pension, within your limits. It uses its own money and can't
        touch your wallet or your fund.
      </p>

      {open && (
        <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-white/10 bg-white/[.03] p-4">
          <span className="text-sm font-semibold text-bright">
            {editing
              ? `Edit limits · ${isBot(editing) ? "Demo trading bot" : short(editing)}`
              : "Allow an agent"}
          </span>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
            Agent wallet
            <input
              value={agentAddr}
              readOnly={!!editing}
              onChange={(e) => setAgent(e.target.value.trim())}
              placeholder="0x…"
              className="min-w-0 rounded-lg border border-white/15 bg-ink-2 px-3 py-2 font-mono text-sm text-bright"
            />
            <span className="text-xs text-dim">
              Any agent can be allowed: it saves for you whenever it trades. On
              this demo, the demo trading bot
              {bot.data ? ` (${short(bot.data)}, prefilled)` : ""} trades when
              you press its button.
            </span>
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
              Save up to
              <select
                value={pct}
                onChange={(e) => setPct(Number(e.target.value))}
                className="rounded-lg border border-white/15 bg-ink-2 px-3 py-2 text-bright"
              >
                {[1, 2, 3, 4, 5].map((p) => (
                  <option key={p} value={p}>
                    {p}% of each swap
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
              Swaps per day, max
              <select
                value={daily}
                onChange={(e) => setDaily(Number(e.target.value))}
                className="rounded-lg border border-white/15 bg-ink-2 px-3 py-2 text-bright"
              >
                {dailyOptions.map((v) => (
                  <option key={v} value={v}>
                    ${v.toLocaleString("en-US")}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm text-muted">
              For
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="rounded-lg border border-white/15 bg-ink-2 px-3 py-2 text-bright"
              >
                {[7, 30, 90].map((v) => (
                  <option key={v} value={v}>
                    {v} days
                  </option>
                ))}
              </select>
            </label>
          </div>
          {isBot(agentAddr) && (
            <div className="flex flex-col gap-1 rounded-lg border border-white/10 bg-ink-2/60 px-3 py-2.5 text-[13px] text-muted">
              <span className="font-semibold text-bright">
                What this agent will do
              </span>
              <span>
                It trades{" "}
                <b className="text-bright">€250 → $ every 10 minutes</b>, with
                its own money (DCA). Each trade saves {pct}% for you, up to $
                {daily.toLocaleString("en-US")} of trades a day: at most about{" "}
                <b className="text-pink">
                  {money(
                    (BigInt(Math.min(daily, 38_880)) * E18 * BigInt(pct)) /
                      100n,
                  )}
                </b>{" "}
                into your pension a day.
              </span>
              <span className="text-dim">
                Your own wallet is never used. Pressing its demo button or
                asking it in words adds trades.
              </span>
            </div>
          )}
          <span className="text-xs text-dim">
            Into your Fund {vintage} only. You can revoke it any time.
            {editing
              ? " Saving new limits restarts today's count from zero."
              : ""}
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={allow}
              className="pill bg-pink px-5 py-2.5 text-sm font-semibold text-ink disabled:opacity-50"
            >
              {busy === "allow"
                ? "Confirm in your wallet…"
                : editing
                  ? "Save changes"
                  : "Allow this agent"}
            </button>
            <button
              type="button"
              onClick={() => (setOpen(false), setEditing(null))}
              className="pill border border-white/20 px-4 py-2.5 text-sm text-muted"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {pending && pending.kind !== "remove" && (
        <div
          aria-live="polite"
          className="flex animate-pulse flex-col gap-2 border-t border-white/[.08] pt-3"
        >
          <span className="text-sm text-muted">
            {pending.kind === "add"
              ? "Adding your agent…"
              : "Saving the new limits…"}{" "}
            confirmed on-chain, updating
          </span>
          <span className="h-3 w-2/3 rounded bg-white/10" />
          <span className="h-3 w-1/2 rounded bg-white/10" />
          <span className="h-8 w-56 rounded-full bg-white/10" />
        </div>
      )}
      {active.length === 0 && !open && !pending && mandates.isSuccess && (
        <span className="text-sm text-dim">No agents yet.</span>
      )}
      {mandates.isLoading && (
        <div className="flex animate-pulse flex-col gap-2 border-t border-white/[.08] pt-3">
          <span className="h-3 w-1/3 rounded bg-white/10" />
          <span className="h-3 w-2/3 rounded bg-white/10" />
        </div>
      )}
      {active
        .filter(
          (m) =>
            !(
              pending?.kind === "edit" &&
              pending.agent.toLowerCase() === m.agent.toLowerCase()
            ),
        )
        .map((m) =>
          pending?.kind === "remove" &&
          pending.agent.toLowerCase() === m.agent.toLowerCase() ? (
            <div
              key={m.agent}
              aria-live="polite"
              className="flex animate-pulse flex-col gap-2 border-t border-white/[.08] pt-3 opacity-60"
            >
              <span className="text-sm text-muted">
                Removing {isBot(m.agent) ? "Demo trading bot" : short(m.agent)}…
                confirmed on-chain, updating
              </span>
              <span className="h-3 w-2/3 rounded bg-white/10" />
            </div>
          ) : (
            <AgentRow
              key={m.agent}
              m={m}
              owner={owner}
              label={isBot(m.agent) ? "Demo trading bot" : short(m.agent)}
              money={money}
              busy={busy}
              onRevoke={() => revoke(m.agent)}
              onEdit={() => startEdit(m)}
              onTrade={isBot(m.agent) ? () => botTrade() : undefined}
            />
          ),
        )}

      {active.some((m) => isBot(m.agent)) &&
        !(pending?.kind === "remove" && isBot(pending.agent)) && (
          <div className="flex min-w-0 flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[.03] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-bright">
                Tell your agent
              </span>
              <span className="text-xs text-dim">
                AI ·{" "}
                {left === null
                  ? "20 requests a day for everyone"
                  : `${left} AI requests left today`}
              </span>
            </div>
            <input
              value={text}
              maxLength={200}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) =>
                e.key === "Enter" && text.trim() && busy === null && ask()
              }
              placeholder="e.g. change €800 to dollars for my trip to New York"
              className="min-w-0 rounded-xl border border-white/15 bg-ink-2 px-3 py-2.5 text-[15px] text-bright"
            />
            <div className="flex flex-wrap gap-2">
              {[
                "Change €800 to dollars for my trip to New York",
                "Buy $300 of euros",
                "Save 5% of this one: €500 to dollars",
              ].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setText(c)}
                  className="pill border border-white/15 px-3 py-1.5 text-xs text-muted hover:text-bright"
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy !== null || !text.trim()}
                onClick={ask}
                className="pill bg-pink px-5 py-2.5 text-sm font-semibold text-ink disabled:opacity-50"
              >
                {busy === "ask" ? "Thinking…" : "Ask the agent"}
              </button>
              <span className="text-xs text-dim">
                It proposes one trade; nothing happens until you press Run.
              </span>
            </div>

            {plan && (
              <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-white/10 bg-ink-2/60 p-3.5 text-sm">
                <span className="font-semibold text-bright">
                  The agent's plan
                </span>
                <div className="flex justify-between gap-3">
                  <span className="text-dim">Swap</span>
                  <span className="font-mono text-bright">
                    {plan.plan.direction === "eur_to_usd"
                      ? `€${plan.plan.amount.toLocaleString("en-US")} → $`
                      : `$${plan.plan.amount.toLocaleString("en-US")} → €`}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-dim">Saves for you</span>
                  <span
                    className={`font-mono ${plan.plan.saveBps > plan.mandateBps ? "text-warn" : "text-bright"}`}
                  >
                    {plan.plan.saveBps / 100}% → Fund {plan.vintage}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-dim">Paid by</span>
                  <span className="text-bright">the bot's own money</span>
                </div>
                {plan.plan.reason && (
                  <span className="text-[13px] text-muted">
                    "{plan.plan.reason}"
                  </span>
                )}
                {plan.plan.saveBps > plan.mandateBps && (
                  <span className="text-[13px] text-warn">
                    Your mandate allows {plan.mandateBps / 100}%. The agent will
                    try; the contract decides.
                  </span>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => botTrade(plan.plan)}
                    className="pill bg-pink px-5 py-2 text-sm font-semibold text-ink disabled:opacity-50"
                  >
                    {busy === "bot" ? "The bot is trading…" : "Run it"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlan(null)}
                    className="pill border border-white/20 px-4 py-2 text-sm text-muted"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      {trade && trade.saved && (
        <div
          key={trade.hash}
          className="flex min-w-0 flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[.03] px-4 py-3"
        >
          <AgentToPiggy />
          <span className="min-w-0 text-sm text-text">
            Saved <b className="text-pink">{trade.bps / 100}%</b> for you into
            Fund {trade.vintage} · the bot swapped{" "}
            {trade.direction === "eur_to_usd" ? "€" : "$"}
            {trade.eur.toLocaleString("en-US")} with its own money ·{" "}
            <a href={txUrl(trade.hash)} target="_blank" rel="noreferrer">
              tx ↗
            </a>
          </span>
          <BeforeAfter t={trade} money={money} />
        </div>
      )}
      {trade && !trade.saved && (
        <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-warn/40 bg-warn/[.06] px-4 py-3 text-sm">
          <span className="text-good">
            ✓ Swap done: the bot changed{" "}
            {trade.direction === "eur_to_usd" ? "€" : "$"}
            {trade.eur.toLocaleString("en-US")} with its own money
          </span>
          <span className="text-bad">
            ✗ Saving refused on-chain
            {trade.skipReason === 7
              ? trade.bps > trade.mandateBps
                ? `: ${trade.bps / 100}% is over your mandate's ${trade.mandateBps / 100}%`
                : ": this agent has reached your daily limit (it resets tomorrow)"
              : ""}{" "}
            ·{" "}
            <a href={txUrl(trade.hash)} target="_blank" rel="noreferrer">
              tx ↗
            </a>
          </span>
          <span className="text-muted">
            Nothing reached your pension from this one. Your limits held, even
            against your own agent.
          </span>
          <BeforeAfter t={trade} money={money} />
        </div>
      )}
      {error && <span className="text-sm text-bad">{error}</span>}
    </section>
  );
}

function AgentRow({
  m,
  owner,
  label,
  money,
  busy,
  onRevoke,
  onEdit,
  onTrade,
}: {
  m: Mandate;
  owner: Address;
  label: string;
  money: ReturnType<typeof useMoney>;
  busy: string | null;
  onRevoke: () => void;
  onEdit: () => void;
  onTrade?: () => void;
}) {
  const until = new Date(Number(m.expiry) * 1000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
  // Today's use of the daily limit, as the hook counts it (per demo-clock day).
  const live = useReadContracts({
    allowFailure: true,
    contracts: [
      {
        abi: pensionHookAbi,
        address: deployment.pensionHook,
        functionName: "mandates",
        args: [owner, m.agent as Address],
        chainId: chain.id,
      },
      {
        abi: demoClockAbi,
        address: deployment.demoClock,
        functionName: "time",
        chainId: chain.id,
      },
    ],
    query: { refetchInterval: 10_000 },
  });
  const md = live.data?.[0]?.result as
    readonly [number, number, bigint, bigint, number, bigint] | undefined;
  const now = live.data?.[1]?.result as bigint | undefined;
  const usedToday =
    md && now !== undefined && BigInt(md[4]) === now / 86_400n ? md[5] : 0n;
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-white/[.08] pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold text-bright">{label}</span>
        <span className="text-xs text-dim">
          {m.saves} {m.saves === 1 ? "saving" : "savings"} ·{" "}
          {money(m.volumeUsd)} traded
          {m.lastSaveAt ? ` · last ${timeAgo(m.lastSaveAt)}` : ""}
        </span>
      </div>
      {onTrade && (
        <span className="text-[13px] text-text">
          Strategy: DCA, €250 → $ every 10 minutes, on its own. Each trade saves
          for you until your daily limit.
        </span>
      )}
      <span className="text-[13px] text-muted">
        Up to {m.maxBps / 100}% of each swap · Fund {m.vintage} ·{" "}
        {money(m.dailyVolumeUsd)} a day · until {until}
      </span>
      {md && (
        <span
          className={`text-[13px] ${usedToday >= (BigInt(m.dailyVolumeUsd) * 95n) / 100n ? "text-warn" : "text-dim"}`}
        >
          Today: {money(usedToday)} of {money(m.dailyVolumeUsd)} used
          {usedToday >= (BigInt(m.dailyVolumeUsd) * 95n) / 100n
            ? " · savings pause until tomorrow"
            : ""}
        </span>
      )}
      <div className="flex flex-wrap gap-2">
        {onTrade && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={onTrade}
            className="pill border border-dashed border-warn/60 bg-warn/10 px-4 py-2 font-mono text-sm font-semibold text-warn disabled:opacity-50"
          >
            {busy === "bot"
              ? "The bot is trading…"
              : "Demo: let the bot trade €1,000"}
          </button>
        )}
        <button
          type="button"
          disabled={busy !== null}
          onClick={onEdit}
          className="pill border border-white/20 px-4 py-2 text-sm text-bright disabled:opacity-50"
        >
          Edit limits
        </button>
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
  const [news, setNews] = useState<{ saves: number; approxUsd: bigint } | null>(
    null,
  );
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
        approxUsd +=
          ((BigInt(m.volumeUsd) - BigInt(before.volume)) *
            BigInt(Math.min(m.maxBps, 200))) /
          10_000n;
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
    <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-2xl border border-pink/35 bg-pink/[.07] px-4 py-3 order-2 md:order-none">
      <AgentToPiggy />
      <span className="min-w-0 text-sm text-text">
        While you were away, your agent saved about{" "}
        <b className="text-pink">{money(news.approxUsd)}</b> for you (
        {news.saves} {news.saves === 1 ? "saving" : "savings"}).
      </span>
    </div>
  );
}

const tok = (raw: string) =>
  (Number(BigInt(raw) / 10_000n) / 100).toLocaleString("en-US", {
    maximumFractionDigits: 2,
  });

/** Before → after: your pension, the bot's own € and $, and your wallet (unchanged: the bot paid). */
function BeforeAfter({
  t,
  money,
}: {
  t: BotTrade;
  money: ReturnType<typeof useMoney>;
}) {
  if (!t.before || !t.after) return null;
  const diff = BigInt(t.after.pensionUsd) - BigInt(t.before.pensionUsd);
  return (
    <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t border-white/10 pt-2.5 text-[13px]">
      <span className="text-dim">Your pension (Fund {t.vintage})</span>
      <span className="text-right font-mono text-bright">
        {money(t.before.pensionUsd)} → {money(t.after.pensionUsd)}{" "}
        <span className={diff > 0n ? "text-pink" : "text-dim"}>
          {diff > 0n ? money(diff, { sign: true }) : "unchanged"}
        </span>
      </span>
      <span className="text-dim">The bot's wallet</span>
      <span className="text-right font-mono text-muted">
        €{tok(t.before.botEur)} → €{tok(t.after.botEur)} · $
        {tok(t.before.botUsd)} → ${tok(t.after.botUsd)}
      </span>
      <span className="text-dim">Your wallet</span>
      <span className="text-right text-muted">unchanged: the bot paid</span>
    </div>
  );
}
