import type { Address } from "viem";
import { isAddress } from "viem";

import { demo, handle, HttpError, ip, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

/** GET /api/demo-trader: the demo trading bot's address (to allow it in "Your agents"). */
export async function GET() {
  return handle(async () => ({ bot: demo().trader }));
}

/**
 * POST /api/demo-trader { owner, eur? }: the demo trading bot makes one €→$ swap with its own tokens and signs
 * a saving for `owner`. Only works if `owner` gave the bot a mandate; the hook checks the limits on-chain.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { owner?: string; eur?: number };
    if (!body.owner || !isAddress(body.owner)) throw new HttpError(400, "owner: a wallet address");
    const eur = Math.min(Math.max(Number(body.eur ?? 1000), 10), 5000);
    limit(`trader:${ip(req)}`, 10_000);
    try {
      return plain(await demo().botTrade(body.owner as Address, eur));
    } catch (e) {
      const m = (e as Error).message;
      if (m.startsWith("No live mandate")) throw new HttpError(400, m);
      throw e;
    }
  });
}
