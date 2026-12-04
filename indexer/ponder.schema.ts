import { index, onchainTable, primaryKey } from "ponder";

// All "Usd" columns are USD with 18 decimals, as the PensionVault reports them.
// The website converts to € with the EURC feed.

/** One row ("global"): the totals on Home and The fund. */
export const totals = onchainTable("totals", (t) => ({
  id: t.text().primaryKey(),
  savingSwaps: t.integer().notNull(),
  contributedUsd: t.bigint().notNull(),
  cashbackUsd: t.bigint().notNull(),
  withdrawnUsd: t.bigint().notNull(),
  leftByLeaversUsd: t.bigint().notNull(), // penalty + unvested cashback, stays in the funds
  members: t.integer().notNull(),
  clockOffset: t.bigint().notNull(), // DemoClock "+N years", in seconds
}));

/** Verified members (MemberRegistry). */
export const member = onchainTable("member", (t) => ({
  address: t.hex().primaryKey(),
  targetYear: t.integer().notNull(),
  joinedAt: t.bigint().notNull(), // clock time from the registry
  active: t.boolean().notNull(),
  verifiedTx: t.hex().notNull(),
}));

/** One retirement-year fund (vintage). Its live value is read on-chain (vintageValue). */
export const fund = onchainTable("fund", (t) => ({
  vintage: t.integer().primaryKey(),
  depositors: t.integer().notNull(),
  deposits: t.integer().notNull(),
  contributedUsd: t.bigint().notNull(),
  cashbackUsd: t.bigint().notNull(),
  withdrawnUsd: t.bigint().notNull(),
  leftByLeaversUsd: t.bigint().notNull(),
}));

/** A wallet's position in one fund (sums of events; the live value is read on-chain). */
export const position = onchainTable(
  "position",
  (t) => ({
    user: t.hex().notNull(),
    vintage: t.integer().notNull(),
    deposits: t.integer().notNull(),
    contributedUsd: t.bigint().notNull(),
    cashbackUsd: t.bigint().notNull(),
    withdrawnUsd: t.bigint().notNull(),
    penaltyUsd: t.bigint().notNull(),
    forfeitedUsd: t.bigint().notNull(),
    firstAt: t.bigint().notNull(),
    lastAt: t.bigint().notNull(),
  }),
  (t) => ({ pk: primaryKey({ columns: [t.user, t.vintage] }), userIdx: index().on(t.user) }),
);

/** One saving swap (one per transaction): "Latest saving swaps" and the success card. */
export const saving = onchainTable(
  "saving",
  (t) => ({
    txHash: t.hex().primaryKey(),
    user: t.hex().notNull(),
    vintage: t.integer().notNull(),
    poolId: t.hex(),
    inputCurrency: t.hex(),
    swapAmountIn: t.bigint(), // the whole swap the user paid, in input token units
    swapUsd: t.bigint(),
    contributionAmount: t.bigint(), // the saved part, in input token units
    contributionUsd: t.bigint().notNull(),
    cashbackUsd: t.bigint().notNull(),
    etfBought: t.integer().notNull(), // EtfBought events in the tx (2 = S&P 500 + Nasdaq)
    etfFailed: t.integer().notNull(), // EtfPurchaseFailed / ConversionFailed: kept as cash
    timestamp: t.bigint().notNull(),
    blockNumber: t.bigint().notNull(),
  }),
  (t) => ({ userIdx: index().on(t.user), timeIdx: index().on(t.timestamp) }),
);

/** Fee settings of the hooked pools (PoolConfigured). */
export const poolConfig = onchainTable("pool_config", (t) => ({
  poolId: t.hex().primaryKey(),
  baseFee: t.integer().notNull(),
  memberFee: t.integer().notNull(),
  defaultContributionBps: t.integer().notNull(),
}));

/**
 * Every swap on the two hooked pools.
 * kind: "member" (reduced fee), "saver" (saved, full fee), "other" (bots and everyone else),
 * "hook" (the hook converting a saving to USDC).
 */
