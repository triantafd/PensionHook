import { isAddress } from "viem";

import { demo, handle, HttpError, ip, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

/** POST /api/verify { address, year }: mock KYC + join the fund of that year (testnet demo). */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { address?: string; year?: number };
    if (!body.address || !isAddress(body.address)) throw new HttpError(400, "A valid wallet address is required.");
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2150) throw new HttpError(400, "Year must be between 2000 and 2150.");
    limit(`verify:${ip(req)}`, 5_000);
    limit(`verify:${body.address.toLowerCase()}`, 10_000);
    return plain(await demo().verify(body.address, year));
  });
}
