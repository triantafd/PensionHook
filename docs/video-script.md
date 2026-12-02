# Demo video script (~3 min)

For the ETHGlobal Agentic Markets submission. Recorded on Sunday morning on the live site after `demo.ts all`
(and `demo.ts reset` between takes). Screen recording + voice-over in English; captions optional.
Timings are targets; the whole video should stay under the event's limit (check it on the Info page).

**Before recording:** fresh demo state; MetaMask with Maria's wallet imported, on Unichain Sepolia, zoom 110%;
browser at 1440 px; close other tabs and notifications; € selected in the header.

| # | Time | Screen | Voice-over |
|---|---|---|---|
| 1 | 0:00–0:15 | Slide: "Every swap builds your pension" | "Almost nobody saves enough for retirement. But we all swap money: for a trip, for crypto. Banks keep about 2% when you change currency. SwapToRetire saves it into your pension instead." |
| 2 | 0:15–0:35 | Home → Join: pick 2046 (glide path redraws) → Verify & join | "Maria opens the app, picks the year she wants to use the money, and joins in a few seconds. Her fund gets safer every year: that's the glide path." |
| 3 | 0:35–1:05 | Swap: €2,500 → $, the big "+€50.25 into Fund 2046" card → Review → Confirm → success card ticks | "She changes €2,500 for her trip. A Uniswap v4 hook takes 2%, plus a small cashback from the pool fee, and buys S&P 500 and Nasdaq in the same transaction, at the same rate as a normal swap." |
| 4 | 1:05–1:20 | My pension: balance, "In 2046 you could have …", move the slider | "Her pension is live: what she owns, and what it could become if she keeps swapping like this." |
| 5 | 1:20–2:05 | The fund: fund-manager agent card → "Jump to 2040" (or a fund already drifted) → table shows 70% stocks vs 35% target → "Run the fund manager now" → parts tick, agent log explains each one → status "On target" | "New this week: a fund-manager agent. Every fund should get safer as its year gets closer, but what's already invested doesn't move by itself. The agent watches every fund and every pool, and when a fund drifts, it rebalances through Uniswap. It splits big moves so no trade moves the pool more than half a percent, waits when a price looks wrong, and explains every decision. On-chain it can only move a fund toward its target, never out of the vault." |
| 6 | 2:05–2:30 | *(only if mandates are in)* My pension → "Allow an agent" → limits → Allow; the trip bot swaps → toast "+€4.00 by your agent" | "Agents can save for you too. Maria allows her trading bot once, with limits. Every swap it makes now adds to her pension. It can never withdraw or change her fund." |
| 7 | 2:30–2:45 | My pension → "Jump to 2046" → Withdraw → no penalty, everything hers | "And in her year, she takes everything out. No penalty, all cashback unlocked." |
| 8 | 2:45–3:00 | Slide: how it's made (hook, vault, fund-manager agent, indexer, Unichain Sepolia, links) | "Built on Uniswap v4 hooks on Unichain. Code, contracts and the agent are open source: links below." |

If mandates are not in: drop row 6 and give rows 5 and 7 the extra 25 seconds.

## Slides (3)

1. Title: **SwapToRetire — every swap builds your pension.** Sub: Uniswap v4 hook · Unichain Sepolia · ETHGlobal Agentic Markets.
2. (Optional, 5 s before row 5) **New this week:** fund-manager agent (rebalancing, idle cash, TWAP, on-chain limits) · agent mandates.
3. How it's made: diagram hook → vault → funds; agent → vault.rebalance → FundRouter → Uniswap pools; indexer → site. Repo, live site, contracts on Uniscan.

## Checklist for the take

- [ ] Every number on screen comes from the live site (no edited screenshots).
- [ ] The success card shows "S&P 500 bought · Nasdaq bought" (pools realigned).
- [ ] The agent log shows reasons in plain words.
- [ ] No private key, seed or `.env` visible anywhere (terminal closed).
