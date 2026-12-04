# Roadmap

> **Start here (next session):** read `README.md` and this file, then continue from the first unticked box.
>
> **Reminder for Dimitrios:** before starting Phase 4, break the frontend into sub-features (components, states, animations, copy), make mockups of the 5 screens and decide how the demo will be presented to the judges.

Tick a box in the same commit that finishes the work. IDs (FR, US) refer to [`docs/PensionHook.en.md`](docs/PensionHook.en.md).
Priority inside contracts: 1) contribution + ETF purchase, 2) vault + withdrawals, 3) cashback. If time runs short, cashback is cut first.

## Phase 0 — Decisions (before code)

These need the team, not code. Each line has a proposal: confirm it or change it, then tick.

- [x] Hackathon rules: code written before the event is allowed
- [x] Tracks: Uniswap hooks (main), RWA / tokenized assets, Chainlink (price feeds). Adjust to the event’s prize list
- [x] Project name: **SwapToRetire**. The hook contract is called **PensionHook** (renamed from SaveHook in docs and slides)
- [x] Chain: **Unichain Sepolia** (chain 1301). Was Ethereum Sepolia, switched on 30 Nov 2026: Sepolia runs the Glamsterdam fork (EIP-8037 state-gas repricing, since 6 Oct 2026) and no released Foundry simulates it yet, so every deploy runs out of gas
- [x] Parameters are **configurable**, not hard-coded (bounded admin settings for fees/cap/penalty/vesting; each user picks their own contribution). Defaults: contribution 2% currency / 1% trading (on by default, max 5%); fees 0.05% currency / 0.30% ETH; cashback 0.01% / 0.10%; cashback cap €50k volume/year; 10% penalty before the member’s chosen retirement year; cashback vesting 20%/year over 5 years
- [x] Team: Dimitrios, solo, with plenty of time before the event

## Phase 1 — Setup

- [x] Monorepo: `contracts/` (Foundry), `indexer/` (Ponder), `web/` (React + TS + Vite)
- [x] Foundry project from Uniswap `v4-template`, OpenZeppelin `uniswap-hooks` installed
- [x] `.env.example`, `.gitignore` for keys — a new testnet-only deployer wallet, never a real one
- [x] GitHub Actions: `forge test` + web build on every push (workflow ready in `ci/github-actions-ci.yml`; move it to `.github/workflows/ci.yml` from your own account, the bot token cannot push workflows)

## Phase 2 — Contracts

**First: prove the risky part**
- [x] Spike test: hook does a nested swap on an ETF pool in `afterSwap` inside the same transaction (FR4). **Result: works** — same-pool conversion + ETF pool swap + `take` to the vault, all netted by flash accounting (`test/spike/NestedSwapSpike.t.sol`). Fallback not needed

**Core (priority 1)**
- [x] Mock tokens mSPY, mQQQ, mEURC (+ mUSDC) and mock Chainlink-style price feeds
- [x] hookData: user, contributionBps, vintage, deadline, nonce + EIP-712 signature check (FR1)
- [x] Default contribution 2% currency / 1% crypto, changed only by signed setting, max 5% (FR2)
- [x] `beforeSwap`: take contribution from input with custom accounting (FR3)
- [x] `afterSwap`: buy mSPY / mQQQ per GlidePath with slippage limit (FR4)
- [x] No hookData or bad signature → normal swap, normal fee, nothing taken (FR7)
- [x] Retirement year is free: each member picks any target year (earlier or later than 65); penalty and glide path follow that year
- [x] GlidePath: target mix by years left to the chosen retirement year (e.g. 90/10 far away → 35/65 at the target)

**Vault (priority 2)**
- [x] PensionVault: shares per vintage, contributions and cashback tracked separately (FR8)
- [x] Withdrawals: contributions 100% yours, cashback vesting 20%/year, 10% penalty before target year, penalty + unvested stay in vault (FR9)
- [x] Demo clock (“+5 years”), testnet only

**Cashback (priority 3)**
- [x] MemberRegistry: one verified wallet per person (mock KYC), target year, join date, yearly cashback volume
- [x] Dynamic fee override: members with a contribution pay LP 0.04% / 0.20% and the difference goes to the vault (FR5)
- [x] Cashback only for verified members with a contribution, capped at €50k volume/year (FR6)

