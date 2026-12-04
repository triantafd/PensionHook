/**
 * The fund manager agent: one run. Rule-based, no AI model: every decision follows from on-chain data.
 *
 * For every fund (retirement year) with money in it:
 *   1. Read its mix and its glide-path target from the vault (`allocation`).
 *   2. Act only if it is more than 2% off target, or holds idle assets the hook kept as cash (EURC, ETH).
 *   3. Pick the most overweight asset to sell and the most underweight to buy, at most the smaller gap
 *      (the vault enforces the same rule on-chain).
 *   4. Wait if a pool on the route is more than 1% off the oracle price (on mainnet, arbitrage fixes that).
 *   5. Size the trade: at most MAX_PART_USD, and halved until the simulated price impact is under 0.5%.
 *      Big moves therefore happen in parts, one per fund per run (TWAP).
 *   6. Send `rebalance()` with a plain-English reason, stored in the Rebalanced event.
 *
 * The agent's key can only call `rebalance()`: it cannot withdraw, move funds elsewhere or change limits.
 */
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  keccak256,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { demoClockAbi } from "../src/abis/demoClockAbi.js";
import { pensionVaultAbi } from "../src/abis/pensionVaultAbi.js";
import { priceFeedAbi } from "../src/abis/priceFeedAbi.js";
import { mockTokenAbi } from "../src/abis/mockTokenAbi.js";
import type { Deployment } from "./_demo.js";

const E18 = 10n ** 18n;
const BPS = 10_000n;
const DRIFT_BPS = 200n; // act when equity is more than 2% off target
const IDLE_MIN_USD = 10n * E18; // or when more than $10 sits in an asset with target 0
const MIN_TRADE_USD = 5n * E18;
const MAX_PART_USD = BigInt(process.env.AGENT_MAX_PART_USD ?? "5000") * E18;
const MAX_IMPACT_BPS = 50n; // 0.5% vs the oracle value
const MAX_POOL_OFF_BPS = 100n; // wait if a pool on the route is >1% off the oracle

const extsloadAbi = [
  { type: "function", name: "extsload", stateMutability: "view", inputs: [{ name: "slot", type: "bytes32" }], outputs: [{ type: "bytes32" }] },
] as const;

export type FundReport = {
  vintage: number;
  navUsd: string;
  equityBps: number;
  targetEquityBps: number;
  action: "rebalanced" | "on target" | "cooling down" | "waiting" | "failed";
  note: string;
  tx?: Hex;
};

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

