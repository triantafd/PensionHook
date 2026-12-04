# Demo video script (~3:50, limit 4:00)

For the ETHGlobal Agentic Markets submission. Recorded on Sunday morning on the live site after `demo.ts all`
(and `demo.ts reset` between takes). Screen recording + voice-over in English; captions optional.
Timings are targets; the whole video should stay under the event's limit (check it on the Info page).

**Before recording:** fresh demo state; MetaMask with Maria's wallet imported, on Unichain Sepolia, zoom 110%;
browser at 1440 px; close other tabs and notifications; € selected in the header.

| # | Time | Screen | Voice-over |
|---|---|---|---|
| 1 | 0:00–0:15 | Slide: "Every swap builds your pension" | "Almost nobody saves enough for retirement. But we all swap money: for a trip, for crypto. Banks keep about 2% when you change currency. SwapToRetire saves it into your pension instead." |
| 2 | 0:15–0:30 | Home → Join: pick the year (glide path redraws) → Verify & join | "Maria picks the year she wants to use the money, and joins in a few seconds. Her fund gets safer every year: that's the glide path." |
| 3 | 0:30–1:00 | Swap: €2,500 → $, "+€50 into Fund …" → Review → Confirm → success card, **the coin drops into the piggy** | "She changes €2,500 for her trip. A Uniswap v4 hook takes 2%, plus a small cashback from the pool fee, and buys S&P 500 and Nasdaq in the same transaction, at the same rate as a normal swap." |
| 4 | 1:00–1:10 | My pension: balance, "what you own", "✓ On target" | "Her pension is live, and it shows what she owns." |
| 5 | 1:10–2:00 | The fund: agent card "● running" → a fund "Off by …" → **Demo: run it now** → "rebalanced … part 1 of ~2" → Agent log with the reason → *(cut, no fast-forward)* → run again → "✓ On target" | "New this week: a fund-manager agent. Every fund should follow its glide path, but what's already invested doesn't move by itself. The agent checks every fund every ten minutes. When one drifts, it trades through the Uniswap pools, in parts, so no trade moves a pool more than half a percent, and never at a bad price. Every decision is written on-chain with its reason." |
| 6 | 2:00–2:10 | "What it can and can't do" card | "And its key can only call one function. The vault won't let it move a fund away from its target, or take money out. The intelligence isn't the point; the guardrails are." |
| 7 | 2:10–3:15 | My pension → Your agents: the demo bot with "What this agent will do", limits "2% · $10,000 a day" → **Tell your agent**: chip "Change €800 to dollars for my trip" → Ask → the plan → **Run it** → coin into the piggy, before → after: "Your pension +€16 · your wallet unchanged" → chip "Save 5% of this one" → Ask → plan in yellow "Your mandate allows 2%" → Run it → "✓ Swap done · ✗ Saving refused on-chain: 5% is over your mandate's 2%" | "Agents can also save for you. Maria allowed her trading agent once, with limits: two percent, her fund only, a daily cap. She just tells it what she wants. It trades with its own money, and every trade saves into her pension; it also does it on its own every ten minutes. Now she asks it to save five percent. The AI does what it's told, but the contract says no: the swap happens, the saving doesn't. Her limits hold, even against her own AI." |
| 8 | 3:15–3:30 | My pension → **Demo: jump to {her year}** → Withdraw → no penalty | "And in her year, she takes everything out. No penalty, all cashback unlocked." |
| 9 | 3:30–3:50 | Slide: how it's made | "Built on Uniswap v4 hooks on Unichain: the hook, the vault, a fund router, two agents, an indexer. On testnet a script plays the arbitrage bots that keep pools at the market price. Everything is open source: links below." |

Target: **about 3:50, hard limit 4:00.** If the rehearsal runs long, shorten row 8 first, then row 4. No speed-up anywhere (it disqualifies); cut instead. Voice-over in your own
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
- [ ] Right before the take, on My pension: **Edit limits** on the demo bot → 2%, $10,000 a day → Save changes
      (restarts today's count, so the 2% trade saves and the 5% one is refused for the right reason).
- [ ] "Tell your agent" shows requests left today (20 a day in total); the OpenAI budget has credit.
- [ ] The demo bot and the fund manager have testnet ETH for gas (check on Uniscan).
- [ ] Before the take: `npx tsx scripts/demo.ts reset` (clock and prices back to today, pools aligned). Check The fund
      shows a fund "Off by …" for row 5; if every fund is on target, use "Demo: jump to …" on My pension first.
- [ ] The Railway cron may trade between takes (that's fine, it's the point); check the agent log before recording.
- [ ] Wallet for rows 2–3 and 7–8: decide at the rehearsal (Maria's existing wallet, or a fresh MetaMask account
      with gas and mEURC).
