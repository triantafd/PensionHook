import { ponder, type Context } from "ponder:registry";
import {
  activity,
  agentState,
  fund,
  mandate,
  rebalance,
  member,
  pendingCashback,
  pendingWithdrawal,
  poolConfig,
  poolSwap,
  position,
  saving,
  totals,
} from "ponder:schema";
import type { Address, Hex } from "viem";

import { Erc20Abi } from "../abis/Erc20Abi";
import { PriceFeedAbi } from "../abis/PriceFeedAbi";
import { deployment, feedOf, fundRouterAddress, hookAddress } from "./deployment";

const GLOBAL = "global";

// ------------------------------------------------------------------ helpers

async function bumpTotals(context: Context, patch: Partial<Record<keyof typeof totals.$inferSelect, bigint | number>>) {
  await context.db
    .insert(totals)
    .values({
      id: GLOBAL,
      savingSwaps: 0,
      contributedUsd: 0n,
      cashbackUsd: 0n,
      withdrawnUsd: 0n,
      leftByLeaversUsd: 0n,
      members: 0,
      clockOffset: 0n,
    })
    .onConflictDoNothing();
  await context.db.update(totals, { id: GLOBAL }).set((row) => {
    const next: Record<string, bigint | number> = {};
    for (const [k, v] of Object.entries(patch)) {
      const cur = row[k as keyof typeof row];
      next[k] = typeof v === "bigint" ? (cur as bigint) + v : (cur as number) + (v as number);
    }
    return next;
  });
}

async function ensureFund(context: Context, vintage: number) {
  await context.db
    .insert(fund)
    .values({
      vintage,
      depositors: 0,
      deposits: 0,
      contributedUsd: 0n,
      cashbackUsd: 0n,
      withdrawnUsd: 0n,
      leftByLeaversUsd: 0n,
    })
    .onConflictDoNothing();
}

const decimalsCache = new Map<Address, number>();

/** USD value (18 decimals) of `amount` of `token`, at the event's block, from the mock Chainlink feeds. */
async function usdValue(context: Context, token: Address, amount: bigint): Promise<bigint> {
  const t = token.toLowerCase() as Address;
  const feed = feedOf[t];
  if (!feed || amount === 0n) return 0n;
  let dec = decimalsCache.get(t);
  if (dec === undefined) {
    dec = await context.client.readContract({ abi: Erc20Abi, address: t, functionName: "decimals" });
    decimalsCache.set(t, dec);
  }
  const [, answer] = await context.client.readContract({
    abi: PriceFeedAbi,
    address: feed,
    functionName: "latestRoundData",
  });
  // amount * price(1e8) scaled to 1e18
  return (amount * answer * 10n ** 10n) / 10n ** BigInt(dec);
}

// ------------------------------------------------------------------ PensionHook

ponder.on("PensionHook:PoolConfigured", async ({ event, context }) => {
  const row = {
    baseFee: Number(event.args.baseFee),
    memberFee: Number(event.args.memberFee),
    defaultContributionBps: Number(event.args.defaultContributionBps),
  };
  await context.db
    .insert(poolConfig)
    .values({ poolId: event.args.poolId, ...row })
    .onConflictDoUpdate(row);
});

ponder.on("PensionHook:Cashback", async ({ event, context }) => {
  await context.db
    .insert(pendingCashback)
    .values({ txHash: event.transaction.hash, amount: event.args.amount })
    .onConflictDoUpdate((row) => ({ amount: row.amount + event.args.amount }));
});

