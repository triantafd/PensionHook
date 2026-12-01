import { demo, handle, HttpError, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

/** POST /api/advance { years }: "+N years" on the demo clock, ETF prices +10%/year, ETF pools realigned. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { years?: number };
    const years = Number(body.years ?? 5);
    if (!Number.isInteger(years) || years < 1 || years > 10) throw new HttpError(400, "years must be 1–10.");
    limit("advance", 20_000);
    return plain(await demo().advance(years));
  });
}
