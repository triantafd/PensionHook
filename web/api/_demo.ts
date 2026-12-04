/**
 * Demo admin actions (testnet only). Used by the /api functions on Vercel and by tests against Anvil.
 * The admin key comes from DEMO_ADMIN_PRIVATE_KEY (Vercel env, never in the repo or the browser).
 */
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  keccak256,
  maxUint256,
  parseEventLogs,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { demoClockAbi } from "../src/abis/demoClockAbi.js";
import { memberRegistryAbi } from "../src/abis/memberRegistryAbi.js";
import { mockTokenAbi } from "../src/abis/mockTokenAbi.js";
import { poolSwapTestAbi } from "../src/abis/poolSwapTestAbi.js";
import { pensionHookAbi } from "../src/abis/pensionHookAbi.js";
import { pensionVaultAbi } from "../src/abis/pensionVaultAbi.js";
import { encodeHookData, randomNonce, saveTypes } from "../src/lib/saveIntent.js";
import { priceFeedAbi } from "../src/abis/priceFeedAbi.js";

type PoolJson = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address; poolId: Hex };
export type Deployment = Record<string, Address> & {
  poolEURC_USDC: PoolJson;
  poolETH_USDC: PoolJson;
  poolUSDC_SPY: PoolJson;
  poolUSDC_QQQ: PoolJson;
};

const extsloadAbi = [
  { type: "function", name: "extsload", stateMutability: "view", inputs: [{ name: "slot", type: "bytes32" }], outputs: [{ type: "bytes32" }] },
] as const;

const MIN_SQRT_PRICE = 4295128739n;
const MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342n;
const YEAR = 365n * 24n * 3600n;
const MAX_OFFSET = 80n * YEAR;

function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
}