export const poolSwap = onchainTable(
  "pool_swap",
  (t) => ({
    id: t.text().primaryKey(),
    txHash: t.hex().notNull(),
    poolId: t.hex().notNull(),
    sender: t.hex().notNull(),
    kind: t.text().notNull(),
    fee: t.integer().notNull(), // hundredths of a bip
    inputCurrency: t.hex().notNull(),
    amountIn: t.bigint().notNull(),
    amountInUsd: t.bigint().notNull(),
    lpFeeUsd: t.bigint().notNull(),
    timestamp: t.bigint().notNull(),
  }),
  (t) => ({ txIdx: index().on(t.txHash), kindIdx: index().on(t.kind) }),
);

/** A wallet's history for "Activity" on My pension. */
export const activity = onchainTable(
  "activity",
  (t) => ({
    id: t.text().primaryKey(),
    user: t.hex().notNull(),
    kind: t.text().notNull(), // "joined" | "saving" | "withdrawal" | "left"
    vintage: t.integer(),
    valueUsd: t.bigint(),
    penaltyUsd: t.bigint(),
    forfeitedUsd: t.bigint(),
    txHash: t.hex().notNull(),
    timestamp: t.bigint().notNull(),
  }),
  (t) => ({ userIdx: index().on(t.user) }),
);

/** Withdrawn arrives one log before WithdrawnDetail (which has the vintage). */
export const pendingWithdrawal = onchainTable("pending_withdrawal", (t) => ({
  txHash: t.hex().primaryKey(),
  user: t.hex().notNull(),
  grossUsd: t.bigint().notNull(),
  penaltyUsd: t.bigint().notNull(),
  forfeitedUsd: t.bigint().notNull(),
}));

/** Cashback arrives in beforeSwap, before the user's Swap; the hook took it from the swap input too. */
export const pendingCashback = onchainTable("pending_cashback", (t) => ({
  txHash: t.hex().primaryKey(),
  amount: t.bigint().notNull(), // input token units
}));

/** The fund manager's trades (PensionVault.Rebalanced), for the agent log on The fund and My pension. */
export const rebalance = onchainTable(
  "rebalance",
  (t) => ({
    id: t.text().primaryKey(),
    vintage: t.integer().notNull(),
    sell: t.hex().notNull(),
    buy: t.hex().notNull(),
    amountIn: t.bigint().notNull(),
    amountOut: t.bigint().notNull(),
    valueUsd: t.bigint().notNull(), // oracle value sold
    receivedUsd: t.bigint().notNull(), // oracle value bought
    equityBpsBefore: t.integer().notNull(),
    equityBpsAfter: t.integer().notNull(),
    reason: t.text().notNull(),
    txHash: t.hex().notNull(),
    timestamp: t.bigint().notNull(),
  }),
  (t) => ({ vintageIdx: index().on(t.vintage) }),
);

/** One row ("global"): who the fund manager is and its limits. */
export const agentState = onchainTable("agent_state", (t) => ({
  id: t.text().primaryKey(),
  manager: t.hex().notNull(),
  paused: t.boolean().notNull(),
  cooldown: t.integer().notNull(),
  slippageBps: t.integer().notNull(),
  rebalances: t.integer().notNull(),
}));

/** Mandates: an owner allows an agent to sign saves for them (PensionHook). */
export const mandate = onchainTable(
  "mandate",
  (t) => ({
    owner: t.hex().notNull(),
    agent: t.hex().notNull(),
    maxBps: t.integer().notNull(),
    vintage: t.integer().notNull(),
    dailyVolumeUsd: t.bigint().notNull(),
    expiry: t.bigint().notNull(),
    active: t.boolean().notNull(),
    saves: t.integer().notNull(),
    volumeUsd: t.bigint().notNull(), // swap volume the agent saved on
    setAt: t.bigint().notNull(),
    lastSaveAt: t.bigint(),
  }),
  (t) => ({ pk: primaryKey({ columns: [t.owner, t.agent] }), ownerIdx: index().on(t.owner) }),
);
