# Hackathon spec: agents (ETHGlobal Agentic Markets, Continuity Track)

Written on 2 Dec 2026, before the event, and disclosed as pre-existing design. All code for it is written during the
event (Thu 3 Dec 19:00 → Sun 6 Dec 19:00). Mockups: design canvas, row "6 · Hackathon: agents".

Two features, in priority order:

- **A. Fund-manager agent** (main). Keeps every retirement-year fund on its glide path and invests idle cash.
- **B. Agent mandates** (if they make it). An owner allows a trading agent once; every swap of that agent saves into
  the owner's pension. **Decision point Fri 18:00:** tests green → in the deploy, otherwise left out.

Both need new contracts, so there is **one fresh deploy** on Friday evening (new vault ⇒ new hook ⇒ new pools).

---

## A. Fund-manager agent

### Why

Two gaps found while testing:

1. **No rebalancing.** The hook buys each saving at today's glide-path mix, but what is already in a fund never
   changes. A fund that should be 42% stocks can still hold 70%.
2. **Idle cash.** When the hook's 1% oracle guard keeps a saving as cash (e.g. EURC after a large swap moved the
   pool), that cash is never invested.

### One rule for both: "overweight → underweight"

For a fund, the target weight of every asset comes from `GlidePath.targetMix(vintage, clock.time())`:
S&P 500 (spyBps), Nasdaq (qqqBps), USDC (cashBps). Any other asset in the fund (EURC, mETH) has target **0**.

