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

## Rating

Ease of use: 7/10. (Change to your own number.)