/** First event of afterSwap: the user's own Swap is the log right before it. */
ponder.on("PensionHook:Contributed", async ({ event, context }) => {
  const swapId = `${event.transaction.hash}-${event.log.logIndex - 1}`;
  const userSwap = await context.db.find(poolSwap, { id: swapId });
  const cb = await context.db.find(pendingCashback, { txHash: event.transaction.hash });
  if (cb) await context.db.delete(pendingCashback, { txHash: cb.txHash });
  // The pool only sees what is left after the hook took the saving and the cashback:
  // add both back for "You swapped €2,500".
  const taken = event.args.amount + (cb?.amount ?? 0n);
  if (userSwap && userSwap.kind === "other") {
    await context.db.update(poolSwap, { id: swapId }).set({ kind: "saver" });
  }

  await context.db
    .insert(saving)
    .values({
      txHash: event.transaction.hash,
      user: event.args.user,
      vintage: Number(event.args.vintage),
      poolId: event.args.poolId,
      inputCurrency: event.args.currency,
      swapAmountIn: userSwap ? userSwap.amountIn + taken : null,
      swapUsd: userSwap ? userSwap.amountInUsd + (await usdValue(context, event.args.currency, taken)) : null,
      contributionAmount: event.args.amount,
      contributionUsd: 0n,
      cashbackUsd: 0n,
      etfBought: 0,
      etfFailed: 0,
      timestamp: event.block.timestamp,
      blockNumber: event.block.number,
    })
    .onConflictDoNothing();
});

ponder.on("PensionHook:EtfBought", async ({ event, context }) => {
  const row = await context.db.find(saving, { txHash: event.transaction.hash });
  if (row) await context.db.update(saving, { txHash: row.txHash }).set({ etfBought: row.etfBought + 1 });
});

ponder.on("PensionHook:EtfPurchaseFailed", async ({ event, context }) => {
  const row = await context.db.find(saving, { txHash: event.transaction.hash });
  if (row) await context.db.update(saving, { txHash: row.txHash }).set({ etfFailed: row.etfFailed + 1 });
});

ponder.on("PensionHook:ConversionFailed", async ({ event, context }) => {
  const row = await context.db.find(saving, { txHash: event.transaction.hash });
  if (row) await context.db.update(saving, { txHash: row.txHash }).set({ etfFailed: row.etfFailed + 2 });
});

// ------------------------------------------------------------------ PoolManager (hooked pools only)

ponder.on("PoolManager:Swap", async ({ event, context }) => {
  const { id: poolId, sender, amount0, amount1, fee } = event.args;
  // Amounts are the swapper's deltas: the negative one is what was paid in.
  const zeroForOne = amount0 < 0n;
  const amountIn = zeroForOne ? -amount0 : -amount1;
  const inputCurrency = inputCurrencyOf(poolId, zeroForOne);
  const amountInUsd = await usdValue(context, inputCurrency, amountIn);

  const cfg = await context.db.find(poolConfig, { poolId });
  let kind = "other";
  if (sender.toLowerCase() === hookAddress) kind = "hook";
  else if (sender.toLowerCase() === fundRouterAddress) kind = "fund"; // the fund manager rebalancing
  else if (cfg && cfg.memberFee < cfg.baseFee && fee === cfg.memberFee) kind = "member";

  await context.db.insert(poolSwap).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    txHash: event.transaction.hash,
    poolId,
    sender,
    kind,
    fee,
    inputCurrency,
    amountIn,
    amountInUsd,
    lpFeeUsd: (amountInUsd * BigInt(fee)) / 1_000_000n,
    timestamp: event.block.timestamp,
  });
});

type PoolJson = { poolId: Hex; currency0: Address; currency1: Address };
const pools = [deployment.poolEURC_USDC, deployment.poolETH_USDC] as unknown as PoolJson[];
function inputCurrencyOf(poolId: Hex, zeroForOne: boolean): Address {
  const p = pools.find((x) => x.poolId.toLowerCase() === poolId.toLowerCase());
  if (!p) throw new Error(`unknown pool ${poolId}`);
  return zeroForOne ? p.currency0 : p.currency1;
}

// ------------------------------------------------------------------ PensionVault