- An asset is **overweight** if its value share is above its target, **underweight** if below.
- A rebalance may only **sell an overweight asset** and **buy an underweight asset**, and only up to the smaller of
  the seller's excess and the buyer's shortfall (in USD, from the vault's oracle prices).

This single rule covers both gaps (idle EURC is always overweight) and makes "away from the target" impossible
on-chain.

### Contracts

**`PensionVault` (new functions)**

```solidity
function rebalance(uint16 vintage, Currency sell, Currency buy, uint256 amountIn, string calldata reason)
    external onlyManager whenManagerActive returns (uint256 amountOut);

function setManager(address manager) external onlyOwner;     // the agent's address (0 = none)
function setManagerPaused(bool paused) external onlyOwner;
function setRebalanceCooldown(uint32 secs) external onlyOwner; // per fund; demo 60 s, production e.g. 1 day

event Rebalanced(
    uint16 indexed vintage, address indexed sell, address indexed buy,
    uint256 amountIn, uint256 amountOut, uint256 equityBpsBefore, uint256 equityBpsAfter, string reason
);
event ManagerSet(address manager);
event ManagerPaused(bool paused);
```

Checks in `rebalance`, in order:

1. Caller is the manager, not paused; `block.timestamp ≥ lastRebalance[vintage] + cooldown`.
2. `sell` and `buy` are listed assets, different; `amountIn ≤ holdings[vintage][sell]`.
3. `sell` is overweight and `buy` underweight; `valueOf(sell, amountIn) ≤ min(excess(sell), shortfall(buy))`.
4. `minOut = amountForValue(buy, valueOf(sell, amountIn)) × (1 − maxSlippageBps)` (same 1% oracle guard as the hook).
5. Swap through the router (below). Revert if `amountOut < minOut`.
6. Update `holdings`; emit `Rebalanced` with the equity share before/after and the agent's `reason`.

Assets never leave the vault except for the duration of the router call, which must return `buy` tokens in the
same call.

**`FundRouter` (new, small)**

Implements `IUnlockCallback`. Only the vault can call `swap(sell, buy, amountIn)`. Unlocks the PoolManager and swaps
through existing pools: EURC/mETH → USDC on the hooked pools (router swaps carry no hookData, so the hook treats
them as normal swaps at the base fee), USDC ↔ mSPY / mQQQ on the ETF pools, two hops when needed (e.g. EURC → USDC → mSPY).
Sends the output back to the vault in the same call. The hook stays unchanged for feature A.

### The agent (TypeScript)

One module, used by a loop on Railway (every 10 min) and by `/api/fund-manager` ("run now" in the demo).

Each run:

1. **Read** every fund: holdings, value, target mix (vault + GlidePath + clock), feeds, and pool prices (`extsload`).
2. **Pools first:** if a pool is >0.3% off its feed price, realign it (as today in `/api/realign`). Log it.
3. **Pick funds:** drift = |equity share − target| > 2%, or idle cash (target-0 assets) > $10. Closest target year
   first.
4. **Size the trade:** the largest amount that moves the pool < 0.5% (computed from the pool's liquidity and price),
   capped by the rule above. A bigger move is split in parts; one part per run per fund (cooldown), so parts are
   spaced in time (TWAP-style). Demo mode: 3–4 parts, ~20 s apart, inside one "run now".
5. **Wait** instead of trading if a pool is >1% off the oracle after realigning, or the move is worth less than its
   gas. Log why.
6. **Execute** `rebalance(..., reason)` with a plain-words reason, e.g. "Fund 2040: 70% stocks, target 35%; part 2/4;
   impact 0.42%".
7. **Report**: on-chain actions are in `Rebalanced` events (the log on The fund); the run's non-action decisions
   (waiting, nothing to do) are returned by `/api/fund-manager` and shown after "run now".

### Indexer

- `rebalance` table from `Rebalanced` (vintage, assets, amounts, equity before/after, reason, tx, time).
- `/funds` adds per fund: last rebalance; `/agent/log?limit=` returns recent rebalances and realigns.
- My pension reads the rebalances of the member's fund ("Last rebalanced … ago", and in Activity).

### Site

- **The fund:** agent card (status, "Demo: run the fund manager now", can / can't), the funds table shows **holds now**
  (from holdings and feeds) next to the target with a status (on target / drift / idle cash), agent log.
- **My pension:** "x% stocks · target y% ✓", "Last rebalanced by the fund manager", rebalances in Activity.

### Tests (Foundry)

- Only the manager; paused blocks; cooldown per fund.
- Cannot sell an underweight asset or buy an overweight one; cannot exceed excess/shortfall.
- Idle EURC can always be sold into an underweight asset.
- Oracle guard: reverts when the pool is >1% off; holdings unchanged on revert.
- Vault balance of every asset equals the sum of holdings before and after (invariant extended).
- Members' share values are unchanged by a rebalance except for fees and price impact (NAV moves only by the swap
  cost).
- Two-hop route (EURC → USDC → mSPY) works.

---

## B. Agent mandates (if they make it)

### What

The owner allows an agent once:

```solidity
function setMandate(address agent, uint16 maxBps, uint16 vintage, uint128 dailyVolumeUsd, uint64 expiry) external;
function revokeMandate(address agent) external;

event MandateSet(address indexed owner, address indexed agent, uint16 maxBps, uint16 vintage, uint128 dailyVolumeUsd, uint64 expiry);
event MandateRevoked(address indexed owner, address indexed agent);
event AgentSaved(address indexed owner, address indexed agent, uint256 swapVolumeUsd);
```

Stored in the hook: `mandates[owner][agent] = {maxBps, vintage, dailyVolumeUsd, expiry, day, usedUsd}`.

### How the hook checks it

The save intent and hookData stay the same. In `_validIntent`:

1. If the signature is valid for `intent.user` (EOA or ERC-1271), as today.
2. Otherwise recover the signer (ECDSA). Valid only if `mandates[intent.user][signer]` exists, is not expired,
   `contributionBps ≤ maxBps` (default resolved first), `vintage == mandate.vintage`, and today's volume
   (oracle USD, day from the demo clock) + this swap ≤ `dailyVolumeUsd`. Then `usedUsd` is updated and `AgentSaved`
   emitted.
3. Anything else: `SaveSkipped` with a new reason (`SKIP_NO_MANDATE`, `SKIP_MANDATE_LIMIT`) and a normal swap, as
   for any invalid intent today.

The agent swaps **its own** tokens. Contribution and cashback go to the owner (`intent.user`): the owner's
membership and yearly cashback cap apply, so many agents do not multiply cashback. The agent can never withdraw,
change the owner's fund or touch the owner's wallet.

### Agent and site

- Demo trading agent ("trip savings bot"): a small script swapping €200 → $ every few minutes with a signed intent
  for its owner (the seed's `bot` wallet becomes Maria's agent).
- Indexer: `mandate` table; `AgentSaved` marks the saving as "by your agent".
- My pension: "Your agents" card (allow with limits, saved so far, today's volume, revoke); Activity "Saving by
  your agent"; toast "+€4.00 by your agent".

### Tests

Expired, revoked, over `maxBps`, wrong fund, over the daily volume, signer without mandate, agent signing for a
different owner, owner's own signature still works, cashback goes to the owner and counts against the owner's cap.

---

## Deploy and demo (Friday evening)

1. `forge script DeploySwapToRetire` (new vault, router, hook, pools) → verify on Uniscan.
2. `vault.setManager(agent)`, cooldown 60 s for the demo.
3. `cd web && npm run gen`, commit, push (Vercel redeploys).
4. Railway: new `PONDER_START_BLOCK`; agent loop service with `FUND_MANAGER_PRIVATE_KEY` (testnet, its own wallet).
5. `npx tsx scripts/demo.ts all` (+ the trip bot with its mandate if B is in).

## Video moment

Jump to 2040 → Fund 2040 holds 70% stocks, target 35% → "run the fund manager now" → parts tick
70 → 61 → 52 → 43 → 35%, each with its reason → My pension shows "target ✓ · last rebalanced". If B is in: Maria
allows her trip bot → it swaps → "+€4.00 by your agent".
