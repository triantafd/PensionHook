# SwapToRetire — Every swap builds your pension

**SwapToRetire** is a Uniswap v4 hook (contract `PensionHook`) that turns every swap into retirement saving. On each swap it takes a small default contribution (2% on currency, 1% on trading), buys tokenized S&P 500 and Nasdaq **in the same transaction**, and adds a small cashback from the LPs’ fee for verified members. Savings live in a target-date pension vault with a glide path, vesting on cashback and a 10% early-withdrawal penalty that stays with the remaining members.

> Testnet prototype (Unichain Sepolia). Not investment advice. All return figures are hypothetical.

**Live:** app https://pension-hook.vercel.app · indexer https://pensionhook-production.up.railway.app/totals ·
hook [`0x0c03…b0C8`](https://sepolia.uniscan.xyz/address/0x0c035aD60794B8788b55c32B92712319Efa0b0C8) ·
vault [`0x55D8…dF52`](https://sepolia.uniscan.xyz/address/0x55D8090c8485c66b75aD5f77851D231FC06DdF52) ·
registry [`0x68a4…16c8`](https://sepolia.uniscan.xyz/address/0x68a4c1a2d6a05b6739363DBc2D55DC8dC43916c8) (verified).

## ETHGlobal Agentic Markets (Continuity Track): built before vs during the event

This project existed before the hackathon. Everything up to the git tag
[`pre-hackathon`](https://github.com/triantafd/PensionHook/tree/pre-hackathon) is **pre-existing work**:

- Contracts: `PensionHook` (v4 hook), `PensionVault`, `MemberRegistry`, `GlidePath`, `DemoClock`, mocks; 73 Foundry
  tests; deployed and verified on Unichain Sepolia.
- Ponder indexer on Railway; React website on Vercel (Home, Join, Swap, My pension, The fund); demo API and
  demo seed/reset script.
- Design made before the event for the new features: [hackathon spec](docs/hackathon-spec.md), mockups, and the
  [video script](docs/video-script.md). No code for them existed before the event.

**Built during the event (3–6 Dec 2026):** a fund-manager agent that keeps every retirement-year fund on its glide
path and invests idle cash, through Uniswap pools with on-chain limits; and, if time allows, agent mandates
(an agent's swaps save into its owner's pension). See the commits after `pre-hackathon` and the
[hackathon spec](docs/hackathon-spec.md). This section is updated at submission.

Built with AI pair-programming (Claude). Design decisions, testing, deployment and review by the author.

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
| [`ROADMAP.md`](ROADMAP.md) | Checklist of everything to build, by phase, linked to the requirements |
| [`docs/PensionHook.en.md`](docs/PensionHook.en.md) | Analysis, user stories, features, requirements, architecture, tech stack, demo script, risks (English) |
| [`docs/PensionHook.el.md`](docs/PensionHook.el.md) | The same document in Greek |
| [`presentations/pitch/`](presentations/pitch/) | Pitch deck, 17 slides, Greek (`el/`) and English (`en/`) slide sources |
| [`presentations/uniswap-v4-pools/`](presentations/uniswap-v4-pools/) | Briefing deck “Uniswap v4: what pools are and how they work”, PowerPoint and PDF, Greek and English |

## How it works, in one paragraph

Maria, 20, exchanges €2,500 into dollars for a trip. Her 2% contribution (€50) is taken in `beforeSwap` with custom accounting; in `afterSwap` the hook uses it to buy mSPY and mQQQ from the ETF pools inside the same transaction (flash accounting). The pool fee is the same for everyone; for verified members part of it (e.g. 0.01% of the 0.05% currency-pool fee) comes back as cashback, while bots pay the full fee to LPs. A bank card would have taken ~€50 in FX fees; here the €50 is hers.

## Stack

Solidity + Foundry, OpenZeppelin `uniswap-hooks`, Unichain Sepolia · Ponder + Postgres on Railway · React + TypeScript + Vite, wagmi + viem, RainbowKit on Vercel · GitHub Actions CI.

## Getting started

```bash
git clone --recursive https://github.com/triantafd/PensionHook.git
cd PensionHook/contracts && forge test        # contracts
cd ../web && npm ci && npm run build           # website
cd ../indexer && npm ci && npx tsc --noEmit    # indexer
```

Keys: copy `.env.example` to `.env` and use a **new wallet made only for the testnet** (`cast wallet new`). `.env` is git-ignored; never commit a key.
