# Video: rehearsal and recording, step by step

Goal: one video, **under 4:00** (target ~3:50), at least 720p (record 1080p), **your voice**, no music,
**no speed-up** (cuts are fine). Script with the voice-over lines: [video-script.md](video-script.md).

Saturday = rehearsal (a full dry run, timed, fix what breaks). Sunday morning = the real recording.

---

## A. One-time setup (Saturday, ~30 min)

1. **Screen recorder:** install OBS Studio (`sudo apt install obs-studio`). Settings → Video: 1920×1080, 30 fps.
   Output: MP4. Add a "Screen Capture" source for your monitor and your microphone as audio. Do a 10-second test
   and listen to it: voice clear, no fan noise.
2. **Video editor (for cuts):** Shotcut or Kdenlive (`sudo apt install kdenlive`). You only need: cut, join, and
   add the 2 slides as images.
3. **Browser:** a clean Chrome window: bookmarks bar hidden, other tabs closed, notifications off (Do Not Disturb),
   window 1440 px wide or full screen, zoom 110%. Header set to **€**.
4. **MetaMask:** Maria's account selected, network **Unichain Sepolia**, some testnet ETH. No other wallet
   extensions popping up.
5. **Slides:** I'll make the 2 slides (title with logo and tagline, and "how it's made") as images on Saturday.

## B. Before every take (~5 min)

Do these in order, right before you press record:

1. **Pause the agents' cron on Railway** (agents service → Settings → Cron Schedule: remove it, or use
   "Pause"/"Remove" on the service). Otherwise the fund manager fixes the funds by itself before you show it, and
   the DCA fills Maria's daily limit.
2. **Reset the demo** from your terminal:
   ```bash
   cd web && npx tsx scripts/demo.ts reset
   ```
   Clock and prices back to today, pools at the oracle price.
3. **The fund page:** check that at least one fund shows **"Off by …"** (after the reset, funds that were rebalanced
   for their retirement year hold too little stock for today). If all say "✓ On target", go to My pension, press
   **Demo: jump to {year}**, then run the fund manager once, then `demo.ts reset` again.
4. **My pension → Your agents → Edit limits** on the demo bot: 2%, $10,000 a day → **Save changes** (MetaMask).
   This restarts today's count so the 2% trade saves and the 5% one is refused for the right reason.
5. Check "Tell your agent" shows **requests left today**, and the bot / fund manager have testnet ETH (Uniscan).
6. Open the tabs you'll need, in order: Home, The fund, My pension (all on the live site).

## C. The take, scene by scene

Times are targets. If something is slow (a transaction), keep going: you'll cut the wait later.

| # | Show (what you click) | Say (short version; full text in the script) |
|---|---|---|
| 1 | **Slide 1** (logo + "Every swap builds your pension") | Banks keep ~2% when you change money. SwapToRetire saves it into your pension instead. |
| 2 | **Home → Join:** move the year, the glide path redraws (Maria is already a member, so don't verify again) | Maria picks her year; her fund gets safer every year. |
| 3 | **Swap:** €2,500 → $, the "+€50 into Fund …" card → Review → **Confirm** (MetaMask: sign, then swap) → success card, **coin into the piggy** | A Uniswap v4 hook takes 2% and buys S&P 500 and Nasdaq in the same transaction, at the normal rate. |
| 4 | **My pension:** balance, What you own, "✓ On target" | Her pension is live. |
| 5 | **The fund:** agent card "● running" → a fund "Off by …" → **Demo: run it now** → result "rebalanced … part 1 of ~2" → Agent log shows the reason. *(cut)* After 60 s: run again → "✓ On target" | New this week: the fund manager agent. It trades in small parts, never at a bad price, and writes its reason on-chain. |
| 6 | **"What it can and can't do"** card | Its key can only call one function. The guardrails are the point. |
| 7 | **My pension → Your agents:** show the bot's limits → **Tell your agent**: chip "Change €800 to dollars…" → **Ask** → plan → **Run it** → piggy + before/after (pension +€16, wallet unchanged). Then chip **"Save 5%…"** → Ask → yellow warning → **Run it** → "✗ Saving refused on-chain" | She tells her agent what she wants; it trades with its own money and saves for her. Now she asks for 5%: the AI does it, the contract says no. Her limits hold, even against her own AI. |
| 8 | **My pension → Demo: jump to {her year}** → **Withdraw** → no penalty (you don't need to confirm the withdrawal) | In her year, she takes everything out: no penalty. |
| 9 | **Slide 2** (how it's made) | Uniswap v4 hook on Unichain, vault, fund router, two agents, indexer. Open source, links below. |

**Speak slowly.** Say "new this week" clearly in scene 5. Make the 5% refusal in scene 7 the calmest, clearest
moment.

## D. After the take

1. Stop recording. Note the time of each scene (rehearsal: write them down; we fix what runs long).
2. **Edit:** cut the waits (MetaMask, transactions, the 60 s cooldown). **Never speed up.** Add the 2 slides at the
   start and end. Check the total is **under 4:00**.
3. Export MP4, 1080p. Watch it once start to finish, with sound.
4. **Turn the Railway cron back on** (Cron Schedule `*/10 * * * *`).
5. If you take again: repeat section B (reset, Edit limits) first.

## E. If something goes wrong

| Problem | Fix |
| --- | --- |
| Swap shows "Kept as cash" | The pool drifted: refresh the Swap page (it realigns), try again |
| Fund manager says "waiting: pool off price" | Run it again a few seconds later (it realigns first) |
| "Tell your agent": requests used up | Use **Demo: let the bot trade €1,000** instead; the 5% moment needs the AI, so record it first next time |
| Bot trade refused for "daily limit" | Edit limits → Save changes (restarts today's count) |
| "Requested resource not found" / 500 | Wait 5 seconds and press again (RPC catching up) |
| Clock is in the future after scene 8 | `demo.ts reset` before the next take |
