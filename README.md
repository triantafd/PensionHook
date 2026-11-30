# SwapToRetire — Every swap builds your pension

**SwapToRetire** is a Uniswap v4 hook (contract `PensionHook`) that turns every swap into retirement saving. On each swap it takes a small default contribution (2% on currency, 1% on trading), buys tokenized S&P 500 and Nasdaq **in the same transaction**, and adds a small cashback from the LPs’ fee for verified members. Savings live in a target-date pension vault with a glide path, vesting on cashback and a 10% early-withdrawal penalty that stays with the remaining members.

> Hackathon project, testnet prototype (Unichain Sepolia). Not investment advice. All return figures are hypothetical.

## What’s in this repo

| Path | What it is |
| --- | --- |
| [`contracts/`](contracts/) | Foundry project: hook, vault, registry, glide path, mocks, tests, deploy scripts |
| [`indexer/`](indexer/) | Ponder indexer (filled in Phase 4) |
| [`web/`](web/) | React + TypeScript + Vite website (filled in Phase 4) |
| [`ROADMAP.md`](ROADMAP.md) | Checklist of everything to build, by phase, linked to the requirements |
| [`docs/PensionHook.en.md`](docs/PensionHook.en.md) | Analysis, user stories, features, requirements, architecture, tech stack, demo script, risks (English) |
| [`docs/PensionHook.el.md`](docs/PensionHook.el.md) | The same document in Greek |
| [`presentations/pitch/`](presentations/pitch/) | Hackathon pitch deck, 17 slides, Greek (`el/`) and English (`en/`) slide sources |
| [`presentations/uniswap-v4-pools/`](presentations/uniswap-v4-pools/) | Briefing deck “Uniswap v4: what pools are and how they work”, PowerPoint and PDF, Greek and English |

## Live versions

| | English | Greek |
| --- | --- | --- |
| Project doc | [Analysis, Requirements & Tech Stack](https://claude.ai/artifact/YG59Vkhb3vBSfjtQYdmqSM) | [Ανάλυση, Requirements & Tech Stack](https://claude.ai/artifact/QwQUjzJnny1LBn5RPhQPob) |
| Pitch deck | [Pitch (EN)](https://claude.ai/artifact/WTbWe3DiTYV6nNdJentjKf) | [Pitch (EL)](https://claude.ai/artifact/2fsVAmececkCoC79h2b7QR) |

The pitch decks are edited in Claude Slides. To present or export them (PowerPoint or PDF), open the live version; the files under `presentations/pitch/` are the slide sources (`deck.json`, `deck.css`, one HTML file per slide).

## How it works, in one paragraph

Maria, 20, exchanges €2,500 into dollars for a trip. Her 2% contribution (€50) is taken in `beforeSwap` with custom accounting; in `afterSwap` the hook uses it to buy mSPY and mQQQ from the ETF pools inside the same transaction (flash accounting). The pool fee is the same for everyone; for verified members part of it (e.g. 0.01% of the 0.05% currency-pool fee) comes back as cashback, while bots pay the full fee to LPs. A bank card would have taken ~€50 in FX fees; here the €50 is hers.

## Planned stack

Solidity + Foundry, OpenZeppelin `uniswap-hooks`, Unichain Sepolia · Ponder + Postgres on Railway · React + TypeScript + Vite, wagmi + viem, RainbowKit on Vercel · GitHub Actions CI.

## Getting started

```bash
git clone --recursive https://github.com/triantafd/PensionHook.git
cd PensionHook/contracts && forge test        # contracts
cd ../web && npm ci && npm run build           # website
cd ../indexer && npm ci && npx tsc --noEmit    # indexer
```

Keys: copy `.env.example` to `.env` and use a **new wallet made only for the testnet** (`cast wallet new`). `.env` is git-ignored; never commit a key.
