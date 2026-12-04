import { unichainSepolia } from "viem/chains";
import type { Hex } from "viem";

import { deployment1301 as raw } from "../src/deployment.gen.js";
import { makeDemo, type Deployment } from "./_demo.js";
import { makeAgent } from "./_agent.js";

/** Server-side only. RPC: DEMO_RPC_URL (no Origin allowlist), else the public endpoint. */
export function demo() {
  const pk = process.env.DEMO_ADMIN_PRIVATE_KEY as Hex | undefined;
  if (!pk) throw new HttpError(503, "Demo admin is not configured (DEMO_ADMIN_PRIVATE_KEY).");
  const rpc = process.env.DEMO_RPC_URL ?? "https://sepolia.unichain.org";
  return makeDemo(raw as unknown as Deployment, unichainSepolia, rpc, pk, process.env.DEMO_TRADER_PRIVATE_KEY as Hex | undefined);
}

/** The fund manager agent (FUND_MANAGER_PRIVATE_KEY: its own wallet, only allowed to call vault.rebalance). */
export function agent() {
  const pk = process.env.FUND_MANAGER_PRIVATE_KEY as Hex | undefined;
  if (!pk) throw new HttpError(503, "The fund manager is not configured (FUND_MANAGER_PRIVATE_KEY).");
  const rpc = process.env.DEMO_RPC_URL ?? "https://sepolia.unichain.org";
  return makeAgent(raw as unknown as Deployment, unichainSepolia, rpc, pk);
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Best-effort rate limit (per warm instance). The on-chain checks are the real guard.
const last = new Map<string, number>();
export function limit(key: string, everyMs: number) {
  const now = Date.now();
  const prev = last.get(key) ?? 0;
  if (now - prev < everyMs) throw new HttpError(429, `Too many requests. Try again in ${Math.ceil((everyMs - (now - prev)) / 1000)}s.`);
  last.set(key, now);
}

export function ip(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export async function handle(fn: () => Promise<unknown>): Promise<Response> {
  try {
    const data = await fn();
    return Response.json(data, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const message = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? "error";
    if (status === 500) console.error(e);
    return Response.json({ error: message }, { status });
  }
}

/** JSON-safe: bigints become strings. */
export const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