**Quality**
- [x] Events: Contributed, EtfBought, Cashback, Withdrawn (FR10)
- [x] Unit + fuzz tests; invariant: sum of shares = vault value
- [x] Invariant: quote = execution, the hook never changes the swap price
- [x] Replay protection (nonce + deadline)
- [x] `forge snapshot`: gas with vs without saving (plain 129k, with saving 527k, + cashback 590k; see `contracts/README.md`)

## Phase 3 — Testnet

> Live on Unichain Sepolia (1301) since 30 Nov 2026: addresses in `contracts/deployments/1301.json`. Smoke swap: 2,500 mEURC → quote = execution (2,637.70 mUSDC), $53.66 into Fund 2071 in the same transaction.

- [x] Mine hook address (HookMiner)
- [x] Deploy hook, registry, vault, glide path, mocks to Unichain Sepolia
- [x] Pools with the hook: EURC/USDC (0.05%), ETH/USDC (0.30%, mETH on testnet); ETF pools USDC/mSPY, USDC/mQQQ
- [x] Seed liquidity
- [x] Router that passes `hookData` (v4 `PoolSwapTest`, deployed by the script) + V4 Quoter
- [x] Verify contracts on the explorer (PensionHook, PensionVault, MemberRegistry verified on Uniscan)

## Phase 4 — Indexer and website

