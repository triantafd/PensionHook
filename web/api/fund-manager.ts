import { agent, demo, handle, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

/**
 * POST /api/fund-manager: "Run now". On testnet there are no arbitrage bots, so the demo admin first moves the
 * pools back to the oracle price (what arbitrage does on mainnet); then the agent checks every fund and makes
 * at most one trade per fund. The same code runs every 10 minutes on a schedule (scripts/agent.ts).
 */
export async function POST() {
  return handle(async () => {
    limit("fund-manager", 20_000);
    const arbitrage = await demo().realignAll();
    const run = await agent().run();
    return plain({ arbitrage, ...run });
  });
}
