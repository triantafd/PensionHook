# SwapToRetire — Every swap builds your pension

**SwapToRetire** is a Uniswap v4 hook (contract `PensionHook`) that turns every swap into retirement saving. On each swap it takes a small default contribution (2% on currency, 1% on trading), buys tokenized S&P 500 and Nasdaq **in the same transaction**, and adds a small cashback from the LPs’ fee for verified members. Savings live in a target-date pension vault with a glide path, vesting on cashback and a 10% early-withdrawal penalty that stays with the remaining members.

> Testnet prototype (Unichain Sepolia). Not investment advice. All return figures are hypothetical.

**Live:** app https://pension-hook.vercel.app · indexer https://pensionhook-production.up.railway.app/totals ·
hook [`0x0B91…30c8`](https://sepolia.uniscan.xyz/address/0x0B91C6B69Eeb725c7B8DbE7b464e6462bE7130c8) ·
vault [`0xe556…b045`](https://sepolia.uniscan.xyz/address/0xe55606d179834ce855936d7E807fFdc99fe3b045) ·
fund router [`0x385E…97F1`](https://sepolia.uniscan.xyz/address/0x385EDe2d40859b6E3D0746be6521D463d20397F1) ·
registry [`0xA6f2…d5f7`](https://sepolia.uniscan.xyz/address/0xA6f20c7159Fb38bC0aac10b74ce5C81F158Fd5f7) ·
fund manager agent [`0x3dd5…106e`](https://sepolia.uniscan.xyz/address/0x3dd5d4d0a537807477E7c3930a7273D1fca2106e)
(all contracts verified; redeployed on 4 Dec 2026 with the hackathon features).

## ETHGlobal Agentic Markets (Continuity Track): built before vs during the event

This project existed before the hackathon. Everything up to the git tag
[`pre-hackathon`](https://github.com/triantafd/PensionHook/tree/pre-hackathon) is **pre-existing work**:

- Contracts: `PensionHook` (v4 hook), `PensionVault`, `MemberRegistry`, `GlidePath`, `DemoClock`, mocks; 73 Foundry
  tests; deployed and verified on Unichain Sepolia.
- Ponder indexer on Railway; React website on Vercel (Home, Join, Swap, My pension, The fund); demo API and
  demo seed/reset script.
- Design made before the event for the new features: [hackathon spec](docs/hackathon-spec.md), mockups, and the
  [video script](docs/video-script.md). No code for them existed before the event.

**Built during the event (3–6 Dec 2026): agents that trade through Uniswap, inside limits the contracts enforce.**

1. **Fund-manager agent** (ours, one for every fund). Each fund drifts from its glide-path target as markets move and
   years pass, and a saving is sometimes kept as cash when a pool is off-price. The agent checks every fund, and when
   one is more than 2% off target (or holds idle cash) it sells the most overweight asset for the most underweight one
   through the Uniswap v4 pools, in parts sized to stay under 0.5% price impact, and writes its reason on-chain.
   *What the agent's key can do is limited by the vault, not by the agent's code:* only `rebalance()`, only
   overweight → underweight and never past the target, at most 1% below the oracle price, one trade per fund per
   cooldown, pausable by the owner. It cannot withdraw or send funds anywhere.
2. **Agent mandates** (yours, optional). A user allows a trading agent once (max % per swap, their fund only, a daily
   volume limit, an expiry). Every swap that agent makes, with its own money, can then save into the user's pension:
   the agent signs the save intent, and the hook checks the mandate on every swap. Revocable at any time. A demo
   trading bot with a simple DCA strategy shows it working.

3. **Tell your agent (an LLM under the mandate).** On My pension you can type one sentence ("change €800 to dollars
   for my trip"). A language model (OpenAI gpt-4o-mini) turns it into one trade plan; you press Run and the demo bot
   executes it under your mandate. Ask for more than your mandate allows ("save 5%") and the swap happens but the
   contract refuses the saving. The model has no keys and signs nothing: it returns a structured plan, the server
   clamps it, and the hook enforces your limits.

The fund manager and the demo bot run every 10 minutes on a schedule (Railway cron), and on demand from the site
("run it now", "let the bot trade").

**How it all fits together:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (diagrams, plain words, code links).
**Security:** [docs/security-review.md](docs/security-review.md) (Uniswap's v4 checklist against our code, and our
findings; not an audit). **Feedback for Uniswap:** [FEEDBACK.md](FEEDBACK.md).

| Built during the event | Where |
| --- | --- |
| `rebalance()`: bounds, oracle guard, cooldown, pause, `Rebalanced` event with the reason | [`PensionVault.rebalance` L427](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/PensionVault.sol#L427), [`_checkDrift` L479](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/PensionVault.sol#L479), [`allocation` L397](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/PensionVault.sol#L397) |
| `FundRouter`: one or two v4 swaps (via USDC) inside one `unlock`, output taken straight to the vault | [`FundRouter.sol` `unlockCallback` L65](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/FundRouter.sol#L65), [`_swapExactIn` L83](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/FundRouter.sol#L83) |
| Mandates in the hook: agent-signed save intents, limits checked per swap | [`setMandate` L233](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/PensionHook.sol#L233), [`_useMandate` L248](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/PensionHook.sol#L248), [`_validIntent` L363](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/PensionHook.sol#L363), [`_mandateSigner` L393](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/src/PensionHook.sol#L393) |
| Tests: 31 new (bounds, abuse cases, two-hop and native routes, oracle guard, mandates), invariants with fuzzed rebalances; 104 in total | [`Rebalance.t.sol`](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/test/Rebalance.t.sol), [`Mandates.t.sol`](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/test/Mandates.t.sol), [`Invariants.t.sol`](https://github.com/triantafd/PensionHook/blob/8c9cf51/contracts/test/invariant/Invariants.t.sol) |
| The fund manager agent (rule-based: reads the vault, waits off-price, sizes by simulated impact) | [`web/api/_agent.ts`](https://github.com/triantafd/PensionHook/blob/8c9cf51/web/api/_agent.ts) |
| Demo trading bot (DCA under mandates), testnet arbitrage stand-in | [`web/api/_demo.ts`](https://github.com/triantafd/PensionHook/blob/8c9cf51/web/api/_demo.ts), [`web/scripts/agent.ts`](https://github.com/triantafd/PensionHook/blob/8c9cf51/web/scripts/agent.ts) |
| Indexer: trades with reasons, agent state, mandates | [`indexer/src/index.ts`](https://github.com/triantafd/PensionHook/blob/8c9cf51/indexer/src/index.ts), [`indexer/src/api/index.ts`](https://github.com/triantafd/PensionHook/blob/8c9cf51/indexer/src/api/index.ts) |
| "Tell your agent": sentence → one structured trade plan (no keys, no signing), mandate required, daily caps | [`web/api/_ai.ts`](https://github.com/triantafd/PensionHook/blob/9f051e1/web/api/_ai.ts), [`web/api/agent-ask.ts`](https://github.com/triantafd/PensionHook/blob/9f051e1/web/api/agent-ask.ts) |
| Website: agent card, holds vs target, agent log (The fund); fund status and "Your agents" (My pension) | [`Fund.tsx`](https://github.com/triantafd/PensionHook/blob/8c9cf51/web/src/pages/Fund.tsx), [`YourAgents.tsx`](https://github.com/triantafd/PensionHook/blob/8c9cf51/web/src/components/YourAgents.tsx) |

**Testnet stand-ins, said plainly:** tokens and price feeds are mocks; there are no arbitrage bots on the testnet, so a
script moves the pools back to the oracle price before the agents run (on mainnet arbitrage does this); the "trading
agent" in the mandates demo is our own DCA bot. The agents' keys live only in Vercel and Railway secrets; in
production they would be a managed signer (KMS, or a smart account with a session key).

### How we used AI

Built with AI pair-programming: Claude (Anthropic), in one long working session.

- **Claude:** drafted most of the code (contracts, tests, indexer, website, agent scripts) from the spec, ran the
  tests and local deployments, made the design mockups and wrote first drafts of the docs. It also ran Uniswap's
  `uniswap-ai` v4 security checklist over the new contract code.
- **In the product:** "Tell your agent" uses OpenAI gpt-4o-mini at run time to turn a sentence into a trade plan.
  That is separate from the AI used to build the project.
- **The author:** the product idea and every product decision (what to build, what to cut, the agents' limits),
  reviewing and testing on the live testnet, all deployments and keys, and the final wording of this README and of
  `FEEDBACK.md`.

## Where the Uniswap v4 integration is (pre-existing code)

| What | Where |
| --- | --- |
| Hook permissions (initialize, swap, return delta) | [`PensionHook.sol#L152`](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L152) |
| Per-pool config and dynamic LP fee | [`setPoolConfig` L164](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L164), [`_afterInitialize` L230](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L230) |
| Signed EIP-712 save intent | [`hashSaveIntent` L201](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L201), [`_validIntent` L294](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L294) |
| `beforeSwap`: take the contribution with a `BeforeSwapDelta`, fee override | [`_beforeSwap` L237](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L237), [`_save` L266](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L266) |
| Member cashback from the LP fee | [`_cashback` L321](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L321) |
| `afterSwap`: nested swaps to USDC and the ETF pools in the same transaction (flash accounting), oracle guard, try/catch | [`_afterSwap` L347](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L347), [`_invest` L374](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L374), [`swapExactIn` L457](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionHook.sol#L457) |
| Vault deposit and withdrawal with penalty | [`PensionVault.deposit` L173](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionVault.sol#L173), [`withdraw` L262](https://github.com/triantafd/PensionHook/blob/pre-hackathon/contracts/src/PensionVault.sol#L262) |

## What’s in this repo

| Path | What it is |
| --- | --- |
| [`contracts/`](contracts/) | Foundry project: hook, vault, registry, glide path, mocks, tests, deploy scripts |
| [`indexer/`](indexer/) | Ponder indexer + REST API ([README](indexer/README.md)) |
| [`web/`](web/) | React + TypeScript + Vite website, demo API and demo script ([README](web/README.md)) |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the hook, vault, agents, mandates and the LLM work, with diagrams and code links |
| [`docs/security-review.md`](docs/security-review.md) | Uniswap's v4 security checklist against our code, and findings |
| [`FEEDBACK.md`](FEEDBACK.md) | Feedback for Uniswap from building this |
| [`docs/hackathon-spec.md`](docs/hackathon-spec.md) | Spec of the hackathon features (fund manager, mandates), written before the event |
| [`ROADMAP.md`](ROADMAP.md) | Checklist of everything to build, by phase, linked to the requirements |
| [`docs/PensionHook.en.md`](docs/PensionHook.en.md) | Analysis, user stories, features, requirements, architecture, tech stack, demo script, risks (English) |
| [`docs/PensionHook.el.md`](docs/PensionHook.el.md) | The same document in Greek |
| [`presentations/pitch/`](presentations/pitch/) | Pitch deck, 17 slides, Greek (`el/`) and English (`en/`) slide sources |
| [`presentations/uniswap-v4-pools/`](presentations/uniswap-v4-pools/) | Briefing deck “Uniswap v4: what pools are and how they work”, PowerPoint and PDF, Greek and English |

## How it works, in one paragraph

Maria, 20, exchanges €2,500 into dollars for a trip. Her 2% contribution (€50) is taken in `beforeSwap` with custom accounting; in `afterSwap` the hook uses it to buy mSPY and mQQQ from the ETF pools inside the same transaction (flash accounting). The pool fee is the same for everyone; for verified members part of it (e.g. 0.01% of the 0.05% currency-pool fee) comes back as cashback, while bots pay the full fee to LPs. A bank card would have taken ~€50 in FX fees; here the €50 is hers.

## Stack

Solidity + Foundry, OpenZeppelin `uniswap-hooks`, Unichain Sepolia · Ponder + Postgres on Railway · React + TypeScript + Vite, wagmi + viem, RainbowKit on Vercel · agents in TypeScript (viem) on Vercel functions + a Railway cron · GitHub Actions CI.

## Getting started

```bash
git clone --recursive https://github.com/triantafd/PensionHook.git
cd PensionHook/contracts && forge test        # contracts
cd ../web && npm ci && npm run build           # website
cd ../indexer && npm ci && npx tsc --noEmit    # indexer
```

Keys: copy `.env.example` to `.env` and use a **new wallet made only for the testnet** (`cast wallet new`). `.env` is git-ignored; never commit a key.
