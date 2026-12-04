import { isAddress, type Address } from "viem";

import { planTrade } from "./_ai.js";
import { demo, handle, HttpError, ip, limit, plain } from "./_env.js";
import { pensionHookAbi } from "../src/abis/pensionHookAbi.js";
import { deployment1301 } from "../src/deployment.gen.js";

export const config = { maxDuration: 30 };

const DAILY = Number(process.env.AI_DAILY_LIMIT ?? 20);
// Best effort per server instance (no database here); the provider's budget limit is the hard cap.
let day = "";
let used = 0;

/**
 * POST /api/agent-ask { owner, text }: the AI agent proposes one trade for `owner`. Only for wallets that
 * gave the demo bot a live mandate; 1 request per 10 s per IP, DAILY requests a day in total.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { owner?: string; text?: string };
    if (!body.owner || !isAddress(body.owner)) throw new HttpError(400, "owner: a wallet address");
    const text = String(body.text ?? "").trim().slice(0, 200);
    if (!text) throw new HttpError(400, "Tell the agent what to do.");

    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) [day, used] = [today, 0];
    if (used >= DAILY) throw new HttpError(429, "The AI agent's requests for today are used up. Try the demo trade instead.");

    const d = demo();
    const [maxBps, vintage, expiry] = await d.pc.readContract({
      abi: pensionHookAbi,
      address: deployment1301.pensionHook as Address,
      functionName: "mandates",
      args: [body.owner as Address, d.trader],
    });
    if (expiry === 0n || Number(expiry) < Date.now() / 1000) throw new HttpError(403, "Allow the demo trading bot first.");

    limit(`ai:${ip(req)}`, 10_000);
    used++;
    const plan = await planTrade(text, Number(maxBps) / 100);
    return plain({ plan, mandateBps: Number(maxBps), vintage: Number(vintage), left: Math.max(0, DAILY - used) });
  });
}
