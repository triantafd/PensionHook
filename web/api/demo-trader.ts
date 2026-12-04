import type { Address } from "viem";
import { isAddress } from "viem";

import { demo, handle, HttpError, ip, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

const DAILY = Number(process.env.TRADER_DAILY_LIMIT ?? 50);
// Best effort per server instance (no database here): keeps the bot's testnet gas from being drained.
let day = "";
let used = 0;

/** GET /api/demo-trader: the demo trading bot's address (to allow it in "Your agents"). */
export async function GET() {
  return handle(async () => ({ bot: demo().trader }));
}

/**
 * POST /api/demo-trader { owner, eur?, direction?, bps? }: the demo trading bot makes one €→$ swap with its own tokens and signs
 * a saving for `owner`. Only works if `owner` gave the bot a mandate; the hook checks the limits on-chain.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as {
      owner?: string;
      eur?: number;
      direction?: "eur_to_usd" | "usd_to_eur";
      bps?: number;
    };
    if (!body.owner || !isAddress(body.owner)) throw new HttpError(400, "owner: a wallet address");
    const eur = Math.min(Math.max(Number(body.eur ?? 1000), 10), 5000);
    limit(`trader:${ip(req)}`, 10_000);
    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) [day, used] = [today, 0];
    if (used >= DAILY) throw new HttpError(429, "The demo bot's trades for today are used up. Its own DCA still runs every 10 minutes.");
    used++;
    try {
      const direction = body.direction === "usd_to_eur" ? "usd_to_eur" : "eur_to_usd";
      const bps = body.bps === undefined ? undefined : Math.min(Math.max(Math.round(Number(body.bps)), 1), 500);
      return plain(await demo().botTrade(body.owner as Address, eur, { direction, bps }));
    } catch (e) {
      const m = (e as Error).message;
      if (m.startsWith("No live mandate")) throw new HttpError(400, m);
      throw e;
    }
  });
}