- [x] **First: break the frontend into sub-features + mockups of the 5 screens + decide how the demo is presented** (reminder above). Mockups + user stories: [design canvas](https://claude.ai/artifact/RSFKXBvPqrGyL361BiVWuZ); decisions below; demo script in `docs/PensionHook.en.md`

- [x] Ponder indexer on hook, vault, registry, clock and the hooked pools' swaps + REST API (`/totals`, `/latest`, `/me`, `/funds`, `/lp`), tested end to end on Anvil (see `indexer/README.md`)
- [x] Indexer deployed on Railway with Postgres (`PONDER_START_BLOCK` = 69201955): https://pensionhook-production.up.railway.app (`/totals`, `/latest`, `/me/:address`, `/funds`, `/lp`)
- [x] Screen 1 — Home: totals, members, cashback, live counter
- [x] Screen 2 — Onboarding: wallet, mock KYC, retirement year, contribution already on (US1)
- [x] Screen 3 — Swap: preview of contribution, ETFs bought, cashback, “a bank would take ~€50” (US4, FR11)
- [x] What-if simulator: pick contribution %, swap volume, any number of years / retirement age and return → projected pension (works without a wallet, great for the demo)
- [x] Screen 4 — My pension: balance by source, vested, mix, withdrawal with penalty preview, estimate with sliders (US5, US6, US11, FR12, FR13)
- [x] Screen 5 — The fund: mix per vintage, cashback paid, LP fees from members vs bots, explorer links
- [x] Demo API on Vercel (`web/api/`, testnet admin key only in Vercel env): `verify` (mock KYC) and `advance` (+5 years on the demo clock **and** mSPY/mQQQ feed prices +10%/year, then swaps that realign the ETF pools to the new prices), rate-limited
- [x] € / $ switch in the header; € by default (vault values converted with the EURC/USD feed)
- [x] Swap in two steps: **Review** (summary) → **Confirm**, then a waiting panel (Approve first time → Sign saving → swap + invest in one transaction) and a success card ticked from the receipt events (saved, cashback, S&P 500, Nasdaq) with the explorer link; badge "✓ Same rate as a normal swap"
- [x] "Get test tokens" on the Swap screen, shown only when the balance is 0 (`MockToken.faucet`)
- [x] Estimate defaults to **10%** (S&P 500 historical average, nominal) with 10% / 6% / 4% presets, "not a guarantee" and a small "≈ in today's money" line
- [x] Deploy web to Vercel: https://pension-hook.vercel.app (root `web`, auto-deploy on push)

## Phase 5 — Demo

- [x] **Realign the hooked pools to the oracle price before each demo run** (done: `/api/realign`, called by the Swap screen on load and after each swap; tested on Anvil: 106 bps drift → 0, next saving buys both ETFs) (swap back mUSDC → mEURC / mETH) and add liquidity to the mEURC/mUSDC pool. Found while testing the indexer: two €2,500 swaps in the same direction move the pool >1% from the feed, so the hook's conversion hits its 1% slippage guard and the saving is kept in cash (`ConversionFailed`, works as designed) instead of buying S&P 500 / Nasdaq. Part of the seed / reset script and the demo API
- [x] Script that seeds the demo state: `web/scripts/demo.ts reset|seed|all` (Maria fresh, bot non-member, 3 members of Fund 2071 with history, member3 leaves early so the penalty shows; reset = clock, prices, pools). The "no penalty" moment uses "Demo: jump to <your year>" on My pension instead of a Fund 2030 wallet. Tested on Anvil
- [ ] Fresh contract deploy the day before the demo (clean totals), then `npm run gen`, indexer `PONDER_START_BLOCK`, `demo.ts all`
- [x] Piggy bank animations (design row 7): coin into the piggy on the Swap success card; agent → piggy in Your agents and "while you were away" on My pension; once, reduced-motion safe
- [ ] Mobile polish below ~335px (small layout bugs left; 360px+ is checked on every screen)
- [ ] Rehearse the 7-step demo script (3–3.5 min)
- [ ] Plan B: recorded video + same script on local Anvil
- [ ] Fill placeholders in the pitch deck (team name, members, repo, demo URL)
- [ ] Cut the pitch deck to the allowed talk time
- [ ] Timed rehearsal of the full pitch

## Hackathon: ETHGlobal Agentic Markets (online), Continuity Track

Hacking: **Thu 3 Dec 19:00 → Sun 6 Dec 19:00** (local time, ~72 h). Async judging from Sun 22:00; live judging Mon 7 Dec 19:00 (keep the evening free).
Target: Uniswap Foundation "Build with Uniswap" ($2,000, Continuity Track only). Everything up to the `pre-hackathon` tag is pre-existing work, disclosed in the README; all new code is written during the event.

New features (decided 2 Dec):
1. **Fund-manager agent** (main): keeps every retirement-year fund on its glide path and invests idle cash. Contract: bounded `rebalance` in the vault, callable only by the registered agent, only toward the target, only through Uniswap pools with the oracle guard, never out of the vault, rate-limited, pausable. Agent (TypeScript): watches funds and pools, splits trades so each moves the pool < ~0.5% (TWAP-style, with pauses), waits when the pool is off the oracle, realigns pools, explains every decision in a log. "Run the fund manager now" for the demo.
2. **Agent mandates** (if they make it): an owner allows an agent once (max %, own fund, daily volume, expiry, revocable); the hook accepts save intents signed by the agent for the owner; the agent swaps its own funds, the saving goes to the owner. Decision point **Fri 18:00**: tests green → in the deploy; otherwise left out.

Before Thu 19:00 (no code):
- [x] Register, Continuity Track (application sent, waiting for approval)
- [x] Scan git history for secrets (clean) and make the repo public
- [x] Decide the hackathon features (above)
- [x] Mockups: fund manager on The fund + My pension, "Your agents" card and "Allow an agent" dialog, mobile (canvas row 6)
- [x] Technical spec: [docs/hackathon-spec.md](docs/hackathon-spec.md) (vault `rebalance` + `FundRouter`, the overweight → underweight rule, agent algorithm, mandates in the hook, indexer, tests, deploy)
- [x] Video script (~3 min): [docs/video-script.md](docs/video-script.md)
- [x] Baseline check before kickoff (2 Dec): 73 tests green, deploy + seed + indexer on Anvil, web and indexer builds
- [x] README "Built before the hackathon" (code, deploys, and the pre-made design and spec), tag `pre-hackathon`
- [ ] After approval: Discord + 0.005 ETH deposit from a personal wallet (not the deployer)
- [ ] Thu 16:00 Uniswap workshop

Thu 19:00 → Sun 19:00:
- [x] Thu night: vault `rebalance` + `FundRouter` + deploy wiring, Foundry tests (16 bounds and abuse cases, invariants with rebalances): 90 tests green
- [x] Thu night: mandates in the hook (`setMandate` / `revokeMandate`, agent-signed intents checked against max %, fund, daily volume, expiry), 14 Foundry tests: 104 tests green. Mandates are in (decision point met early)
- [ ] Fri 18:00 decision on mandates; Fri evening: one fresh deploy (clean totals) + verify, `npm run gen`, Railway `PONDER_START_BLOCK`
- [x] Fri: fresh deploy + verify (19/19), smoke swap, `npm run gen`, indexer start block, `demo.ts all` on the new contracts
- [x] Fri: agent core (`web/api/_agent.ts`), "Run now" `/api/fund-manager`, `scripts/agent.ts` for the schedule; tested on Anvil (+40 years: two trades, then on target)
- [x] Fri: first live run on Unichain Sepolia (arbitrage stand-in realigned the ETF pools; Fund 2071 and 2069 rebalanced, part 1 of ~2)
- [x] Fri: The fund: agent card with "run it now", holds now vs target today with status, agent log with reasons, what it can and can't do, FundRouter in "Check it yourself"
- [x] Fri: My pension: "on target / off by N%" line from the fund manager, its trades for your fund in Activity
- [x] Fri: mandates UI on My pension ("Your agents": allow, limits, revoke) + demo trading bot (`/api/demo-trader`, signs saves for you under your mandate); tested on Anvil
- [x] Fri: demo trading bot with its own strategy (DCA €250 per run for each owner who allowed it, stops at the daily limit), tested on Anvil; Railway cron service for both agents (Root Directory `/web`, `web/Dockerfile`, every 10 min)
- [x] Fri: "Tell your agent" (design row 8): an LLM (OpenAI gpt-4o-mini) turns one sentence into one trade plan; the demo bot runs it under the mandate; the hook refuses a saving above the mandate on-chain (guardrails moment). 20 AI requests a day, 1 per 10 s per IP, mandate required
- [ ] Fri → Sat: agent service, fund-manager UI, "Your agents" UI (if mandates are in), indexer events, `demo.ts all`
- [x] README points to the contracts and lines; `FEEDBACK.md` (points chosen by the author)
- [ ] Uniswap feedback form with the link to `FEEDBACK.md`
- [ ] Sun morning: record the video (`demo.ts reset` between takes); ETHGlobal project page; select the Uniswap prize
- [ ] **Submit by Sun ~15:00** (4 h buffer)

Later, from the design talk: rebalance with new deposits first (no selling), netting between funds.

## After the hackathon

From the [security review](docs/security-review.md) and the build:

- [ ] F1: a listed asset's price feed can't be replaced (or only behind a timelock); owner as a multisig
- [ ] F2: price freshness checks (max age per feed, round checks, Unichain sequencer-uptime feed)
- [ ] F4: bind the Save intent to one swap (swapper, pool, max amount)
- [ ] F7: smart-account agents (ERC-1271) can hold a mandate
- [ ] Agents' keys in a managed signer (KMS, or a smart account with a session key); demo admin separate from the deployer
- [ ] AI and bot daily caps in a shared store instead of per server instance
- [ ] Mobile under ~335 px: remaining overflow fixes
- [ ] Agents paying other agents (x402-style), with spending limits inside the same mandate
- [ ] Empty fund edge case: when every member of a fund has left, its leftovers (penalties, unvested cashback) go to the next depositor. Fix with a small locked share per fund (classic vault "dead shares") or by moving leftovers to the neighbouring funds
- [ ] Penalty that shrinks with age
- [ ] LP page: earnings from members vs bots
- [ ] Members table on The fund (per wallet: balance, vested %, who left and what they left), from the indexer
- [ ] Admin "Simulator" page: add members, make someone leave early, +5 years, before/after table
- [ ] Dynamic fees for rebalancing (US14)
- [ ] Real tokenized ETFs + Chainlink on mainnet, real KYC / proof of personhood
- [ ] Crypto card integration (US15), remittances
- [ ] Audit, legal framework, licensed provider
