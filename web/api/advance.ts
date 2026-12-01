import { demo, handle, HttpError, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

/**
 * POST /api/advance { years } or { toYear }: moves the demo clock ("+5 years", or "jump to my year"),
 * grows S&P 500 / Nasdaq prices 10% a year and realigns their pools.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { years?: number; toYear?: number };
    limit("advance", 20_000);
    if (body.toYear !== undefined) {
      const y = Number(body.toYear);
      if (!Number.isInteger(y) || y < 2000 || y > 2150) throw new HttpError(400, "toYear must be 2000–2150.");
      return plain(await demo().advanceTo(y));
    }
    const years = Number(body.years ?? 5);
    if (!Number.isInteger(years) || years < 1 || years > 10) throw new HttpError(400, "years must be 1–10.");
    return plain(await demo().advance(years));
  });
}