const usd = (v: bigint) => `$${(Number(v / 10n ** 16n) / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const pct = (bps: bigint | number) => `${Math.round(Number(bps) / 100)}%`;

export function makeAgent(d: Deployment, chain: Chain, rpcUrl: string, privateKey: Hex) {
  const account = privateKeyToAccount(privateKey);
  const pc = createPublicClient({ chain, transport: http(rpcUrl) });
  const wc = createWalletClient({ account, chain, transport: http(rpcUrl) });
  const lower = (a: string) => a.toLowerCase();

  const name: Record<string, string> = {
    [lower(d.mUSDC)]: "cash",
    [lower(d.mEURC)]: "euro cash",
    [lower(d.mETH)]: "ETH",
    [lower(d.mSPY)]: "S&P 500",
    [lower(d.mQQQ)]: "Nasdaq",
  };
  const feedOf: Record<string, Address> = {
    [lower(d.mEURC)]: d.feedEURC,
    [lower(d.mUSDC)]: d.feedUSDC,
    [lower(d.mETH)]: d.feedETH,
    [lower(d.mSPY)]: d.feedSPY,
    [lower(d.mQQQ)]: d.feedQQQ,
  };
  const poolOf: Record<string, Deployment["poolEURC_USDC"]> = {
    [lower(d.mEURC)]: d.poolEURC_USDC,
    [lower(d.mETH)]: d.poolETH_USDC,
    [lower(d.mSPY)]: d.poolUSDC_SPY,
    [lower(d.mQQQ)]: d.poolUSDC_QQQ,
  };
  const isEquity = (c: Address) => lower(c) === lower(d.mSPY) || lower(c) === lower(d.mQQQ);

  const vault = { abi: pensionVaultAbi, address: d.pensionVault } as const;

  /** How far a pool's price is from the oracle, in bps. */
  async function poolOffBps(pool: Deployment["poolEURC_USDC"]): Promise<bigint> {
    const read = (t: Address) => pc.readContract({ abi: priceFeedAbi, address: feedOf[lower(t)]!, functionName: "latestRoundData" });
    const dec = (t: Address) => pc.readContract({ abi: mockTokenAbi, address: t, functionName: "decimals" });
    const [[, p0], [, p1], d0, d1, word] = await Promise.all([
      read(pool.currency0),
      read(pool.currency1),
      dec(pool.currency0),
      dec(pool.currency1),
      pc.readContract({
        abi: extsloadAbi,
        address: d.poolManager,
        functionName: "extsload",
        args: [keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [pool.poolId, 6n]))],
      }),
    ]);
    const target = isqrt(((p0 * 10n ** BigInt(d1)) << 192n) / (p1 * 10n ** BigInt(d0)));
    const current = BigInt(word) & ((1n << 160n) - 1n);
    return ((current > target ? current - target : target - current) * 20_000n) / target;
  }

  /** Funds with money in them: years around the demo clock's year. */
  async function fundsWithMoney(): Promise<number[]> {
    const now = await pc.readContract({ abi: demoClockAbi, address: d.demoClock, functionName: "time" });
    const year = new Date(Number(now) * 1000).getUTCFullYear();
    const years = Array.from({ length: 90 }, (_, i) => year - 10 + i);
    const values = await Promise.all(
      years.map((v) => pc.readContract({ ...vault, functionName: "vintageValue", args: [v] }).catch(() => 0n)),
    );
    return years.filter((_, i) => values[i]! > IDLE_MIN_USD);
  }

  async function runFund(vintage: number): Promise<FundReport> {
    const [[cs, values, targets, nav], last, cooldown] = await Promise.all([
      pc.readContract({ ...vault, functionName: "allocation", args: [vintage] }),
      pc.readContract({ ...vault, functionName: "lastRebalance", args: [vintage] }),
      pc.readContract({ ...vault, functionName: "rebalanceCooldown" }),
    ]);
    let eq = 0n;
    let tgtEq = 0n;
    let idle = 0n;
    const gaps = cs.map((c, i) => {
      const target = (nav * targets[i]!) / BPS;
      if (isEquity(c)) {
        eq += values[i]!;
        tgtEq += targets[i]!;
      }
      if (targets[i] === 0n) idle += values[i]!;
      return { c, value: values[i]!, target, excess: values[i]! > target ? values[i]! - target : 0n, short: target > values[i]! ? target - values[i]! : 0n };
    });
    const equityBps = nav === 0n ? 0n : (eq * BPS) / nav;
    const base = { vintage, navUsd: nav.toString(), equityBps: Number(equityBps), targetEquityBps: Number(tgtEq) };
    const drift = equityBps > tgtEq ? equityBps - tgtEq : tgtEq - equityBps;

    if (drift <= DRIFT_BPS && idle <= IDLE_MIN_USD) {
      return { ...base, action: "on target", note: `${pct(equityBps)} stocks, target ${pct(tgtEq)}.` };
    }
    const now = (await pc.getBlock()).timestamp;
    if (last !== 0n && now < last + BigInt(cooldown)) {
      return { ...base, action: "cooling down", note: `Last trade ${Number(now - last)}s ago; one trade per fund every ${cooldown}s.` };
    }

    const sell = gaps.reduce((a, b) => (b.excess > a.excess ? b : a));
    const buy = gaps.reduce((a, b) => (b.short > a.short ? b : a));
    let size = sell.excess < buy.short ? sell.excess : buy.short;
    if (size > MAX_PART_USD) size = MAX_PART_USD;
    if (size < MIN_TRADE_USD) return { ...base, action: "on target", note: "Gap too small to trade." };

    for (const c of [sell.c, buy.c]) {
      const pool = poolOf[lower(c)];
      if (!pool) continue;
      const off = await poolOffBps(pool);
      if (off > MAX_POOL_OFF_BPS) {
        return { ...base, action: "waiting", note: `The ${name[lower(c)]} pool is ${pct(off)} off the oracle price; trying next run.` };
      }
    }

    // Size down until the simulated trade gets at least 99.5% of the oracle value.
    for (let tries = 0; tries < 6 && size >= MIN_TRADE_USD; tries++, size /= 2n) {
      const amountIn = await pc.readContract({ ...vault, functionName: "amountForValue", args: [sell.c, size] });
      const wantOut = await pc.readContract({ ...vault, functionName: "amountForValue", args: [buy.c, size] });
      const remaining = sell.excess < buy.short ? sell.excess : buy.short;
      const parts = Number((remaining + size - 1n) / size);
      const from = name[lower(sell.c)];
      const to = name[lower(buy.c)];
      const why =
        targets[cs.indexOf(sell.c)] === 0n
          ? `${usd(sell.value)} sits in ${from}, which the fund does not hold long term`
          : `${pct(equityBps)} stocks vs target ${pct(tgtEq)}`;
      const reason = `Fund ${vintage}: ${why}. Moving ${usd(size)} ${from} -> ${to}${parts > 1 ? `, part 1 of ~${parts}` : ""}.`;

      let out: bigint;
      try {
        const sim = await pc.simulateContract({ ...vault, account, functionName: "rebalance", args: [vintage, sell.c, buy.c, amountIn, reason] });
        out = sim.result;
        if ((wantOut - out) * BPS > wantOut * MAX_IMPACT_BPS) continue; // too much impact: halve
        const tx = await wc.writeContract(sim.request);
        const r = await pc.waitForTransactionReceipt({ hash: tx });
        if (r.status !== "success") return { ...base, action: "failed", note: "Transaction reverted.", tx };
        return { ...base, action: "rebalanced", note: reason, tx };
      } catch (e) {
        const msg = (e as { shortMessage?: string }).shortMessage ?? String(e);
        if (tries === 5) return { ...base, action: "failed", note: msg.slice(0, 200) };
      }
    }
    return { ...base, action: "waiting", note: "Even a small part would move the price more than 0.5%; trying next run." };
  }

  return {
    address: account.address,

    /** One run over every fund. At most one trade per fund. */
    async run(): Promise<{ agent: Address; at: number; funds: FundReport[] }> {
      const [manager, paused] = await Promise.all([
        pc.readContract({ ...vault, functionName: "manager" }),
        pc.readContract({ ...vault, functionName: "managerPaused" }),
      ]);
      if (lower(manager) !== lower(account.address)) throw new Error(`This key is not the vault's fund manager (${manager}).`);
      if (paused) return { agent: account.address, at: Date.now(), funds: [] };
      const funds: FundReport[] = [];
      for (const v of await fundsWithMoney()) funds.push(await runFund(v)); // sequential: one nonce at a time
      return { agent: account.address, at: Date.now(), funds };
    },
  };
}
