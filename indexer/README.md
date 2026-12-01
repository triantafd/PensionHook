# Indexer (Ponder)

Reads the events of `PensionHook`, `PensionVault`, `MemberRegistry`, `DemoClock` and the `Swap` events of the two hooked
pools, and serves what the website needs. Addresses come from `../contracts/deployments/<chainId>.json`, so there is
nothing to copy by hand after a redeploy.

## What it stores

| Table | Used by | From |
| --- | --- | --- |
| `totals` (one row) | Home, The fund | `Deposited`, `Withdrawn*`, `MemberVerified/Revoked`, `DemoClock.Advanced` |
| `saving` (one per saving swap) | Home "Latest saving swaps", Swap success card | `Cashback`, `Contributed`, `EtfBought`, `EtfPurchaseFailed`, `ConversionFailed`, `Deposited` |
| `member` | Onboarding, The fund | `MemberVerified`, `MemberRevoked`, `TargetYearSet` |
| `position` (wallet × fund) | My pension | `Deposited`, `Withdrawn` + `WithdrawnDetail` |
| `fund` (one per retirement year) | The fund | same |
| `activity` | My pension "Activity" | joined, saving, withdrawal |
| `pool_swap`, `pool_config` | The fund "For LPs" | `PoolManager.Swap` of the hooked pools, `PoolConfigured` |

All `…Usd` values are USD with 18 decimals (as the vault reports them); the site converts to € with the EURC feed.
Live values (a fund's value today, a position's value, vesting) are read on-chain by the site, not stored here.

`pool_swap.kind`: `member` (reduced fee), `saver` (saved without membership, full fee), `other` (bots and everyone
else), `hook` (the hook converting a saving to USDC).

## API

| Route | Returns |
| --- | --- |
| `GET /totals` | saving swaps, contributed, cashback, withdrawn, left by leavers, members, clock offset |
| `GET /latest?limit=5` | latest saving swaps (swap size, saving, cashback, ETFs bought) |
| `GET /saving/:txHash` | one saving swap (404 until indexed) |
| `GET /me/:address` | membership, positions per fund, activity |
| `GET /funds` | per-fund sums and members per target year |
| `GET /lp` | swaps, volume and LP fees by `kind`, plus total cashback |
| `/graphql`, `/sql/*` | Ponder's GraphQL and SQL-over-HTTP for anything else |

Big numbers are returned as strings.

## Run locally against Anvil

```bash
# terminal 1
anvil --block-time 1
# terminal 2 (Anvil's first default key; never a real key)
cd contracts
export PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
forge script script/DeploySwapToRetire.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
forge script script/SmokeSwap.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
# terminal 3
cd indexer && npm install
PONDER_CHAIN_ID=31337 npx ponder dev --schema local
curl localhost:42069/latest
```

## Run against Unichain Sepolia

In the root `.env` (never committed):

```bash
PONDER_CHAIN_ID=1301
PONDER_RPC_URL_1301=https://sepolia.unichain.org
PONDER_START_BLOCK=<block of the deployment>
DATABASE_URL=postgresql://...   # optional locally (Ponder uses an embedded PGlite without it)
```

`PONDER_START_BLOCK`: the block of the first deploy transaction. From your local broadcast file:

```bash
cast to-dec $(jq -r '.receipts[0].blockNumber' contracts/broadcast/DeploySwapToRetire.s.sol/1301/run-latest.json)
```

or open the PensionHook address on Uniscan and take the block of its creation transaction. Starting from 0 also works,
only slower.

```bash
cd indexer
set -a; source ../.env; set +a
npx ponder start --schema swaptoretire
```

## Deploy on Railway

The repo has `railway.json` (root) and `indexer/Dockerfile`, so Railway needs no build or start command.

1. New project → **Deploy from GitHub repo** (this repo), then **Add → Database → PostgreSQL**.
2. Service settings: root directory **empty** (the repo root), no custom build/start command (the `railway.json` sets
   the Dockerfile, the healthcheck `/ready` and restarts).
3. Variables (`RAILWAY_DEPLOYMENT_ID` and `PORT` are set by Railway itself):
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (Add Reference)
   - `PONDER_CHAIN_ID` = `1301`
   - `PONDER_RPC_URL_1301` = an Infura / Alchemy Unichain Sepolia URL (the public one is rate limited)
   - `PONDER_START_BLOCK` = `69201955` (block of the deployment on Unichain Sepolia)
4. Networking → **Generate Domain**; the website reads it as its indexer URL.

`/ready` answers 200 once the backfill from the start block is done, so the first deploy shows "healthy" after a few
minutes. A new schema per deployment means each deploy re-indexes and the old one keeps serving until the new one is
ready.

## After a contract change

```bash
cd contracts && forge build
cd ../indexer && node scripts/abis.mjs   # regenerates abis/*.ts
```
