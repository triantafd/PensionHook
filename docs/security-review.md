# Security review (hackathon)

> **What this is, and what it isn't.** A self-review made during the hackathon with AI help (Claude), using Uniswap's
> own [`uniswap-ai` v4 security foundations checklist](https://github.com/Uniswap/uniswap-ai/tree/main/packages/plugins/uniswap-hooks/skills/v4-security-foundations)
> plus a manual read of every external function and our test results. **It is not an audit.** The contracts run on a
> testnet with mock tokens and mock price feeds; anything on mainnet would need a professional audit first.

**Scope:** commit `2238355`: `PensionHook`, `PensionVault`, `FundRouter`, `GlidePath`, `MemberRegistry`, `DemoClock`
(Solidity) and the off-chain agents and demo API in `web/api` (TypeScript).
**Tests at this commit:** 104 Foundry tests, including fuzzed invariants with swaps, withdrawals, price moves,
clock jumps and rebalances.

## Summary

| # | Finding | Severity (mainnet view) | Today (testnet) | Status | Where it came from |
| --- | --- | --- | --- | --- | --- |
| F1 | The owner can re-point an asset's price feed (`listAsset` on a listed asset) and so control how funds are valued | High (trust in the owner) | Accepted: owner = deployer, feeds are mocks | Open: make feeds immutable or timelocked | Manual review |
| F2 | No staleness / round / sequencer checks on price feeds | Medium | Mocks never go stale | Open | Manual review (we knew the mocks become Chainlink; the freshness check was missing) |
| F3 | Public demo endpoints change shared state (time jumps, mock KYC for any address) with the owner's key | Medium (demo only) | Accepted for the demo | Remove on mainnet | Known before (by design) |
| F4 | A signed Save intent isn't bound to the swapper, pool or amount: someone who sees it first can use it | Low | Accepted | Open: bind `swapper`/pool/max amount | Manual review |
| F5 | When every member of a fund has left, its leftovers go to the next depositor | Low | Known | Open (after-hackathon list) | Known before (roadmap, 2 Dec) |
| F6 | Mandate daily limits count "days" on the demo clock: a time jump resets them | Low | By design for the demo | On mainnet the clock is block time | Manual review |
| F7 | Agents must sign with a plain key (ECDSA); smart-account agents (ERC-1271) can't hold a mandate | Info | | Feature gap | Manual review |
| F8 | A saving swap costs ~0.78M gas (plain swap ~0.17M); a rebalance ~0.40M | Info | Site sets a 1.5M gas limit | By design (buys in the same tx) | Uniswap checklist (gas budgets made us measure it) |
| F9 | Demo bot endpoint had a per-IP rate limit but no daily cap; the daily caps are per server instance | Info | Bot wallet pays testnet gas | Fixed: 50 bot trades a day from the site (per instance) | Manual review |

### Where the findings came from

- **Known before the review** (designed in, or already written down): the bounded, signed take that answers the
  "NoOp" risk; user identity from the signature instead of `sender`; the oracle guard with "kept as cash"; the
  invariant and fuzz tests; F3 and F5.
- **Surfaced by Uniswap's checklist:** the fee-on-transfer question (now a listing rule, item 6), measuring our gas
  against its budgets (F8), and writing down why `beforeSwapReturnDelta` is safe. Run on the hackathon code on
  Thursday night, it found nothing new.
- **Found by reading the code by hand:** F1, F2, F4, F6, F7, F9. These are areas the checklist doesn't cover
  (admin powers over oracles, oracle freshness, signed intents in `hookData`, off-chain limits).

In short: the checklist is a good minimal baseline and confirmed what we had done; the serious findings came from
the manual pass, in areas a hook-specific checklist could add.

## Uniswap's checklist, item by item

| # | Check | Status | Where / why |
| --- | --- | --- | --- |
| 1 | Hook callbacks only from the PoolManager | ✅ | OpenZeppelin `BaseHook` (`onlyPoolManager`) on every callback; the hook's own nested-swap entry `swapExactIn` is `onlySelf` ([L541](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionHook.sol#L541)); `FundRouter.unlockCallback` checks `msg.sender == poolManager` ([L65](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/FundRouter.sol#L65)) and `swap` only accepts the vault ([L59](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/FundRouter.sol#L59)) |
| 2 | Router allowlisting if needed | ✅ not needed | The hook never trusts `sender` or `msg.sender` for identity: the user comes from an EIP-712 signature in `hookData` (or an agent with a mandate), so any router works. See F4 for the remaining gap |
| 3 | No unbounded loops | ✅ | Loops run over the vault's asset list (5 assets, owner-listed) and a user's own funds. No loop over all users or positions |
| 4 | Reentrancy guards | ✅ | Vault `withdraw` and `rebalance` are `nonReentrant` (transient guard). Rebalance swaps through the hooked pools with empty `hookData`, so the hook takes nothing and doesn't call `deposit` inside a rebalance. Mock tokens have no transfer callbacks |
| 5 | Delta accounting sums to zero | ✅ | Hook: what `beforeSwap` takes is settled against the nested swaps and `take`s in `afterSwap` inside the same unlock ([`_invest` L458](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionHook.sol#L458)). Router: one `settle` of the input and one `take` of the output; the USDC between two hops nets to zero ([L65-L76](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/FundRouter.sol#L65-L76)). Invariant: the router and the hook never hold tokens after a call |
| 6 | Fee-on-transfer tokens | ⚠️ partly | Rebalance measures the vault's real balance change ([`_routerSwap` L467](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionVault.sol#L467)). The hook and vault assume standard ERC-20s; only owner-listed assets can be deposited (`isAsset`), so this is a listing rule: never list fee-on-transfer or rebasing tokens |
| 7 | No hardcoded addresses | ✅ | All addresses come from constructors/setters and `deployments/<chainId>.json`; the PoolManager address per chain comes from `hookmate` |
| 8 | Slippage respected | ✅ | Every nested swap and every rebalance must get at least the oracle value minus 1% (`maxSlippageBps`, bounded by `MAX_SLIPPAGE_BPS`; `rebalanceSlippageBps` ≤ 5%). On failure the hook keeps cash instead of reverting the user's swap; the vault reverts the rebalance |
| 9 | No sensitive data on-chain | ✅ | Only addresses, amounts and the agent's reason strings. Keys live in Vercel/Railway secrets |
| 10 | Upgrade mechanisms | ✅ n/a | No proxies; nothing is upgradeable. Admin settings are bounded in code (fees, penalty ≤ cap, slippage ≤ cap, cooldown ≤ 30 days). `setHook` can be called once. Hook ownership uses `Ownable2Step`. See F1 for the one setting that isn't bounded |
| 11 | `beforeSwapReturnDelta` justified | ✅ | See below |
| 12 | Fuzz testing | ✅ | Fuzz tests: quote equals execution for saving and plain swaps (`QuoteAndGas.t.sol`), withdrawals never pay more than gross (`PensionVault.t.sol`), glide path monotonic (`GlidePathClock.t.sol`); plus the fuzzed invariant handler |
| 13 | Invariant testing | ✅ | [`Invariants.t.sol`](https://github.com/triantafd/PensionHook/blob/2238355/contracts/test/invariant/Invariants.t.sol): shares add up, values add up to the fund's value, every fund's holdings are backed by real balances, hook and router hold nothing; actions: saves, bot swaps, withdrawals, price moves, clock jumps, rebalances |

### `beforeSwapReturnDelta` (the "NoOp" risk)

The checklist rates this permission critical: a hook can claim the whole input and give nothing back. Ours takes only:

- an amount the **user signed for** (EIP-712, with nonce and deadline), at most **5%** of the input
  (`MAX_CONTRIBUTION_BPS`), plus the cashback that comes from the LP fee; or, for an agent, at most what the user's
  **mandate** allows;
- and only on exact-input swaps. Without valid `hookData` the delta is zero and the swap is a plain swap
  ([`_beforeSwap` L299](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionHook.sol#L299)).

Everything taken ends up in the vault under the user's name in the same transaction; the hook keeps nothing
(invariant tested). The contract is not upgradeable, so this behaviour can't change later.

## Findings in detail

**F1 · The owner can change how funds are valued (High in a real deployment).**
`PensionVault.listAsset` ([L148](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionVault.sol#L148)) also works on an asset that is already listed, and replaces its price
feed. Prices decide share prices on deposit and withdrawal, the hook's minimum outputs and the rebalance checks. A
malicious or compromised owner could value an asset wrongly and move value between members. *Fix:* reject a new feed
for a listed asset, or put feed changes behind a timelock; long term, a governance or multisig owner.

**F2 · Feeds are trusted as they are (Medium).** `_price` ([L221](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionVault.sol#L221)) only rejects non-positive answers. It
ignores `updatedAt`, the round, and (on an L2 like Unichain) the sequencer-uptime feed. A stale price would let swaps
save at a wrong rate and the fund manager trade within 1% of a wrong price. *Fix:* max age per feed, round checks,
sequencer feed.

**F3 · Demo endpoints change shared state (demo only).** `/api/advance` moves the demo clock (and grows the ETF
prices) for everyone; `/api/verify` marks any address as a member; both sign with the owner's key on the server. Anyone
using the site during judging could jump the clock. It's what makes the demo work; on mainnet these don't exist
(no demo clock, real KYC). *For the demo:* run `demo.ts reset` right before recording.

**F4 · Save intents can be used by someone else first (Low).** The signed intent says *who* saves, *how much (%)*,
*into which fund*, a deadline and a nonce, but not *which swap*. If a signed intent is visible (e.g. a pending
transaction), someone can attach it to their own swap first. They can't take anything: their own money is saved for
the user. But it uses the user's nonce (so the user's own swap then saves nothing), and the user's cashback cap or the
agent's daily volume. *Fix:* add the swapper (the router's `sender`) or the pool and a maximum input amount to the
signed fields.

**F5 · Leftovers of an emptied fund (Low).** Penalties and unvested cashback stay in a fund for its remaining members.
If everyone leaves, the next depositor gets them. Note: donations can't inflate a fund, because holdings are tracked
in storage, not read from token balances. *Fix:* a small locked share per fund, or move leftovers to a neighbouring fund.

**F6 · Daily limits follow the demo clock (Low, demo only).** `_useMandate` ([L248](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionHook.sol#L248)) counts days with
`clock.time()`, so a demo time jump starts a new "day". With the clock at block time (mainnet) this goes away.

**F7 · Agents sign with ECDSA only (Info).** `_mandateSigner` ([L393](https://github.com/triantafd/PensionHook/blob/2238355/contracts/src/PensionHook.sol#L393)) recovers an EOA. Users can be smart
accounts (ERC-1271 is supported for them), but an agent that is itself a smart account can't hold a mandate yet.

**F8 · Gas (Info).** Measured in our tests: a swap that saves costs about 0.78M gas, a plain swap through the same
pool about 0.17M, a rebalance about 0.40M. That is far above the checklist's budget for `afterSwap`, because the hook
converts and buys two ETFs inside the swap. It's the product's design (one transaction, no extra step); without
`hookData` the hook costs almost nothing.

**F9 · Off-chain limits (Info, fixed).** The demo bot endpoint allowed one request per 10 s per IP but had no daily
cap, so a wallet with a mandate could make the bot spend its testnet gas; it now stops at 50 trades a day. The AI endpoint's 20-a-day cap is kept in server
memory (no database), so it is per instance; the hard cap is the OpenAI budget. The AI itself has no keys and signs
nothing: it returns a plan, the server clamps amount and %, the bot signs, the hook enforces the mandate.

## What the agents' keys can do

| Key | Worst case if leaked |
| --- | --- |
| Fund manager | Trades the funds toward their targets at ≤ 1% worse than the oracle, once per fund per cooldown. Can't withdraw, send funds out, or change limits. The owner can pause it or replace it |
| Demo trading bot | Spends its own tokens and gas; can save only for people who allowed it, within their limits |
| Demo admin (= deployer, owner) | Everything the owner can do (see F1). The one key that matters; on mainnet it would be a multisig, separate from any demo tooling |
