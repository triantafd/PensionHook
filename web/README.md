# Website (Vite + React) and demo API

Live: https://pension-hook.vercel.app · five screens: Home, Join (onboarding), Swap, My pension, The fund.

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # type-check + production build
```

Stack: React 19, Vite, Tailwind 4, wagmi 2 + viem, RainbowKit, TanStack Query, react-router.

## Where the data comes from

| What | From |
| --- | --- |
| Contract addresses | `src/deployment.gen.ts`, generated from `contracts/deployments/1301.json` |
| ABIs | `src/abis/*.ts`, generated from the Foundry build |
| Live values (balances, fund value, previews, quotes) | the chain, via wagmi |
| History and totals (latest swaps, activity, LP fees) | the indexer (`VITE_INDEXER_URL`, see `indexer/README.md`) |

After a new contract deploy: `cd contracts && forge build`, then `cd web && npm run gen`, commit, push.

## Environment (Vercel → Settings → Environment Variables)

| Name | Type | Used by |
| --- | --- | --- |
| `VITE_RPC_URL` | Config | the browser. An RPC key limited to the site's domain (e.g. Alchemy with an allowlist) |
| `VITE_WALLETCONNECT_PROJECT_ID` | Config | the browser (QR / mobile wallets). Without it: browser wallets only |
| `VITE_INDEXER_URL` | Config | optional, default the Railway indexer |
| `DEMO_ADMIN_PRIVATE_KEY` | **Secret**, Production only | `/api/*` only. The testnet deployer key. Never `VITE_`-prefixed |
| `DEMO_RPC_URL` | **Secret** | `/api/*` only. An RPC without an Origin allowlist (server calls send no Origin) |

`VITE_` variables are public: they are built into the page.

## Demo API (`api/`, Vercel functions)

| Route | Does |
| --- | --- |
| `POST /api/verify { address, year }` | mock KYC: `MemberRegistry.verify` |
| `POST /api/advance { years }` / `{ toYear }` | demo clock "+5 years" or "jump to my year"; S&P 500 / Nasdaq +10%/year; ETF pools realigned |
| `POST /api/realign` | puts the €/$ and ETH/$ pools back at the feed price (the Swap screen calls it), so the hook's conversion stays inside its 1% guard |

Rate-limited per instance; the admin key never leaves the server.

## Demo state for a presentation

```bash
cd web
npx tsx scripts/demo.ts all     # reset (clock, prices, pools) + seed (demo wallets)
npx tsx scripts/demo.ts reset   # only the reset, e.g. between two runs
```

Reads `PRIVATE_KEY` and `UNICHAIN_SEPOLIA_RPC_URL` from the root `.env`. Creates the demo wallets once in the root
`.env.demo` (git-ignored): **maria** (fresh, 10,000 mEURC, for live onboarding), **bot** (non-member, mETH),
**member1–3** (Fund 2071, a few saving swaps each; member3 then withdraws half early, so "Left by early leavers" shows
the penalty staying with the others). Import `DEMO_MARIA_KEY` into MetaMask for the demo.

`DEMO_CHAIN=31337` runs the same against a local Anvil.