ponder.on("PensionVault:Deposited", async ({ event, context }) => {
  const { user, vintage: v, contributionValue, cashbackValue } = event.args;
  const vintage = Number(v);
  const ts = event.block.timestamp;

  await context.db
    .update(saving, { txHash: event.transaction.hash })
    .set({ contributionUsd: contributionValue, cashbackUsd: cashbackValue })
    .catch(() => undefined); // a deposit without Contributed should not happen; ignore if it does

  await ensureFund(context, vintage);
  const existing = await context.db.find(position, { user, vintage });
  if (existing) {
    await context.db.update(position, { user, vintage }).set({
      deposits: existing.deposits + 1,
      contributedUsd: existing.contributedUsd + contributionValue,
      cashbackUsd: existing.cashbackUsd + cashbackValue,
      lastAt: ts,
    });
  } else {
    await context.db.insert(position).values({
      user,
      vintage,
      deposits: 1,
      contributedUsd: contributionValue,
      cashbackUsd: cashbackValue,
      withdrawnUsd: 0n,
      penaltyUsd: 0n,
      forfeitedUsd: 0n,
      firstAt: ts,
      lastAt: ts,
    });
  }
  await context.db.update(fund, { vintage }).set((f) => ({
    depositors: f.depositors + (existing ? 0 : 1),
    deposits: f.deposits + 1,
    contributedUsd: f.contributedUsd + contributionValue,
    cashbackUsd: f.cashbackUsd + cashbackValue,
  }));
  await bumpTotals(context, { savingSwaps: 1, contributedUsd: contributionValue, cashbackUsd: cashbackValue });

  await context.db.insert(activity).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    user,
    kind: "saving",
    vintage,
    valueUsd: contributionValue + cashbackValue,
    txHash: event.transaction.hash,
    timestamp: ts,
  });
});

ponder.on("PensionVault:Withdrawn", async ({ event, context }) => {
  await context.db.insert(pendingWithdrawal).values({
    txHash: event.transaction.hash,
    user: event.args.user,
    grossUsd: event.args.gross,
    penaltyUsd: event.args.penalty,
    forfeitedUsd: event.args.forfeited,
  });
});

ponder.on("PensionVault:WithdrawnDetail", async ({ event, context }) => {
  const w = await context.db.find(pendingWithdrawal, { txHash: event.transaction.hash });
  if (!w) return;
  await context.db.delete(pendingWithdrawal, { txHash: w.txHash });

  const vintage = Number(event.args.vintage);
  const left = w.penaltyUsd + w.forfeitedUsd;
  const paid = w.grossUsd - left;

  await ensureFund(context, vintage);
  await context.db.update(fund, { vintage }).set((f) => ({
    withdrawnUsd: f.withdrawnUsd + paid,
    leftByLeaversUsd: f.leftByLeaversUsd + left,
  }));
  const p = await context.db.find(position, { user: w.user, vintage });
  if (p) {
    await context.db.update(position, { user: w.user, vintage }).set({
      withdrawnUsd: p.withdrawnUsd + paid,
      penaltyUsd: p.penaltyUsd + w.penaltyUsd,
      forfeitedUsd: p.forfeitedUsd + w.forfeitedUsd,
      lastAt: event.block.timestamp,
    });
  }
  await bumpTotals(context, { withdrawnUsd: paid, leftByLeaversUsd: left });

  await context.db.insert(activity).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    user: w.user,
    kind: "withdrawal",
    vintage,
    valueUsd: paid,
    penaltyUsd: w.penaltyUsd,
    forfeitedUsd: w.forfeitedUsd,
    txHash: event.transaction.hash,
    timestamp: event.block.timestamp,
  });
});

// ------------------------------------------------------------------ MemberRegistry

ponder.on("MemberRegistry:MemberVerified", async ({ event, context }) => {
  const { user, targetYear, joinedAt } = event.args;
  const before = await context.db.find(member, { address: user });
  await context.db
    .insert(member)
    .values({
      address: user,
      targetYear: Number(targetYear),
      joinedAt: BigInt(joinedAt),
      active: true,
      verifiedTx: event.transaction.hash,
    })
    .onConflictDoUpdate({ targetYear: Number(targetYear), active: true });
  if (!before?.active) await bumpTotals(context, { members: 1 });

  await context.db.insert(activity).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    user,
    kind: "joined",
    vintage: Number(targetYear),
    txHash: event.transaction.hash,
    timestamp: event.block.timestamp,
  });
});

