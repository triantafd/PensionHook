import { isAddress, type Address } from "viem";

import { demo, handle, HttpError, ip, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

const DAILY = Number(process.env.FAUCET_DAILY_LIMIT ?? 20);
// Best effort per server instance (no database here). Each wallet only gets funds while it has almost none.
let day = "";
let used = 0;

/**
 * POST /api/faucet { address }: testnet funds for a new wallet, so anyone (judges included) can try the app:
 * 0.001 ETH for gas if it has < 0.0005, and 5,000 mEURC / 5,000 mUSDC if it has < 100 of each. At most DAILY wallets a day.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { address?: string };
    if (!body.address || !isAddress(body.address)) throw new HttpError(400, "address: a wallet address");
    limit(`faucet:${ip(req)}`, 10_000);
    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) [day, used] = [today, 0];
    if (used >= DAILY) throw new HttpError(429, "Today's test funds are used up. Try again tomorrow.");
    const out = await demo().fund(body.address as Address);
    if (out.eth || out.eurc || out.usdc) used++;
    return plain(out);
  });
}
