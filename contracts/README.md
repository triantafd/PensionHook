# SwapToRetire contracts

Foundry project (solc 0.8.26, Cancun) on the Uniswap `v4-template` layout with OpenZeppelin `uniswap-hooks`.

```bash
forge build
forge test                                   # 73 tests: unit, fuzz, invariant
forge snapshot --match-contract GasTest      # refresh .gas-snapshot
```

## Live on Unichain Sepolia (chain 1301)

Deployed 30 Nov 2026. PensionHook, PensionVault and MemberRegistry are verified on Uniscan. All addresses and pool keys: [`deployments/1301.json`](deployments/1301.json).

| Contract | Address |
| --- | --- |
| PensionHook | [`0x0c035aD60794B8788b55c32B92712319Efa0b0C8`](https://sepolia.uniscan.xyz/address/0x0c035aD60794B8788b55c32B92712319Efa0b0C8) |
| PensionVault | [`0x55D8090c8485c66b75aD5f77851D231FC06DdF52`](https://sepolia.uniscan.xyz/address/0x55D8090c8485c66b75aD5f77851D231FC06DdF52) |
| MemberRegistry | [`0x68a4c1a2d6a05b6739363DBc2D55DC8dC43916c8`](https://sepolia.uniscan.xyz/address/0x68a4c1a2d6a05b6739363DBc2D55DC8dC43916c8) |
| GlidePath | [`0xD7AB043b60f767a126C475240a9284a33Fe390e3`](https://sepolia.uniscan.xyz/address/0xD7AB043b60f767a126C475240a9284a33Fe390e3) |
| DemoClock | [`0x05F4cF1b2a81319C4A6C0b65b392b61F570CA4b3`](https://sepolia.uniscan.xyz/address/0x05F4cF1b2a81319C4A6C0b65b392b61F570CA4b3) |
| Router (PoolSwapTest) | [`0xf65d02c976da6Ff930f4071d692607Bb5C3E02F5`](https://sepolia.uniscan.xyz/address/0xf65d02c976da6Ff930f4071d692607Bb5C3E02F5) |
| V4Quoter | [`0x321f010465513AE7590e07b8C8Efd0A5C539D944`](https://sepolia.uniscan.xyz/address/0x321f010465513AE7590e07b8C8Efd0A5C539D944) |
| PoolManager (Uniswap) | [`0x00B036B58a818B1BC34d502D3fE730Db729e62AC`](https://sepolia.uniscan.xyz/address/0x00B036B58a818B1BC34d502D3fE730Db729e62AC) |
| mUSDC | [`0xE2AA4350F26cF4e1F195337374E51321Bea5735a`](https://sepolia.uniscan.xyz/address/0xE2AA4350F26cF4e1F195337374E51321Bea5735a) |
| mEURC | [`0xd9FF2F15CE4f5038489606A4866BE94b22A70B4e`](https://sepolia.uniscan.xyz/address/0xd9FF2F15CE4f5038489606A4866BE94b22A70B4e) |
| mSPY | [`0x4D76012e6BfF3302b3aDdb75C3ECABf585096fb1`](https://sepolia.uniscan.xyz/address/0x4D76012e6BfF3302b3aDdb75C3ECABf585096fb1) |
| mQQQ | [`0xc34d3c76C77D919845b0F338bEA53C76c70acf91`](https://sepolia.uniscan.xyz/address/0xc34d3c76C77D919845b0F338bEA53C76c70acf91) |
| mETH | [`0xcDc9E735d318d565917A451886987DAd36e9710D`](https://sepolia.uniscan.xyz/address/0xcDc9E735d318d565917A451886987DAd36e9710D) |

Smoke test on the live chain (`SmokeSwap.s.sol`): 2,500 mEURC → mUSDC with a signed Save intent. Quoter said 2,637.70
mUSDC, the swap paid exactly 2,637.70 mUSDC, and $53.66 went into Fund 2071 as mSPY / mQQQ / mUSDC in the same
transaction (768,576 gas). Full deploy: 20.1M gas.

## Deploy to Unichain Sepolia

Why not Ethereum Sepolia: since 6 Oct 2026 Sepolia runs the Glamsterdam fork, whose EIP-8037 reprices state creation.
No released Foundry (stable 1.5.1, nightly 1.6.0) simulates it, so forge sets gas limits that are too low and every
contract creation runs out of gas on-chain. Unichain Sepolia (chain 1301, Uniswap's L2, v4 deployed) is not affected.

1. Use a wallet made only for testnets (never one with real funds). Put its key in `../.env` as `PRIVATE_KEY=0x…`
   (the file is git-ignored; add the `0x` if your wallet shows the key without it).
2. Get Unichain Sepolia ETH: a faucet (Alchemy, QuickNode) or bridge Sepolia ETH (Superbridge, or send to the
   canonical bridge `0xea58fcA6849d79EAd1f26608855c2D6407d54Ce2` on Sepolia). ~0.05 ETH is plenty.
3. Set `UNICHAIN_SEPOLIA_RPC_URL` in `../.env`, then, from the repo root:

```bash
cd contracts
set -a; source ../.env; set +a       # load AND export the root .env (Foundry only auto-reads contracts/.env)
cast balance $(cast wallet address --private-key $PRIVATE_KEY) --ether --rpc-url unichain_sepolia
forge script script/DeploySwapToRetire.s.sol --rpc-url unichain_sepolia --broadcast --slow
forge script script/SmokeSwap.s.sol --rpc-url unichain_sepolia --broadcast --slow   # signed 2,500 mEURC swap
```

`--slow` sends one transaction at a time and stops at the first failure. If a run stops halfway, re-run with
`--resume`.

Verify on Uniscan with a free etherscan.io API key (`ETHERSCAN_API_KEY` in `../.env`; Etherscan's API covers chain
1301). Blockscout's free API rate-limits a full 18-contract run and failed on the v4 test routers.

```bash
for c in \
  "<hook address> src/PensionHook.sol:PensionHook" \
  "<vault address> src/PensionVault.sol:PensionVault" \
  "<registry address> src/MemberRegistry.sol:MemberRegistry"
do
  set -- $c
  forge verify-contract $1 $2 --chain 1301 --rpc-url unichain_sepolia --guess-constructor-args --watch \
    --verifier etherscan --etherscan-api-key $ETHERSCAN_API_KEY
done
```

`DeploySwapToRetire` mines the hook address (HookMiner + CREATE2), deploys mocks and feeds, clock, glide path, vault,
registry and hook, wires them, creates and seeds the four pools ($1M per side) and writes every address and pool key to
`deployments/<chainId>.json` (`deployments/1301.json`: commit it, the indexer and the website read it). It uses
Uniswap's PoolManager for the chain (from hookmate) and deploys its own `PoolSwapTest` router (passes `hookData`) and
`V4Quoter`. On a local chain (31337) it also deploys a PoolManager, so the same commands work against `anvil` (Plan B).

Testnet choice: the crypto pool is **mETH/mUSDC** (mock ETH with the ETH/USD feed) instead of native ETH, so it can be
seeded deeply without faucet ETH. Native ETH is supported by the hook and vault (see the tests).

## Contracts

| Contract | What it does |
| --- | --- |
| `PensionHook` | The v4 hook. `beforeSwap`: checks the EIP-712 `Save` signature in `hookData`, takes the contribution (pool default 2% / 1%, or the signed setting, max 5%) with custom accounting, and for verified members lowers the LP fee and keeps the difference as cashback. `afterSwap`: converts to USDC on the same pool if needed, buys mSPY / mQQQ on the ETF pools per the glide path (oracle slippage limit) and sends everything from the PoolManager to the vault. Invalid or missing `hookData` ⇒ normal swap. |
| `PensionVault` | Per-vintage sub-funds with NAV-priced shares; contribution and cashback shares tracked separately. Withdraw any time, in kind; cashback vests 20%/year; 10% penalty before the target year; penalty and unvested cashback stay with the remaining members. |
| `MemberRegistry` | Mock KYC (one verified wallet per person), retirement year, cashback volume per calendar year with a cap ($50k default). |
| `GlidePath` | Target mix by years to the chosen retirement year: 90% equity (≥ 45 years) → 35% (target year); equity 60% mSPY / 40% mQQQ; rest in USDC. |
| `DemoClock` | `block.timestamp` + an owner-set offset (“+5 years”); refuses to move on mainnet. |
| `mocks/` | `MockToken` (mUSDC, mEURC, mSPY, mQQQ with a capped faucet) and `MockPriceFeed` (Chainlink `AggregatorV3Interface`, 8 decimals). |

All admin parameters are configurable within hard bounds (fees ≤ 1%, member fee ≤ base fee, contribution ≤ 5%, penalty ≤ 20%, vesting 1–10 years, slippage ≤ 10%, cap ≤ $1M). Contracts are not upgradeable.

### hookData

```solidity
struct SaveIntent { address user; uint16 contributionBps; uint16 vintage; uint256 deadline; uint256 nonce; }
hookData = abi.encode(SaveIntent, bytes signature)   // EIP-712 domain: name "SwapToRetire", version "1"
// Save(address user,uint16 contributionBps,uint16 vintage,uint256 deadline,uint256 nonce)
// contributionBps = 65535 ⇒ use the pool default (2% currency, 1% crypto)
```

Nonces are unordered (any unused number). Exact-input swaps only.

## Gas (`.gas-snapshot`)

Same €2,500 EURC → USDC swap through `PoolSwapTest`, warm pools:

| Swap | Gas | Extra |
| --- | --- | --- |
| Plain (no hookData) | 129,483 | — |
| With saving (EURC → USDC conversion + mSPY + mQQQ) | 526,668 | +397k |
| With saving + cashback (registry lookup) | 590,022 | +461k |
| USDC input with saving (no conversion) | 504,699 | +375k |

The extra cost is the nested swaps (same-pool conversion and two ETF pools), the oracle reads and the vault deposit. At testnet/L2 gas prices this is cents; on mainnet, a batched purchase would be the cheaper design.

## Key tests

- `test/spike/NestedSwapSpike.t.sol`: the risky part, proven first: nested swaps from `afterSwap` in the same transaction.
- `test/PensionHook.t.sol`: the trip example, FR7 fallbacks (no/bad/expired/replayed/malformed hookData), free retirement year, failed purchase stays in USDC.
- `test/Cashback.t.sol`: €0.25 on €2,500, same output for members and non-members, yearly cap.
- `test/PensionVault.t.sol`: vesting, penalty, US12 (what leavers leave goes to those who stay).
- `test/QuoteAndGas.t.sol`: fuzzed **quote = execution** via the V4 Quoter, gas snapshot.
- `test/invariant/Invariants.t.sol`: sum of shares = total shares, sum of member values = vault value, holdings backed by balances, hook holds nothing.