ponder.on("MemberRegistry:MemberRevoked", async ({ event, context }) => {
  const before = await context.db.find(member, { address: event.args.user });
  if (!before?.active) return;
  await context.db.update(member, { address: event.args.user }).set({ active: false });
  await bumpTotals(context, { members: -1 });
});

ponder.on("MemberRegistry:TargetYearSet", async ({ event, context }) => {
  const before = await context.db.find(member, { address: event.args.user });
  if (before) {
    await context.db.update(member, { address: event.args.user }).set({ targetYear: Number(event.args.targetYear) });
  }
});

// ------------------------------------------------------------------ DemoClock

ponder.on("DemoClock:Advanced", async ({ event, context }) => {
  await bumpTotals(context, {});
  await context.db.update(totals, { id: GLOBAL }).set({ clockOffset: event.args.newOffset });
});

// ------------------------------------------------------------------ Fund manager (agent)

const AGENT = "global";

async function ensureAgent(context: Context) {
  await context.db
    .insert(agentState)
    .values({
      id: AGENT,
      manager: "0x0000000000000000000000000000000000000000",
      paused: false,
      cooldown: 86_400,
      slippageBps: 100,
      rebalances: 0,
    })
    .onConflictDoNothing();
}

ponder.on("PensionVault:ManagerSet", async ({ event, context }) => {
  await ensureAgent(context);
  await context.db.update(agentState, { id: AGENT }).set({ manager: event.args.manager });
});

ponder.on("PensionVault:ManagerPaused", async ({ event, context }) => {
  await ensureAgent(context);
  await context.db.update(agentState, { id: AGENT }).set({ paused: event.args.paused });
});

ponder.on("PensionVault:RebalanceParamsSet", async ({ event, context }) => {
  await ensureAgent(context);
  await context.db
    .update(agentState, { id: AGENT })
    .set({ cooldown: Number(event.args.cooldown), slippageBps: Number(event.args.slippageBps) });
});

ponder.on("PensionVault:Rebalanced", async ({ event, context }) => {
  const a = event.args;
  await context.db.insert(rebalance).values({
    id: `${event.transaction.hash}-${event.log.logIndex}`,
    vintage: Number(a.vintage),
    sell: a.sell,
    buy: a.buy,
    amountIn: a.amountIn,
    amountOut: a.amountOut,
    valueUsd: await usdValue(context, a.sell, a.amountIn),
    receivedUsd: await usdValue(context, a.buy, a.amountOut),
    equityBpsBefore: Number(a.equityBpsBefore),
    equityBpsAfter: Number(a.equityBpsAfter),
    reason: a.reason,
    txHash: event.transaction.hash,
    timestamp: event.block.timestamp,
  });
  await ensureAgent(context);
  await context.db.update(agentState, { id: AGENT }).set((r) => ({ rebalances: r.rebalances + 1 }));
});

// ------------------------------------------------------------------ Mandates (agents saving for an owner)

ponder.on("PensionHook:MandateSet", async ({ event, context }) => {
  const a = event.args;
  const row = {
    maxBps: Number(a.maxBps),
    vintage: Number(a.vintage),
    dailyVolumeUsd: a.dailyVolumeUsd,
    expiry: a.expiry,
    active: true,
    setAt: event.block.timestamp,
  };
  await context.db
    .insert(mandate)
    .values({ owner: a.owner, agent: a.agent, saves: 0, volumeUsd: 0n, ...row })
    .onConflictDoUpdate(row);
});

ponder.on("PensionHook:MandateRevoked", async ({ event, context }) => {
  const key = { owner: event.args.owner, agent: event.args.agent };
  if (await context.db.find(mandate, key)) await context.db.update(mandate, key).set({ active: false });
});

ponder.on("PensionHook:AgentSaved", async ({ event, context }) => {
  const key = { owner: event.args.owner, agent: event.args.agent };
  if (!(await context.db.find(mandate, key))) return;
  await context.db.update(mandate, key).set((r) => ({
    saves: r.saves + 1,
    volumeUsd: r.volumeUsd + event.args.swapVolumeUsd,
    lastSaveAt: event.block.timestamp,
  }));
});
