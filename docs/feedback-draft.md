# FEEDBACK.md draft (rewrite in your own words, then save as /FEEDBACK.md)

> Notes collected while building. Uniswap asks for the builder's own feedback: keep what you agree with, cut what you
> don't, add your own experience. Delete this file once FEEDBACK.md is written.

## What we used

- Uniswap v4 core (`PoolManager`, flash accounting, `BeforeSwapDelta`, dynamic LP fees) on Unichain Sepolia
- OpenZeppelin `uniswap-hooks` base hook, `hookmate` for the chain's PoolManager address and hook-address mining
- v4-periphery `V4Quoter` for quotes in the website
- `uniswap-ai` skills (v4 security foundations checklist) to review the new contract code

## What worked well

- The hook model fits the product: the saving is taken inside the swap (`beforeSwap` + return delta) and invested
  in the same transaction (nested swaps in `afterSwap`), with no extra transaction for the user.
- Flash accounting made the fund router simple: a two-hop rebalance (EURC → USDC → mSPY) nets the USDC inside one
  `unlock`, and only the first input is settled.
- Unichain Sepolia: one-second blocks and cheap gas make the demo feel live.
- The security checklist in `uniswap-ai` is a good, short list to go through before deploying.

## What was hard / suggestions

1. **`BeforeSwapDelta` signs.** Specified vs unspecified currency, exact-in vs exact-out, and which sign means
   "the hook takes": a table with one worked example per case would have saved hours.
2. **Swapping from inside a hook callback.** Nested swaps in `afterSwap`, the order of `sync` / `settle` / `take`, and
   native ETH vs ERC-20 settlement are only covered piecemeal. A reference example ("hook that swaps its take into
   another pool") would help a lot.
3. **Quoting with hooks.** `V4Quoter` doesn't account for a hook that takes part of the input, so the frontend had
   to re-implement the hook's math to show the real output. A documented pattern (or a quoter hook interface) would help.
4. **Reading pool state off-chain.** Getting `slot0` via `extsload(keccak256(poolId, 6))` from TypeScript took
   digging; a small viem helper or doc snippet for `StateLibrary` reads would help.
5. **Testnet pools drift.** There are no arbitrage bots on testnets, so pools stay off-price after a big swap and any
   oracle-guarded logic stops working. A note on keeping test pools aligned (or a faucet-style "realign" tool) would help.
6. **Agents and delegation.** `uniswap-ai` covers trading and hooks well; a pattern for *delegated, scoped* agent
   actions (an agent acting for a user within limits checked on-chain) would fit the agentic direction.
7. **One-second blocks and indexers.** Polling every block on Unichain hits free RPC rate limits quickly; a note on
   recommended polling intervals / RPC providers for indexers would help.

## The `uniswap-ai` skills (what we saw using the v4 security checklist)

8. **Good baseline.** The 13-point checklist is short and practical; going through it item by item (our
   [security review](security-review.md)) confirmed the basics. The "NoOp" explanation for `beforeSwapReturnDelta`
   made us write down why our hook can't take more than the user signed for. The sync → transfer → settle order
   matched what our fund router needed. It raised fee-on-transfer tokens, which we now treat as a listing rule.
9. **Gas budgets don't fit hooks that swap inside the swap.** The checklist suggests `afterSwap` under 100k gas; a hook
   that converts and invests in the same transaction (ours) needs ~0.78M. Guidance for that kind of hook would help.
10. **Oracles inside hooks are not covered.** Nothing on stale prices or the L2 sequencer-uptime feed, which matters
    on Unichain; we found it by reading our own code.
11. **Signed intents in `hookData` are not covered.** Nothing about binding a signature to one swap (swapper, pool,
    max amount) so nobody else can use it first; we found this ourselves too.
12. **No pattern for agents acting for a user.** Delegated, scoped permissions checked on-chain (our mandates) fit
    the agentic direction; a skill or reference for this would help.
13. **The DCA skill / Trading API can't carry `hookData`.** We wanted our bot to do DCA and save for its owner on every
    swap. The DCA skill routes everything through the Trading API, which builds the swap itself and can't attach
    `hookData`, and doesn't route custom testnet pools; so a bot built on it can't use hooks like ours. Supporting
    `hookData` (or custom pools) would open the skills to hook-based products.

## Rating

Ease of use: 7/10. (Change to your own number.)
