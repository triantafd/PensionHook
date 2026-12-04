# Demo video script (~3:45, limit 4:00)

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
| 5 | 1:20–2:15 | The fund: agent card "● running" → funds table shows a fund off target (after `demo.ts reset` the clock is back to today, so funds that were rebalanced for their retirement year now hold too little stock: "Off by 50% · next run") → **Demo: run it now** → result lines "rebalanced … part 1 of ~2" → Agent log shows the trade with its reason → *(cut, no fast-forward)* → run again after 60 s → "✓ On target" | "New this week: a fund-manager agent. Every fund should follow its glide path, but what's already invested doesn't move by itself. The agent checks every fund every ten minutes. When one drifts, it trades through the Uniswap pools: in parts, so no trade moves a pool more than half a percent, and never at a bad price. Every decision is written on-chain with its reason. And its key can only call one function: the vault won't let it move a fund away from its target, or take money out." |
| 6 | 2:15–2:25 | "What it can and can't do" card, then "Check it yourself" (FundRouter verified) | "These limits are checked by the contract, not by the agent's code. The intelligence isn't the point; the guardrails are." |
| 7 | 2:25–3:05 | My pension → Your agents → **+ Allow an agent** (demo trading bot prefilled) → 2% · $2,000 a day · 30 days → Allow (MetaMask) → **Demo: let the bot trade €1,000** → "✓ The bot swapped €1,000 with its own money and saved 2%" → Activity shows the saving; card shows "Strategy: DCA … on its own" | "Agents can also save for you. Maria allows her trading bot once, with limits: two percent per swap, her fund only, a daily cap. The bot trades with its own money; every swap it makes now adds to her pension, also on its own every ten minutes. She can revoke it any time." |
| 8 | 3:05–3:25 | My pension → **Demo: jump to {her year}** → Withdraw → no penalty, everything hers | "And in her year, she takes everything out. No penalty, all cashback unlocked." |
| 9 | 3:25–3:45 | Slide: how it's made | "Built on Uniswap v4 hooks on Unichain: the hook, the vault, a fund router through the pools, two agents, an indexer. On testnet a script plays the arbitrage bots that keep pools at the market price. Everything is open source: links below." |

Target: **about 3:45, hard limit 4:00.** No speed-up anywhere (it disqualifies); cut instead. Voice-over in your own
voice, no music. At least 720p (record 1080p).

## Slides (3)

1. Title: **SwapToRetire — every swap builds your pension.** Sub: Uniswap v4 hook · Unichain Sepolia · ETHGlobal Agentic Markets.
2. (Optional, 5 s before row 5) **New this week:** fund-manager agent (rebalancing, idle cash, TWAP, on-chain limits) · agent mandates.
3. How it's made: diagram hook → vault → funds; fund manager → vault.rebalance → FundRouter → Uniswap pools; your agent → signed save → hook; indexer → site. Repo, live site, contracts on Uniscan.

## Checklist for the take

- [ ] Every number on screen comes from the live site (no edited screenshots).
- [ ] The success card shows "S&P 500 bought · Nasdaq bought" (pools realigned).
- [ ] The agent log shows reasons in plain words.
- [ ] No private key, seed or `.env` visible anywhere (terminal closed).
- [ ] Before the take: `npx tsx scripts/demo.ts reset` (clock and prices back to today, pools aligned). Check The fund
      shows a fund "Off by …" for row 5; if every fund is on target, use "Demo: jump to …" on My pension first.
- [ ] The Railway cron may trade between takes (that's fine, it's the point); check the agent log before recording.
- [ ] Wallet for rows 2–3 and 7–8: decide at the rehearsal (Maria's existing wallet, or a fresh MetaMask account
      with gas and mEURC).
