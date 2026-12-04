# ETHGlobal submission texts (paste on Sunday)

## Short description (max 100 characters)

Every Uniswap v4 swap saves into your pension; agents trade for you inside on-chain limits.

## Description

SwapToRetire turns everyday swaps into retirement saving. It is a Uniswap v4 hook on Unichain: when you swap through a hooked pool, a small slice of your input (you choose, up to 5%) is saved in the same transaction into a target-date pension fund for your retirement year. The fund holds tokenized S&P 500 and Nasdaq plus cash, and gets safer every year (a glide path). Verified members also get part of the pool fee back as cashback. Withdrawing early costs 10%, which stays with the other members.

Built during the event (Continuity Track): agents that trade through Uniswap inside limits the contracts enforce.

- A fund-manager agent checks every fund every 10 minutes. When a fund drifts from its target, or holds cash a saving left waiting, it rebalances through the v4 pools: in parts sized under 0.5% price impact, never at a bad price, with its reason written on-chain. Its key can only call one function, and the vault only lets it move a fund toward its target, never take money out.
- Mandates: you allow a trading agent once, with limits (max % per swap, your fund only, a daily cap, an expiry). Every swap it makes with its own money then saves into your pension; the hook checks the limits on every swap. Revocable and editable at any time.
- Tell your agent: type one sentence ("change €800 to dollars for my trip") and an LLM turns it into a trade plan that the agent runs under your mandate. Ask it to save more than you allowed and the swap happens, but the contract refuses the saving: your limits hold, even against your own AI.

The idea: the intelligence isn't the point, the guardrails are. Any agent, rules-based or AI, can only act inside limits enforced on-chain.

## How it's made

Contracts (Solidity, Foundry, Unichain Sepolia). PensionHook uses beforeSwap with a BeforeSwapDelta to take the saving straight from the swap input, only when the user signed an EIP-712 "Save" intent passed in hookData (or an agent holding the user's mandate signed it). In afterSwap it does nested swaps inside the same PoolManager unlock (flash accounting): € to USDC on the same pool, then USDC into the two ETF pools per the glide path, and deposits into PensionVault. Each nested swap must get at least the oracle value minus 1%, inside try/catch: if a pool is off-price the saving is kept as cash instead of reverting the user's swap. Dynamic LP fees give members a lower fee and the difference as cashback.

New this week: vault.rebalance() with on-chain bounds (only overweight to underweight, never past the target, oracle-checked output, cooldown, pause) and a FundRouter that swaps one or two hops through the v4 pools inside one unlock and returns the output straight to the vault. Mandates live in the hook: the agent's signature is checked against the owner's limits and daily volume on every swap. 104 Foundry tests, including fuzzed invariants with rebalances.

Agents and backend: TypeScript (viem). The fund manager is rule-based: it reads each fund's mix, waits when a pool is off the oracle, sizes trades by simulated price impact and writes a plain-English reason into the Rebalanced event. A demo trading bot (DCA) acts under mandates. "Tell your agent" calls OpenAI gpt-4o-mini with a strict JSON schema: the model returns one plan, the server clamps it, the bot signs, the hook enforces. Agents run every 10 minutes on a Railway cron and on demand from Vercel functions.

Indexer: Ponder + Postgres on Railway (savings, positions, funds, LP fees by payer, agent trades with reasons, mandates). Website: React + Vite + wagmi/viem + RainbowKit + Tailwind on Vercel; the swap screen mirrors the hook's math to quote the real output.

Hacky bit: there are no arbitrage bots on testnets, so pools drift after big swaps and every oracle guard trips. A script plays the arbitrageur, swapping each pool back to the oracle price (sqrtPrice limit = target) before the agents run.

We reviewed our code against Uniswap's uniswap-ai v4 security checklist (docs/security-review.md). Built with AI pair-programming (Claude); how we used it is in the README.

## Links

- Live: https://pension-hook.vercel.app
- Repo: https://github.com/triantafd/PensionHook
- Architecture: https://github.com/triantafd/PensionHook/blob/main/docs/ARCHITECTURE.md
- Uniswap feedback: https://github.com/triantafd/PensionHook/blob/main/FEEDBACK.md
