# Feedback for Uniswap

From building **SwapToRetire** at ETHGlobal Agentic Markets: a Uniswap v4 hook on Unichain Sepolia that saves part of
each swap into a target-date pension fund, a fund-manager agent that rebalances the funds through v4 pools, and
mandates that let a user's trading agent save for them on every swap. Built with AI pair-programming (Claude).

What we used: v4 core (`PoolManager`, flash accounting, `BeforeSwapDelta`, dynamic fees), OpenZeppelin
`uniswap-hooks`, `hookmate`, v4-periphery `V4Quoter`, Unichain Sepolia, and the `uniswap-ai` v4 security checklist
(our review against it: [docs/security-review.md](docs/security-review.md)).

## What worked well

- **Hooks fit the product.** The saving is taken inside the swap (`beforeSwap` with a return delta) and invested in the
  same transaction (nested swaps in `afterSwap`), with no extra step for the user.
- **Flash accounting made routing simple.** Our fund router does two-hop swaps (EURC → USDC → mSPY) inside one
  `unlock`; the USDC in the middle nets to zero and only the first input is settled.
- **The `uniswap-ai` security checklist is a good baseline.** Its 13 points are short and practical. The "NoOp"
  explanation of `beforeSwapReturnDelta` made us write down why our hook can't take more than the user signed for;
  the sync → transfer → settle order matched what our router needed; it made us treat fee-on-transfer tokens as a
  listing rule.

## What was hard, and suggestions

1. **`BeforeSwapDelta` signs are confusing.** Specified vs unspecified currency, exact-in vs exact-out, and which sign
   means "the hook takes": a table with one worked example per case would have saved hours.

2. **Swapping from inside a hook is documented only in pieces.** Our hook does its own swaps in the middle of the
   user's swap (€ → USDC → S&P / Nasdaq). That needs a precise sequence (`sync`, `settle`, `take`, in the right order,
   and different for native ETH and ERC-20s). A complete reference example of "a hook that swaps inside the swap"
   would help a lot.

3. **The quoter doesn't see what a hook takes.** Our hook takes 2% of the input before the swap, so the user really
   gets the output for 98% of what they typed. `V4Quoter` quotes the full amount, so the number is wrong, and our
   website had to re-implement the hook's math to show the real output. A documented pattern (or a way for a hook to
   take part in quoting) would help any hook that changes the swap's amounts.

4. **Reading a pool's price off-chain takes digging.** To check whether a pool is off the oracle price (for our agent
   and our testnet realign script), we read `slot0` from TypeScript with `extsload` and a computed storage slot. A
   small viem helper or doc snippet for `StateLibrary` reads would help.

5. **Gas guidance doesn't fit hooks that do real work.** The checklist suggests `afterSwap` under 100k gas. A hook
   that converts and buys two assets in the same transaction (ours) needs about 0.78M for a saving swap (a plain
   swap through the same pool is about 0.17M). That is the design, not a bug; guidance for this kind of hook would help.

6. **Signed intents in `hookData` aren't covered by the security checklist.** Our hook reads a user's signed "save for
   me" message from `hookData`. Nothing in the checklist says to bind such a signature to one swap (swapper, pool,
   max amount) so nobody else can attach it to their own swap first. We found this by reading our own code.

7. **No pattern for agents acting for a person.** Our mandates let a user allow an agent once, with limits the
   contract checks on every swap (max % per swap, their fund only, a daily volume, an expiry; revocable). As AI
   agents start trading for people, a reference or skill for delegated, scoped agent permissions checked on-chain
   would fit Uniswap's agentic direction.

8. **The DCA skill and the Trading API can't carry `hookData`.** We wanted a bot that does DCA and saves for its owner
   on every swap. The `uniswap-ai` DCA skill routes everything through the Trading API, which builds the swap itself:
   there is no way to attach `hookData`, and it doesn't route custom testnet pools. So a bot built on it can't use
   hooks like ours; we wrote our own. Supporting `hookData` (or custom pools) would open the skills to hook-based
   products.

## Rating

Ease of use: **7 / 10**. The core design is excellent; most of the time went into the gaps above.
