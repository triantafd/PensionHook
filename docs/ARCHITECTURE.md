# How SwapToRetire works

A short tour of the system: what each part does in plain words, then where it is in the code. Diagrams render on
GitHub. Line links point to commit `9d8441c`.

1. [The big picture](#1-the-big-picture)
2. [A saving swap, step by step](#2-a-saving-swap-step-by-step)
3. [The pension vault](#3-the-pension-vault)
4. [The fund manager agent](#4-the-fund-manager-agent)
5. [Mandates: your agent saves for you](#5-mandates-your-agent-saves-for-you)
6. [Tell your agent (the LLM)](#6-tell-your-agent-the-llm)
7. [Where things run, and the keys](#7-where-things-run-and-the-keys)
8. [Testnet stand-ins](#8-testnet-stand-ins)

---

## 1. The big picture

```mermaid
flowchart LR
  U[User wallet] -->|swap + signed Save intent| PM[Uniswap v4 PoolManager]
  PM <-->|beforeSwap / afterSwap| HK[PensionHook]
  HK -->|nested swaps| P2[ETF pools: USDC/mSPY, USDC/mQQQ]
  HK -->|deposit| VA[PensionVault: one fund per retirement year]
  GP[GlidePath] -.target mix.-> HK
  GP -.target mix.-> VA
  REG[MemberRegistry: mock KYC, cashback cap] -.-> HK
  FM[Fund manager agent] -->|rebalance| VA
  VA -->|swap| FR[FundRouter] --> PM
  BOT[Your agent / demo bot] -->|swap + intent signed by the agent| PM
  IDX[Ponder indexer] -.reads events.-> HK & VA & PM
  WEB[Website] -.reads.-> IDX & VA
```

- **Four pools** use the same PoolManager: two where people swap and the hook is attached (€ ↔ $, ETH ↔ $), and two
  "ETF" pools the hook buys from (USDC ↔ mSPY, USDC ↔ mQQQ).
- The **hook** turns a normal swap into a swap that also saves. The **vault** keeps the savings, one fund per
  retirement year ("Fund 2069"). The **glide path** says what mix each fund should hold this year.
- Two kinds of **agents** act around it: our **fund manager** (keeps funds on target) and **your agent** (saves
  for you when it trades, under a mandate). Both are limited by the contracts, not by their own code.

## 2. A saving swap, step by step

**In plain words.** Maria swaps €2,500 for dollars. With her swap she sends a small signed message: "save 2% for
me into Fund 2069". Before the pool swaps, the hook takes the 2% (€50) from her input. The pool swaps the rest at
the normal price. Right after, still in the same transaction, the hook changes the €50 to USDC and buys S&P 500 and
Nasdaq tokens with it, in the mix her fund should hold, and puts everything in the vault under her name. If she is a
verified member, part of the pool fee comes back to her pension as cashback.

```mermaid
sequenceDiagram
  participant M as Maria
  participant PM as PoolManager
  participant H as PensionHook
  participant E as ETF pools
  participant V as PensionVault
  M->>PM: swap €2,500 → $ (hookData = Save intent + signature)
  PM->>H: beforeSwap
  H->>H: check signature, nonce, deadline, limits
  H-->>PM: take €50 (+cashback) from the input (BeforeSwapDelta), member fee
  PM->>PM: swap the rest at the normal price
  PM->>H: afterSwap
  H->>PM: nested swap €50 → USDC (same € ↔ $ pool)
  H->>E: nested swaps USDC → mSPY, USDC → mQQQ (glide-path mix)
  H->>V: take tokens to the vault, deposit(Maria, 2069, …)
  PM-->>M: dollars
```

**In code.**

| Step | Where |
| --- | --- |
| Which callbacks the hook uses (before/after swap, and it may change the swap's amounts) | [`getHookPermissions` L181](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L181) |
| The Save intent: `user, contributionBps, vintage, deadline, nonce`, EIP-712 signed | [`SaveIntent` L78](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L78), [`hashSaveIntent` L263](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L263) |
| beforeSwap: no or bad hookData means a plain swap; never reverts the user's swap | [`_beforeSwap` L299](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L299), [`_validIntent` L363](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L363) |
| How much to take: the % (default per pool), cashback for members, the member fee | [`_save` L329](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L329), [`_cashback` L405](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L405) |
| The hook's "take": `toBeforeSwapDelta(taken, 0)` (the pool swaps `amountIn − taken`) | [`_beforeSwap` L319-L325](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L319-L325) |
| Data from beforeSwap to afterSwap in transient storage (`tstore`/`tload`) | [`_save` L356](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L356), [`_afterSwap` L431](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L431) |
| afterSwap: to USDC, then buy mSPY/mQQQ per the glide path, then deposit | [`_invest` L458](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L458), [`_toUsdc` L490](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L490), [`_buyEtf` L503](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L503) |
| The nested swaps: inside the same `unlock` (flash accounting), each checked against the oracle (max 1% worse); on failure it keeps cash instead of reverting | [`swapExactIn` L541](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L541), [`_minOut` L563](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L563) |

Why "kept as cash" sometimes appears: if a pool's price is more than 1% away from the oracle, buying would be a bad
deal, so the hook keeps that part as USDC (or €) in the fund. The fund manager invests it later (section 4).

## 3. The pension vault

**In plain words.** Each retirement year is its own fund. When money comes in, you get shares of that fund at
today's value (like a normal fund). The fund's value is its tokens valued at the oracle prices. You can withdraw any
time: before your year there is a 10% penalty, and unvested cashback stays behind; both stay with the other members.
Cashback unlocks 20% a year.

**In code.** [`deposit` L244](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionVault.sol#L244) · [`withdraw` L333](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionVault.sol#L333) ·
[`vintageValue` L231](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionVault.sol#L231) · [`breakdown` L508](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionVault.sol#L508) · glide path:
[`GlidePath.targetMix`](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/GlidePath.sol#L44) (90% stocks 45+ years away → 35% in the target year).

## 4. The fund manager agent

**In plain words.** A fund's target changes every year (it gets safer), and prices move, but what a fund already
holds doesn't move by itself. Every 10 minutes the fund manager looks at every fund. If one is more than 2% off its
target, or holds cash a saving left waiting, it sells what the fund has too much of and buys what it has too little
of, through the Uniswap pools. Big moves go in parts, each sized so the trade moves the pool less than 0.5%. If a
pool's price looks wrong, it waits. Every trade is written on-chain with a plain-English reason.

The important part: **the vault decides what the agent may do**, not the agent's code. Its key can only call
`rebalance()`, and the vault checks every call:

- only the manager, not paused, one trade per fund per cooldown (60 s in the demo);
- only an asset above its target → an asset below its target, and never more than the smaller gap (it can't push a
  fund past its target);
- the output must be at least the oracle value minus 1%;
- members' shares don't change; only the fund's mix does.

```mermaid
sequenceDiagram
  participant C as Schedule every 10 min, or Run it now
  participant A as Fund manager agent (TypeScript)
  participant V as PensionVault
  participant R as FundRouter
  participant PM as PoolManager
  C->>A: run
  A->>V: allocation(fund): what it holds, target, value
  A->>A: pick sell/buy, size by simulated impact, write the reason
  A->>V: rebalance(fund, sell, buy, amount, reason)
  V->>V: checks (manager, cooldown, overweight → underweight, max gap)
  V->>R: send `sell` tokens
  R->>PM: unlock: swap sell → USDC → buy (one or two pools)
  PM-->>V: `buy` tokens straight to the vault
  V->>V: output ≥ oracle − 1%, update holdings, emit Rebalanced(reason)
```

**In code.** Contract: [`rebalance` L427](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionVault.sol#L427), [`_checkDrift` L479](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionVault.sol#L479),
[`allocation` L397](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionVault.sol#L397), [`FundRouter.unlockCallback` L65](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/FundRouter.sol#L65).
Agent: [`web/api/_agent.ts`](https://github.com/triantafd/PensionHook/blob/9d8441c/web/api/_agent.ts) (one run: `runFund` L133). It runs from
[`web/scripts/agent.ts`](https://github.com/triantafd/PensionHook/blob/9d8441c/web/scripts/agent.ts) on the schedule, and from
[`web/api/fund-manager.ts`](https://github.com/triantafd/PensionHook/blob/9d8441c/web/api/fund-manager.ts) for the "Run it now" button. Tests:
[`Rebalance.t.sol`](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/test/Rebalance.t.sol).

It is rule-based on purpose: a pension fund's trades should be predictable and explainable.

## 5. Mandates: your agent saves for you

**In plain words.** You may already use a trading bot or an AI assistant. A mandate lets it save into your pension
whenever it trades, without you being there. You allow it once, with limits: at most X% of each swap, only into your
fund, at most $Y of trades a day, until a date. The agent trades with its own money; for each swap it signs the same
Save intent you would, but "for you". The hook accepts the agent's signature only if you gave it a live mandate, and
only within your limits; otherwise the swap still happens but nothing is saved. You can edit or revoke it any time.

```mermaid
sequenceDiagram
  participant You
  participant H as PensionHook
  participant B as Your agent (demo bot)
  participant PM as PoolManager
  You->>H: setMandate(agent, max 2%, Fund 2069, $2,000/day, 30 days)
  B->>PM: swap with its own €, hookData = Save intent for you, signed by the agent
  PM->>H: beforeSwap
  H->>H: not your signature → is it an agent with your live mandate?
  H->>H: within max %, your fund, today's volume? yes → save for you / no → SaveSkipped(7)
```

The demo bot has its own strategy (buy $ with €250 every 10 minutes) and a demo button for one €1,000 trade.

**In code.** [`Mandate` L111](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L111), [`setMandate` L233](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L233),
[`revokeMandate` L242](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L242), [`_mandateSigner` L393](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L393) (who signed),
[`_useMandate` L248](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/src/PensionHook.sol#L248) (limits, daily volume). The bot:
[`botTrade` and `botDca` in `web/api/_demo.ts`](https://github.com/triantafd/PensionHook/blob/9d8441c/web/api/_demo.ts#L171). Tests:
[`Mandates.t.sol`](https://github.com/triantafd/PensionHook/blob/9d8441c/contracts/test/Mandates.t.sol).

## 6. Tell your agent (the LLM)

**In plain words.** You type one sentence, like "change €800 to dollars for my trip to New York". A language model
(OpenAI gpt-4o-mini) turns it into one trade plan: direction, amount, saving %, and a one-line reason. You see the plan
and press Run; the demo bot executes it under your mandate. If you ask for more than your mandate allows ("save 5%"),
the AI passes it on as asked, and the contract refuses the saving: the swap happens, nothing reaches your pension.

What the AI can't do: it has no keys and signs nothing. It can only return a structured plan; the server clamps the
amount and the %, the bot signs, and the hook enforces your limits. Only wallets that allowed the bot can use it,
20 requests a day in total.

**In code.** [`web/api/_ai.ts`](https://github.com/triantafd/PensionHook/blob/9d8441c/web/api/_ai.ts) (the prompt and the plan's schema),
[`web/api/agent-ask.ts`](https://github.com/triantafd/PensionHook/blob/9d8441c/web/api/agent-ask.ts) (checks and limits), the UI in
[`YourAgents.tsx`](https://github.com/triantafd/PensionHook/blob/9d8441c/web/src/components/YourAgents.tsx).

## 7. Where things run, and the keys

| Part | Runs on | Key it uses | What that key can do |
| --- | --- | --- | --- |
| Contracts | Unichain Sepolia | (owner = deployer) | admin settings, within bounds in code |
| Website + demo API (`web/api`) | Vercel | none in the browser | |
| Demo admin (verify, time jumps, realign, top up the bot) | Vercel + Railway cron | `DEMO_ADMIN_PRIVATE_KEY` (deployer) | owner actions on the testnet contracts and mocks |
| Fund manager | Vercel ("Run it now") + Railway cron | `FUND_MANAGER_PRIVATE_KEY` | only `vault.rebalance()`, within the checks above |
| Demo trading bot | Vercel (buttons, AI) + Railway cron (DCA) | `DEMO_TRADER_PRIVATE_KEY` | swap with its own tokens; save only for people who allowed it |
| LLM | OpenAI, called from Vercel | `OPENAI_API_KEY` | nothing on-chain |
| Indexer (Ponder + Postgres) | Railway | none | reads events, serves the site's lists |

Keys live only in Vercel and Railway secrets, never in the repo or the browser. In production the agents would use a
managed signer (KMS, or a smart account with a session key) and the admin would be split from the deployer.

## 8. Testnet stand-ins

- Tokens (mEURC, mUSDC, mETH, mSPY, mQQQ) and price feeds are mocks we deploy.
- There are no arbitrage bots on the testnet, so pools drift after big swaps. A script moves them back to the oracle
  price (what arbitrage does on mainnet) before the agents run and when the Swap page opens.
- KYC is a demo button (`MemberRegistry.verify`); the demo clock lets you jump years ahead to see a fund mature.
- "Your agent" in the demo is our own DCA bot; a real one would add ~30 lines to sign Save intents for its owner.
