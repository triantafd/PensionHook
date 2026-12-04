import { db } from "ponder:api";
import schema from "ponder:schema";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { client, count, desc, eq, graphql, sql } from "ponder";

/**
 * Small REST API for the website. All "Usd" values are USD with 18 decimals, as strings.
 * GraphQL (/graphql) and SQL over HTTP (/sql/*) stay available for anything else.
 */
const app = new Hono();
app.use("*", cors());

const json = (c: { body: (b: string, s?: number, h?: Record<string, string>) => Response }, data: unknown) =>
  c.body(
    JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    200,
    { "content-type": "application/json" },
  );

const addr = (a: string) => a.toLowerCase() as `0x${string}`;

/** Home and The fund: saved, cashback, members, left by leavers, clock. */
app.get("/totals", async (c) => {
  const [t] = await db.select().from(schema.totals).where(eq(schema.totals.id, "global"));
  return json(
    c,
    t ?? {
      savingSwaps: 0,
      contributedUsd: 0n,
      cashbackUsd: 0n,
      withdrawnUsd: 0n,
      leftByLeaversUsd: 0n,
      members: 0,
      clockOffset: 0n,
    },
  );
});

/** Home: "Latest saving swaps". */
app.get("/latest", async (c) => {
  const limit = Math.min(Number(c.req.query("limit") ?? 5), 50);
  const rows = await db.select().from(schema.saving).orderBy(desc(schema.saving.timestamp)).limit(limit);
  return json(c, rows);
});

/** Swap success card: the saving made in one transaction. */
app.get("/saving/:tx", async (c) => {
  const [row] = await db.select().from(schema.saving).where(eq(schema.saving.txHash, addr(c.req.param("tx"))));
  return row ? json(c, row) : c.json({ error: "not indexed yet" }, 404);
});

/** My pension: membership, positions per fund, activity. Live values are read on-chain by the site. */
app.get("/me/:address", async (c) => {
  const user = addr(c.req.param("address"));
  const [m] = await db.select().from(schema.member).where(eq(schema.member.address, user));
  const positions = await db.select().from(schema.position).where(eq(schema.position.user, user));
  const history = await db
    .select()
    .from(schema.activity)
    .where(eq(schema.activity.user, user))
    .orderBy(desc(schema.activity.timestamp))
    .limit(50);
  return json(c, { member: m ?? null, positions, activity: history });
});

/** The fund: one row per retirement year. Value and mix are read on-chain (vintageValue, holdings). */
app.get("/funds", async (c) => {
  const rows = await db.select().from(schema.fund).orderBy(schema.fund.vintage);
  const members = await db
    .select({ targetYear: schema.member.targetYear, members: count() })
    .from(schema.member)
    .where(eq(schema.member.active, true))
    .groupBy(schema.member.targetYear);
  return json(c, { funds: rows, membersByYear: members });
});

/** The fund, "For LPs": fees by who paid them. kind = member | saver | other | hook. */
app.get("/lp", async (c) => {
  const rows = await db
    .select({
      kind: schema.poolSwap.kind,
      swaps: count(),
      volumeUsd: sql<string>`coalesce(sum(${schema.poolSwap.amountInUsd}), 0)`,
      lpFeeUsd: sql<string>`coalesce(sum(${schema.poolSwap.lpFeeUsd}), 0)`,
    })
    .from(schema.poolSwap)
    .groupBy(schema.poolSwap.kind);
  const [t] = await db.select().from(schema.totals).where(eq(schema.totals.id, "global"));
  return json(c, { byKind: rows, cashbackUsd: t?.cashbackUsd ?? 0n });
});

/** The fund manager: who it is, its limits, and its latest trades (all funds, or ?vintage=2071). */
app.get("/agent", async (c) => {
  const vintage = Number(c.req.query("vintage") ?? 0);
  const limit = Math.min(Number(c.req.query("limit") ?? 20), 100);
  const [state] = await db.select().from(schema.agentState).where(eq(schema.agentState.id, "global"));
  const q = db.select().from(schema.rebalance);
  const log = await (vintage ? q.where(eq(schema.rebalance.vintage, vintage)) : q)
    .orderBy(desc(schema.rebalance.timestamp))
    .limit(limit);
  return json(c, { state: state ?? null, log });
});

/** "Your agents" on My pension: mandates given by a wallet. */
app.get("/mandates/:owner", async (c) => {
  const rows = await db
    .select()
    .from(schema.mandate)
    .where(eq(schema.mandate.owner, addr(c.req.param("owner"))))
    .orderBy(desc(schema.mandate.setAt));
  return json(c, { mandates: rows });
});

/** The demo trading bot's owners: live mandates given to one agent. */
app.get("/mandates/agent/:agent", async (c) => {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const rows = await db
    .select()
    .from(schema.mandate)
    .where(eq(schema.mandate.agent, addr(c.req.param("agent"))));
  return json(c, { mandates: rows.filter((m) => m.active && m.expiry > now) });
});

app.use("/sql/*", client({ db, schema }));
app.use("/graphql", graphql({ db, schema }));

export default app;
