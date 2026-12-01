import { demo, handle, limit, plain } from "./_env.js";

export const config = { maxDuration: 60 };

/**
 * POST /api/realign: moves the hooked pools (€/$ and ETH/$) back to the feed price if they drifted >0.3%.
 * The Swap screen calls it on load and after each swap, so the hook's conversion stays inside its 1% guard.
 */
export async function POST() {
  return handle(async () => {
    limit("realign", 10_000);
    return plain(await demo().realignHooked());
  });
}