export function makeDemo(d: Deployment, chain: Chain, rpcUrl: string, privateKey: Hex, traderKey?: Hex) {
  const account = privateKeyToAccount(privateKey);
  const pc = createPublicClient({ chain, transport: http(rpcUrl) });
  const wc = createWalletClient({ account, chain, transport: http(rpcUrl) });
  // Demo trading bot: its own wallet (DEMO_TRADER_PRIVATE_KEY); falls back to the admin if not set.
  const trader = traderKey ? privateKeyToAccount(traderKey) : account;
  const twc = traderKey ? createWalletClient({ account: trader, chain, transport: http(rpcUrl) }) : wc;
  const lower = (a: string) => a.toLowerCase();
  const feedOf: Record<string, Address> = {
    [lower(d.mEURC)]: d.feedEURC,
    [lower(d.mUSDC)]: d.feedUSDC,
    [lower(d.mETH)]: d.feedETH,
    [lower(d.mSPY)]: d.feedSPY,
    [lower(d.mQQQ)]: d.feedQQQ,
  };

  async function send(tx: Parameters<typeof wc.writeContract>[0]) {
    const hash = await wc.writeContract(tx);
    const r = await pc.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`tx reverted: ${hash}`);
    return hash;
  }

  const price = async (token: Address) =>
    (await pc.readContract({ abi: priceFeedAbi, address: feedOf[lower(token)]!, functionName: "latestRoundData" }))[1];
  const decimals = async (token: Address) =>
    BigInt(await pc.readContract({ abi: mockTokenAbi, address: token, functionName: "decimals" }));

  async function sqrtPriceOf(pool: PoolJson): Promise<bigint> {
    const slot = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [pool.poolId, 6n]));
    const word = await pc.readContract({ abi: extsloadAbi, address: d.poolManager, functionName: "extsload", args: [slot] });
    return BigInt(word) & ((1n << 160n) - 1n);
  }

  /** Swaps the pool back to the feed price (price limit = feed price). Skips if within `minBps`. */
  async function realign(pool: PoolJson, minBps = 30n) {
    const [p0, p1, d0, d1] = await Promise.all([price(pool.currency0), price(pool.currency1), decimals(pool.currency0), decimals(pool.currency1)]);
    const target = isqrt(((p0 * 10n ** d1) << 192n) / (p1 * 10n ** d0));
    const current = await sqrtPriceOf(pool);
    // price ratio deviation ≈ 2 × sqrt-price deviation
    const devBps = ((current > target ? current - target : target - current) * 20_000n) / target;
    if (current === target || devBps < minBps) return { poolId: pool.poolId, devBps: Number(devBps), swapped: false };

    const zeroForOne = current > target; // price too high: sell token0
    const tokenIn = zeroForOne ? pool.currency0 : pool.currency1;
    const dec = zeroForOne ? d0 : d1;
    const budget = 100_000_000n * 10n ** dec; // far more than needed; the price limit stops the swap
    const bal = await pc.readContract({ abi: mockTokenAbi, address: tokenIn, functionName: "balanceOf", args: [account.address] });
    if (bal < budget) await send({ abi: mockTokenAbi, address: tokenIn, functionName: "mint", args: [account.address, budget] } as never);
    const allowance = await pc.readContract({ abi: mockTokenAbi, address: tokenIn, functionName: "allowance", args: [account.address, d.swapRouter] });
    if (allowance < budget) await send({ abi: mockTokenAbi, address: tokenIn, functionName: "approve", args: [d.swapRouter, maxUint256] } as never);

    const limit = target < MIN_SQRT_PRICE + 1n ? MIN_SQRT_PRICE + 1n : target > MAX_SQRT_PRICE - 1n ? MAX_SQRT_PRICE - 1n : target;
    const hash = await send({
      abi: poolSwapTestAbi,
      address: d.swapRouter,
      functionName: "swap",
      args: [
        { currency0: pool.currency0, currency1: pool.currency1, fee: pool.fee, tickSpacing: pool.tickSpacing, hooks: pool.hooks },
        { zeroForOne, amountSpecified: -budget, sqrtPriceLimitX96: limit },
        { takeClaims: false, settleUsingBurn: false },
        "0x",
      ],
    } as never);
    return { poolId: pool.poolId, devBps: Number(devBps), swapped: true, hash };
  }

  return {
    admin: account.address,
    trader: trader.address,
    pc,
    wc,
    send,
    sqrtPriceOf,
    realign,

    /** Demo reset: clock back to real time, feeds to their deploy prices, all four pools at the feed price. */
    async reset() {
      await send({ abi: demoClockAbi, address: d.demoClock, functionName: "reset" } as never);
      const start: [Address, bigint][] = [
        [d.feedUSDC, 100_000_000n],
        [d.feedEURC, 108_000_000n],
        [d.feedSPY, 60_000_000_000n],
        [d.feedQQQ, 50_000_000_000n],
        [d.feedETH, 300_000_000_000n],
      ];
      for (const [feed, answer] of start) {
        const [, now] = await pc.readContract({ abi: priceFeedAbi, address: feed, functionName: "latestRoundData" });
        if (now !== answer) await send({ abi: priceFeedAbi, address: feed, functionName: "setAnswer", args: [answer] } as never);
      }
      const pools = [];
      for (const p of [d.poolEURC_USDC, d.poolETH_USDC, d.poolUSDC_SPY, d.poolUSDC_QQQ]) pools.push(await realign(p, 0n));
      return pools;
    },

    /** Mock KYC: verified member of the chosen fund. No transaction if already a member of that year. */
    async verify(user: Address, year: number) {
      const m = await pc.readContract({ abi: memberRegistryAbi, address: d.memberRegistry, functionName: "members", args: [user] });
      if (m[0] && Number(m[1]) === year) return { already: true as const };
      const hash = await send({ abi: memberRegistryAbi, address: d.memberRegistry, functionName: "verify", args: [user, year] } as never);
      return { already: false as const, hash };
    },

    /** Testnet stand-in for arbitrage: all four pools back to the feed price if they drifted >0.3%. */
    async realignAll() {
      const out = [];
      for (const p of [d.poolEURC_USDC, d.poolETH_USDC, d.poolUSDC_SPY, d.poolUSDC_QQQ]) out.push(await realign(p));
      return out;
    },

    /**
     * Demo trading bot (testnet stand-in for "your trading agent"): swaps `eur` mEURC → mUSDC with its own
     * tokens and signs a Save intent for `owner`. The hook only accepts it if the owner gave this bot a live
     * mandate, and only within its limits (max %, fund, daily volume).
     */
    async botTrade(owner: Address, eur: number, opts: { direction?: "eur_to_usd" | "usd_to_eur"; bps?: number } = {}) {
      const [maxBps, vintage, expiry] = await pc.readContract({
        abi: pensionHookAbi,
        address: d.pensionHook,
        functionName: "mandates",
        args: [owner, trader.address],
      });
      const now = BigInt(Math.floor(Date.now() / 1000));
      if (expiry === 0n || expiry < now) throw new Error("No live mandate for the demo bot. Allow it first.");
      await realign(d.poolEURC_USDC);

      const direction = opts.direction ?? "eur_to_usd";
      const tokenIn = direction === "eur_to_usd" ? d.mEURC : d.mUSDC;
      const amount = BigInt(Math.round(eur * 100)) * 10n ** 4n; // mEURC and mUSDC have 6 decimals
      // The admin tops the bot up with mock tokens (testnet); the bot pays for the swap itself.
      const bal = await pc.readContract({ abi: mockTokenAbi, address: tokenIn, functionName: "balanceOf", args: [trader.address] });
      if (bal < amount) await send({ abi: mockTokenAbi, address: tokenIn, functionName: "mint", args: [trader.address, amount * 20n] } as never);
      const sendAsBot = async (tx: Parameters<typeof twc.writeContract>[0]) => {
        const hash = await twc.writeContract(tx);
        const r = await pc.waitForTransactionReceipt({ hash });
        if (r.status !== "success") throw new Error(`tx reverted: ${hash}`);
        return r;
      };
      const allowance = await pc.readContract({ abi: mockTokenAbi, address: tokenIn, functionName: "allowance", args: [trader.address, d.swapRouter] });
      if (allowance < amount) await sendAsBot({ abi: mockTokenAbi, address: tokenIn, functionName: "approve", args: [d.swapRouter, maxUint256] } as never);

      // Before/after, for the screen: the owner's pension and the bot's own € and $.
      // Read at fixed blocks (just before the swap's block, and at it), so a load-balanced RPC can't return stale state.
      const snapshot = async (blockNumber: bigint) => {
        const [b, eurBal, usdBal] = await Promise.all([
          pc
            .readContract({ abi: pensionVaultAbi, address: d.pensionVault, functionName: "breakdown", args: [owner, Number(vintage)], blockNumber })
            .catch(() => null),
          pc.readContract({ abi: mockTokenAbi, address: d.mEURC, functionName: "balanceOf", args: [trader.address], blockNumber }),
          pc.readContract({ abi: mockTokenAbi, address: d.mUSDC, functionName: "balanceOf", args: [trader.address], blockNumber }),
        ]);
        return { pensionUsd: b ? (b as readonly bigint[])[0]! : 0n, botEur: eurBal, botUsd: usdBal };
      };

      // The bot signs what it was asked (up to the hook's 5% maximum); the hook decides against the mandate.
      const bps = Math.max(1, Math.min(opts.bps ?? Math.min(Number(maxBps), 200), 500));
      const intent = { user: owner, contributionBps: bps, vintage: Number(vintage), deadline: now + 600n, nonce: randomNonce() };
      const sig = await twc.signTypedData({
        domain: { name: "SwapToRetire", version: "1", chainId: chain.id, verifyingContract: d.pensionHook },
        types: saveTypes,
        primaryType: "Save",
        message: intent,
      });
      const pool = d.poolEURC_USDC;
      const zeroForOne = tokenIn.toLowerCase() === pool.currency0.toLowerCase();
      const receipt = await sendAsBot({
        abi: poolSwapTestAbi,
        address: d.swapRouter,
        functionName: "swap",
        gas: 1_500_000n,
        args: [
          { currency0: pool.currency0, currency1: pool.currency1, fee: pool.fee, tickSpacing: pool.tickSpacing, hooks: pool.hooks },
          { zeroForOne, amountSpecified: -amount, sqrtPriceLimitX96: zeroForOne ? MIN_SQRT_PRICE + 1n : MAX_SQRT_PRICE - 1n },
          { takeClaims: false, settleUsingBurn: false },
          encodeHookData(intent, sig),
        ],
      } as never);

      // What the hook did with the saving: Contributed, or SaveSkipped with a reason (7 = over the mandate).
      const logs = parseEventLogs({ abi: pensionHookAbi, logs: receipt.logs });
      const skipped = logs.find((l) => l.eventName === "SaveSkipped") as { args: { reason: number } } | undefined;
      const saved = logs.some((l) => l.eventName === "Contributed");
      // A lagging RPC node answers "header not found" for a block it hasn't seen yet: retry, and never fail the trade over it.
      const settle = async (blockNumber: bigint) => {
        for (let i = 0; i < 8; i++) {
          try {
            return await snapshot(blockNumber);
          } catch {
            await new Promise((r) => setTimeout(r, 500));
          }
        }
        return null;
      };
      const [before, after] = await Promise.all([settle(receipt.blockNumber - 1n), settle(receipt.blockNumber)]);
      return {
        before,
        after,
        bot: trader.address,
        hash: receipt.transactionHash,
        eur,
        direction,
        bps,
        mandateBps: Number(maxBps),
        vintage: Number(vintage),
        saved,
        skipReason: skipped ? Number(skipped.args.reason) : null,
      };
    },

    /**
     * The demo bot's own strategy (DCA): for every owner who allowed it, swap `eur` mEURC → mUSDC once per run,
     * saving for that owner. Skips an owner whose mandate has no room left today (the hook would skip the saving).
     */
    async botDca(owners: Address[], eur = 250) {
      const [now, [, eurUsd]] = await Promise.all([
        pc.readContract({ abi: demoClockAbi, address: d.demoClock, functionName: "time" }),
        pc.readContract({ abi: priceFeedAbi, address: d.feedEURC, functionName: "latestRoundData" }),
      ]);
      const today = now / 86_400n;
      const valueUsd = BigInt(Math.round(eur * 100)) * eurUsd * 10n ** 8n; // USD, 18 decimals
      const out: { owner: Address; action: "traded" | "skipped"; note: string; hash?: Hex }[] = [];
      for (const owner of owners) {
        const [, vintage, expiry, daily, day, used] = await pc.readContract({
          abi: pensionHookAbi,
          address: d.pensionHook,
          functionName: "mandates",
          args: [owner, trader.address],
        });
        if (expiry === 0n || Number(expiry) < Date.now() / 1000) {
          out.push({ owner, action: "skipped", note: "mandate expired or revoked" });
          continue;
        }
        const usedToday = BigInt(day) === today ? used : 0n;
        if (usedToday + valueUsd > daily) {
          out.push({ owner, action: "skipped", note: "daily limit reached" });
          continue;
        }
        try {
          const r = await this.botTrade(owner, eur);
          out.push({ owner, action: "traded", note: `€${eur} → $, saved ${r.bps / 100}% into Fund ${vintage}`, hash: r.hash as Hex });
        } catch (e) {
          out.push({ owner, action: "skipped", note: ((e as { shortMessage?: string }).shortMessage ?? String(e)).slice(0, 120) });
        }
      }
      return out;
    },

    /**
     * Test funds for a new wallet (testnet): a little ETH for gas if it has almost none, and mock EURC and USDC to swap if it
     * has little. Returns what was sent; nothing if the wallet already has enough.
     */
    async fund(to: Address) {
      const [eth, eurc, usdc] = await Promise.all([
        pc.getBalance({ address: to }),
        pc.readContract({ abi: mockTokenAbi, address: d.mEURC, functionName: "balanceOf", args: [to] }),
        pc.readContract({ abi: mockTokenAbi, address: d.mUSDC, functionName: "balanceOf", args: [to] }),
      ]);
      const out: { eth?: Hex; eurc?: Hex; usdc?: Hex } = {};
      if (eth < 500_000_000_000_000n) {
        const hash = await wc.sendTransaction({ to, value: 1_000_000_000_000_000n } as never);
        const r = await pc.waitForTransactionReceipt({ hash });
        if (r.status !== "success") throw new Error(`tx reverted: ${hash}`);
        out.eth = hash;
      }
      if (eurc < 100_000_000n) {
        out.eurc = await send({ abi: mockTokenAbi, address: d.mEURC, functionName: "mint", args: [to, 5_000_000_000n] } as never);
      }
      if (usdc < 100_000_000n) {
        out.usdc = await send({ abi: mockTokenAbi, address: d.mUSDC, functionName: "mint", args: [to, 5_000_000_000n] } as never);
      }
      return out;
    },

    /** Keeps the hooked pools at the feed price, so the hook's conversion stays inside its 1% guard. */
    async realignHooked() {
      return [await realign(d.poolEURC_USDC), await realign(d.poolETH_USDC)];
    },

    /** "+N years": clock forward, S&P 500 / Nasdaq feeds +10% a year, ETF pools moved to the new prices. */
    async advance(years: number) {
      return this.advanceBy(BigInt(years) * YEAR, years);
    },

    /** Jump to 2 Jan of `year` (penalty-free from 1 Jan), growing prices 10% for each whole year jumped. */
    async advanceTo(year: number) {
      const now = await pc.readContract({ abi: demoClockAbi, address: d.demoClock, functionName: "time" });
      const target = BigInt(Date.UTC(year, 0, 2) / 1000);
      if (target <= now) throw new Error(`The demo clock is already in ${year}.`);
      const by = target - now;
      return this.advanceBy(by, Math.max(1, Math.round(Number(by) / Number(YEAR))));
    },

    async advanceBy(seconds: bigint, years: number) {
      const offset = await pc.readContract({ abi: demoClockAbi, address: d.demoClock, functionName: "offset" });
      if (offset + seconds > MAX_OFFSET) throw new Error("The demo clock would go more than 80 years ahead. Reset it first.");
      const clock = await send({ abi: demoClockAbi, address: d.demoClock, functionName: "advance", args: [seconds] } as never);
      for (const feed of [d.feedSPY, d.feedQQQ]) {
        const [, answer] = await pc.readContract({ abi: priceFeedAbi, address: feed, functionName: "latestRoundData" });
        const next = (answer * 11n ** BigInt(years)) / 10n ** BigInt(years);
        await send({ abi: priceFeedAbi, address: feed, functionName: "setAnswer", args: [next] } as never);
      }
      const pools = [await realign(d.poolUSDC_SPY, 0n), await realign(d.poolUSDC_QQQ, 0n)];
      return { clock, years, pools };
    },
  };
}
