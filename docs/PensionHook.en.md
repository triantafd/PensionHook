# SwapToRetire: Every Swap Builds Your Pension — Analysis, Requirements & Tech Stack

Nov 28, 2026 · Dimitrios

## Summary

**Every trade you make, one step closer to retirement.** A Uniswap v4 hook that, on every swap, automatically puts a small contribution into your pension and, in the same transaction, buys tokenized S&P 500 and Nasdaq. LPs add part of their fee on top (cashback). You can withdraw whenever you want, with a small penalty before 65.

- **Problem:** people know they should save for retirement, but they don't, because it takes effort. US national debt passed $40 trillion in August 2026 ([AP](https://www.hawaiinewsnow.com/2026/08/19/us-national-debt-now-stands-40-trillion/)), and responsibility for retirement is shifting more and more onto the saver.
- **Solution:** saving happens inside something you already do, travel or trading. The contribution is on by default (2% on currency, 1% on trading) and changes only if you choose to change it.
- **Why it doesn't hurt:** banks keep 1–3% on currency exchange and exchange booths even more. Here the fee is 0.05%, so what you would have paid the bank goes into your pension.
- **Everyone wins:** members get a pension, LPs get real customers, and arbitrage bots pay the full fee.
- **Why only v4:** contribution, ETF purchase and fee split all happen inside the same swap, with flash accounting. One transaction, no extra step.
- **Pitch:** “Every swap builds your pension.” Revolut proved that people want automatic saving. We bring it on-chain, into a pension fund you own.
- **Name:** SwapToRetire. The hook contract is called PensionHook.

## How it works

Three things fill Maria’s pension, all inside the same swap: the automatic contribution, the ETF purchase and the cashback from LPs. The numbers are hypothetical.

**The example:** Maria, 20, is a member of “Fund 2071” (the year she turns 65). She exchanges €2,500 into dollars for a trip (EURC → USDC), with her default contribution of 2%.

| # | Mechanism | What happens in the example | Where it lives |
| --- | --- | --- | --- |
| 1 | Automatic contribution (on by default) | 2% = €50 goes into her pension. The €2,500 is exchanged as normal | beforeSwap with custom accounting, with signed hookData |
| 2 | ETF purchase in the same swap | The €50 immediately buys mSPY and mQQQ from the ETF pools, inside the same transaction. At 20 roughly 90% stocks, at 65 roughly 35% | afterSwap: the hook swaps on the ETF pools via flash accounting · GlidePath |
| 3 | Cashback from LPs (members with a contribution only) | The pool charges 0.05%, like any normal currency pool: €1.25. €1 goes to LPs and €0.25 into her pension. On ETH/USDC, with a 0.30% fee, 0.10% comes back | beforeSwap: lower LP fee for members (dynamic fee override) |

Total: ~€50.25 into her pension from one trip. Cashback is the “on top”. The contribution does the real work.

### Why the contribution doesn’t hurt

The contribution is on by default: 2% on currency, 1% on trading. You lower it only if you choose to, like workplace pensions with auto-enrolment. On currency the argument is simple: what you would have paid the bank, you keep.

| How you exchange €2,500 | Cost | Where the money goes |
| --- | --- | --- |
| Airport booth (8–10%, [Bankrate](https://www.bankrate.com/personal-finance/common-misconceptions-about-currency-exchange)) | ~€200–250 | To the exchange booth |
| Bank card (1–3%, [Experian](https://www.experian.com/blogs/ask-experian/what-is-a-foreign-transaction-fee/)) | ~€25–75 | To the bank |
| Revolut Standard (free up to €1,000/month, then 1%, [Revolut](https://www.revolut.com/en-HR/legal/standard-fees)) | ~€15 on weekdays | To Revolut |
| Us (0.05% fee + 2% contribution) | ~€1.25 fee + €50 contribution | The €50 is yours, in S&P 500 and Nasdaq |

Out of pocket, the user pays about what the bank would have charged, but almost all of it stays theirs. We don’t beat Revolut on price and we don’t claim to. For remittances the gap is even bigger: the average cost of sending $200 was 6.49% in Q1 2025 ([World Bank](https://remittanceprices.worldbank.org/sites/default/files/rpw_main_report_and_annex_q125_1_0.pdf)).

### Why LPs win too

The cashback comes out of the LPs’ share, but LPs get something better in return, like a supermarket with a loyalty card.

- **More volume:** anyone who saves through the hook does their swaps here and not elsewhere.
- **Good customers:** arbitrage bots only trade when the pool price lags behind the exchanges. The LP earns the fee but loses more on the stale price (LVR). A traveller pays the fee without that loss. That’s why only humans get cashback, while bots pay the full fee.
- **Same price for everyone:** members and non-members pay the same fee, so routers have no reason to avoid us.

Example on an ETH/USDC pool with a 0.30% fee (0.10% cashback):

|  | Without the hook | With the hook |
| --- | --- | --- |
| Swaps from bots and random traders | €1M → €3,000 to LPs | €1M → €3,000 to LPs |
| Swaps from members who came for the pension | — | €1M → €2,000 to LPs and €1,000 to pensions |
| **Total to LPs** | **€3,000** | **€5,000** |

The assumption behind the table is that members bring **new** volume. That is the bet of the project and we say so clearly. “Lower fees for humans” already exists as a discount ([ProofOfPool](https://ethglobal.com/showcase/proofofpool-vjo92)). Our difference is that the difference goes into the pension, as a “match” from the LPs.

### KYC and a cap on cashback

KYC alone doesn’t stop bots: a bot owner can verify once and run the bot under their own membership. So three rules together:

- **One person, one membership:** the MemberRegistry keeps verified wallets. Tokenized ETFs already require KYC, so we add no extra friction. In the demo, “verified” is set by the admin (mock KYC).
- **Cashback only with a contribution:** anyone who lowers their contribution to 0% gets no cashback.
- **Cashback cap:** it applies to the first €50,000 of volume per member per year, up to ~€50 a year. A bot doing millions also gets at most €50, so it isn’t worth it, and all its remaining volume pays the full fee to LPs.

We don’t need to “detect” who is a bot. The cap makes gaming the system pointless.

## Withdrawals: any time, with vesting and a penalty

The money is never locked: you withdraw part or all of it, whenever you want, in ETF tokens or USDC. Before 65 there is a 10% penalty, and cashback becomes yours gradually (vesting).

| What | Before 65 | From 65 |
| --- | --- | --- |
| Your contribution and its returns | Always 100% yours. 10% penalty on what you withdraw | All of it, no penalty |
| Cashback and its returns | Vesting of 20% for each year of membership, all yours after 5 years. 10% penalty on the vested part | All of it, no penalty |
| The penalty and anything not yet vested | Goes to the members who stay in the same fund (same target year) | — |

**Why vesting only on cashback:** it is money given by LPs. Vesting stops anyone who joins only for the cashback and leaves immediately. Your own money is never locked.

**Examples (scenario B below):**

- Maria withdraws everything at 40, after 20 years: her fund holds ~€15,200 from ~€7,900 in contributions. She takes ~€13,700 and the ~€1,500 penalty stays with the remaining members.
- She leaves after 2 years: she keeps the ~€795 of her own contribution and 40% of the ~€44 cashback (~€18), all minus 10%. The remaining ~€26 of cashback stays in the fund.

## How much you build in 45 years (20 → 65)

With the contribution on by default, travel alone gives ~€153,700 at 65 at the S&P 500’s historical average of 10% a year (~€40,400 at a cautious 6%). The contribution and 45 years of compounding do the work. Cashback adds little.

| Scenario | Swap volume / year | In per year | Contributions over 45 years | At 65, 10% (historical) | At 65, 6% | At 65, 4% |
| --- | --- | --- | --- | --- | --- | --- |
| A. Travel only, 2% contribution | €8,750 | ~€176 | ~€7,900 | ~€153,700 | ~€40,400 | ~€22,100 |
| B. Travel 2% and €20,000 crypto at 1% | €28,750 | ~€396 | ~€17,800 | ~€345,900 | ~€90,900 | ~€49,800 |
| C. Active trader €100,000 at 1% and travel 2% | €108,750 | ~€1,225 | ~€55,100 | ~€1,070,000 | ~€281,300 | ~€154,100 |

Assumptions: 3–4 trips a year of €2–3k each (≈ €8,750), contribution of 2% on currency and 1% on crypto, cashback of 0.01% on currency and 0.10% on crypto capped at €50 a year, monthly compounding, the same amounts every year. 10% is the S&P 500’s historical average (nominal, before inflation: scenario A is ≈ €51,000 in today’s money at 2.5% inflation); 6% and 4% are cautious alternatives. None is a guarantee. For simplicity we ignore that the glide path lowers returns close to retirement. With cashback only and no contribution, you would collect a few thousand euros (~€18,000 in scenario B even at 10%). That’s why cashback is only given together with a contribution.

## Users and user stories

Five users: Maria (travels and saves), Nikos (crypto trader), the casual trader who passes through the pool without being a member, the LP who provides liquidity, and the fund administrator (us, in the demo).

| # | As… | I want… | so that… | Priority |
| --- | --- | --- | --- | --- |
| US1 | Maria | to become a member with one verification (KYC), choose a retirement year and find the contribution already on (2% / 1%), which I change only if I choose to | I can start in a minute | MVP |
| US2 | Maria | every swap to automatically put my contribution into my pension and buy ETFs in the same transaction | I save without thinking about it | MVP |
| US3 | Maria | to get cashback from LPs as long as I contribute | they add something on top, like a match | MVP |
| US4 | Maria | to see before the swap “+€50 contribution in S&P 500 and Nasdaq, +€0.25 cashback” | I know exactly what happens | MVP |
| US5 | Maria | a dashboard with my balance, where it came from (cashback, contribution, returns), the mix and how much cashback has vested | I can see it growing | MVP |
| US6 | Maria | an estimate of how much I’ll have at 65, with assumptions I can change | I understand what saving means long-term | MVP |
| US7 | Nikos | the same when I swap ETH for other crypto | my trades build something long-term | MVP |
| US8 | Casual trader | a normal price, the same as any other pool | I can trust the pool | MVP |
| US9 | LP | more volume from real people, while bots pay the full fee | I earn more despite the cashback | MVP |
| US10 | Maria | the mix to get safer as retirement approaches | I don’t lose my money in a crash at 64 | MVP |
| US11 | Maria | to withdraw whenever I want, with a 10% penalty before 65 and vesting on cashback | my money is never fully locked | MVP |
| US12 | Fund member | the penalty and unvested cashback of those who leave early to stay with those who remain | long-term saving is rewarded | MVP |
| US13 | Administrator | cashback only for members with a contribution, capped at €50,000 of volume a year | it doesn’t pay for bots to become members | MVP |
| US14 | Administrator | traders to do the rebalancing through cheaper fees towards the target | the fund doesn’t pay for rebalancing | After the hackathon |
| US15 | Maria | it to apply automatically to my crypto card too | I save on everyday purchases as well | After the hackathon |

## Features

The MVP shows the contribution with an ETF purchase inside the same swap, the fund with withdrawals, vesting and penalty, and cashback from LPs. Priorities: 1) contribution and ETF purchase, 2) vault and withdrawals, 3) cashback. If time runs short, cashback is cut first. Rebalancing through fees is left for later.

**MVP (hackathon)**

- **PensionHook, beforeSwap:** checks the signed hookData. For members it takes the contribution (by default 2% on currency, 1% on trading) with custom accounting. If the member has a contribution, it lowers the LP fee (e.g. 0.04% instead of 0.05%) and keeps the difference as cashback, so the total charge stays the same. For non-members: the normal fee, nothing else. Exact-input swaps only in the MVP.
- **PensionHook, afterSwap:** uses the contribution to immediately swap on the USDC/mSPY and USDC/mQQQ pools, according to the GlidePath, inside the same transaction (flash accounting) and with a slippage limit. This is the core technical “wow”. If the purchase fails, the contribution stays in USDC.
- **MemberRegistry:** one wallet per verified person (mock KYC in the demo), target year, join date and the current year’s cashback volume (for the €50,000 cap).
- **PensionVault:** holds the ETF tokens, issues shares per target year (e.g. “2071”) and tracks contributions and cashback separately. Withdrawals with 20%-per-year vesting on cashback and a 10% penalty before 65. The penalty and the unvested part stay in the vault.
- **GlidePath:** a simple function that gives the target mix per year (e.g. 90/10 at 20, 35/65 at 65).
- **Pools with the hook:** EURC/USDC (0.05% fee, travel) and ETH/USDC (0.30% fee, trading). ETF pools: USDC/mSPY and USDC/mQQQ.
- **Demo clock:** a “+5 years” button on testnet only, to show vesting and the penalty without waiting.
- **Website:** onboarding with “verified”, swap with a preview of contribution, ETFs and cashback, a “bank vs us” comparison, pension dashboard, withdrawals, fund page and LP page.
- **Indexer:** reads the hook and vault events for the dashboard.

**If time allows**

- A penalty that shrinks with age (e.g. 10% until 55, 5% from 55 to 65).
- The LP page: “how much you earned from members and how much from bots”.
- “I want to follow it live”: a live counter on the home page with the total amounts saved.

**After the hackathon**

- Dynamic fees that get traders to do the rebalancing (US14).
- Real tokenized ETFs (e.g. SPYon, QQQon) and Chainlink prices on mainnet.
- Real KYC, through the ETF issuer or with proof of personhood.
- A payment card with cashback into the pension (US15).
- Audit, legal framework and a licensed provider before any real money.

## Requirements

The first rule: without the user’s signature, the hook doesn’t touch a cent and the swap is identical to a plain pool.

**Functional**

| ID | Requirement | Story |
| --- | --- | --- |
| FR1 | hookData contains user, contributionBps, vintage, deadline, nonce and the user’s EIP-712 signature | US1 |
| FR2 | The contribution is on by default: 2% on currency pools, 1% on crypto. It changes only with an explicit, signed setting, capped at 5% | US1, US2 |
| FR3 | In beforeSwap the hook takes the contribution from the input with custom accounting | US2 |
| FR4 | In afterSwap the hook buys mSPY and mQQQ with the contribution, in the same transaction, according to the GlidePath, with a slippage limit. If it fails, the contribution stays in USDC | US2, US10 |
| FR5 | Cashback: for members with a contribution, LP fee of 0.04% instead of 0.05% (currency) and 0.20% instead of 0.30% (crypto). The hook keeps the difference for the vault, so the total charge stays the same | US3, US9 |
| FR6 | Cashback only for verified members of the MemberRegistry, up to €50,000 of volume per member per year | US13 |
| FR7 | Without hookData or with a wrong signature, the swap goes through normally, with the normal fee, with nothing taken | US8 |
| FR8 | The vault issues shares per vintage and tracks contributions and cashback separately | US5 |
| FR9 | Partial or full withdrawal: contributions 100% yours, cashback vested at 20% per year of membership, 10% penalty before the target year. The penalty and the unvested part stay in the vault | US11, US12 |
| FR10 | Events: Contributed(user, amount), EtfBought(user, token, amount), Cashback(user, amount), Withdrawn(user, gross, penalty, forfeited) | US5 |
| FR11 | Before the swap, the website shows the contribution, the ETFs to be bought, the cashback and the final amount | US4 |
| FR12 | The dashboard splits “from contributions”, “from cashback”, “from returns” and shows how much has vested | US5 |
| FR13 | The pension estimate shows its assumptions clearly and lets the user change them | US6 |

**Non-functional**

- **Security:** the hook never changes the swap price; it only takes the amount the user signed for. Quote and execution give the same result (our answer to the debate about malicious hooks).
- **Not upgradeable:** in the demo the contracts don’t change after deployment, so nobody can change the hook’s behaviour.
- **Replay protection:** every signature has a nonce and a deadline.
- **Gas:** we measure with `forge snapshot` the extra cost of a swap with and without saving, and we show it.
- **Tests:** unit, fuzz and invariant tests in Foundry. Invariant: “the sum of shares equals the vault’s value”.
- **Transparency:** every number on the dashboard links to the transaction in the explorer.

## Architecture

Contracts on Unichain Sepolia: Router → PoolManager → PensionHook (before: contribution · after: ETF purchase) ↔ MemberRegistry; PensionHook → PensionVault ← GlidePath; PensionVault ↔ pools with the hook (EURC/USDC, ETH/USDC, USDC/mSPY, USDC/mQQQ). Off-chain: user wallet → website (React · Vercel) ← Ponder indexer (Railway) ↔ Postgres.

The swap price is the same for everyone. For members, in beforeSwap the hook takes the contribution and, if there is a contribution, also keeps a small part of the fee as cashback. In afterSwap it uses the contribution to buy mSPY and mQQQ from the ETF pools, inside the same transaction, and deposits them into the vault. The MemberRegistry says who is a verified member and how much cashback they have received this year. The vault handles withdrawals with vesting and the penalty.

## Tech stack and deployment

A monorepo on GitHub with three parts (`contracts`, `indexer`, `web`), all in TypeScript and Solidity. Contracts go to Unichain Sepolia, Uniswap’s own L2 (Ethereum Sepolia was the first choice, but its Glamsterdam fork breaks today’s deploy tooling). v4 is deployed on both testnets ([Uniswap docs](https://developers.uniswap.org/docs/protocols/v4/deployments)).

| Part | Technologies | Why | Where we deploy |
| --- | --- | --- | --- |
| Smart contracts | Solidity, **Foundry**, OpenZeppelin `uniswap-hooks` (BaseHook, custom accounting), Uniswap `v4-template`, HookMiner | The standard for v4 hooks. Fuzz and invariant tests out of the box | **Unichain Sepolia** (or Base Sepolia) |
| Demo assets | Mock ERC-20s (mSPY, mQQQ, mEURC, mUSDC, and mETH for the crypto pool on testnet) and mock price feeds with the same interface as Chainlink | Real tokenized ETFs live on mainnet and require KYC. Chainlink feeds for SPYon and QQQon already exist on mainnet ([Cointelegraph](https://cointelegraph.com/news/ondo-integrates-chainlink-data-feeds-for-tokenized-stocks-on-ethereum-mainnet)), so switching will be a change of address | Same place as the contracts |
| Indexer | **Ponder** (TypeScript, viem) or Envio HyperIndex | Ponder writes events to Postgres and exposes a typed API ([Ponder](https://github.com/ponder-sh/ponder)). Envio maintains the v4 community indexer ([Uniswap docs](https://developers.uniswap.org/docs/community/tooling/v4-community-indexer)) | **Railway** (or Render) |
| Database | **Postgres** | Required by Ponder | Railway or Neon |
| Website | **React + TypeScript + Vite** (or Next.js), **wagmi + viem**, RainbowKit, TanStack Query, Tailwind + shadcn/ui, Recharts, Framer Motion | Fast, familiar stack, nice animations for the demo | **Vercel** |
| Signatures | EIP-712 with viem’s `signTypedData` | The user approves saving without an extra transaction | In the website |
| Swaps | Universal Router or our own simple router that passes `hookData`, V4 Quoter for prices | Ready-made Uniswap contracts | Already on testnet |
| CI | GitHub Actions: `forge test` and a web build on every push | Judges see green tests | GitHub |

The idea is that everything is free or nearly free for the hackathon. The deployer wallet’s keys stay in `.env` and in the Railway/Vercel secrets, never in the repo.

## The demo website

Five screens, one for each step of the story. The most important is the swap screen: that’s where the judges see “+€50 contribution → S&P 500 and Nasdaq” happen live. Mockups and user stories for every screen: [design canvas](https://claude.ai/artifact/RSFKXBvPqrGyL361BiVWuZ).

| Screen | What it shows | The “wow” |
| --- | --- | --- |
| 1. Home | “Every swap builds your pension”, an example swap card, four cards (you swap → 2% is saved → invested → years later), latest saving swaps and totals (saved, members, cashback) | The four cards tell the whole idea in five seconds |
| 2. Onboarding | Connect → choose your year (“When do you want to use this money?”, with a live “What 2071 means” box) → verify & join (mock KYC, or skip without cashback) | The glide path is drawn as soon as you pick a year |
| 3. Swap | A normal swap (€ ↔ $, ETH ↔ $) with one big card “+€50.25 into Fund 2071 → S&P 500 · Nasdaq”, the line “a bank keeps ~2%; here it goes to your pension” and the badge “Same rate as a normal swap”. Review (all numbers) → Confirm → success card | The success card ticks “saved, cashback, S&P 500 bought, Nasdaq bought” from one transaction |
| 4. My pension | One big balance (saved · cashback · returns), the estimate at 65 with sliders, what you own in € and %, cashback unlock, activity. Withdraw opens a preview panel | “Demo: +5 years”: the balance grows and the cashback becomes 100% yours |
| 5. The fund | Totals, funds by retirement year (“your fund” marked), who pays LP fees (members vs bots), verified contracts | Transparency: every number can be verified on-chain |

The pension estimate always shows “10% is the S&P 500 historical average, not a guarantee”, with 6% and 4% presets, so it never promises what it can’t deliver.

## Demo script

About three and a half minutes, on the live site, two wallets (A: Maria, a fresh wallet so onboarding happens live · B: bot, non-member) plus a ready member wallet with history as a fallback. One message repeated at the end.

1. **Opening, Home (20″):** “US debt has passed $40 trillion. We all know we should save for retirement. Almost nobody does. Banks keep ~2% when you change money. We give it to your pension.”
2. **Onboarding (30″):** Maria, 20, connects, picks 2071 (“What 2071 means” updates live), verifies and joins. The 2% contribution is already on.
3. **The trip, Swap (50″):** she changes €2,500 into dollars. One card: “+€50.25 into Fund 2071 → S&P 500 and Nasdaq”, “Same rate as a normal swap”. Review → Confirm. The success card ticks the ETF purchases, and Uniscan shows mSPY and mQQQ bought in the same transaction.
4. **The bot, The fund (30″):** wallet B, not a member, makes a big swap on ETH/USDC and pays the full 0.30% to LPs. On The fund we show “who pays the fees” and the verified contracts. “Traders get a pension, LPs get customers.”
5. **Her pension (30″):** €50.44 and “at 65 you could have ~€153,700”. We move the “swaps per year” slider and the curve changes. Then **Demo: +5 years**: the balance grows and the cashback becomes 100% hers.
6. **Withdrawal (20″):** Withdraw… opens the preview only (we don’t execute it, so the demo can be replayed): the 10% penalty and that it stays with the other members of Fund 2071.
7. **Closing (20″):** “Nothing changed in Maria’s life. She made swaps, and what she would have paid the bank went into her pension. Every swap builds your pension.”

**If asked “are these real ETFs?”:** mock tokens with Chainlink-style feeds on testnet; on mainnet, tokenized ETFs and real oracles (see Risks and limitations).

**Plan B:** a pre-recorded video of the demo and the same script on a local Anvil, in case the testnet or the conference WiFi goes down. A reset script restores the demo state between runs.

## What already exists

Every piece exists somewhere separately. We found no one who has combined them into a pension fund on v4. The differentiation is the combination and a product anyone understands.

| What | Who | How we differ |
| --- | --- | --- |
| Round-ups on everyday purchases | Acorns, Revolut vaults (outside crypto) | On-chain, inside the swap, and cashback comes from fees at no extra cost |
| Index funds with v4 hooks | [Bundl](https://github.com/rusrio/bundl), [Weighted Hook Index](https://hackmd.io/@wO0YbFFVSdmBMKPKbM7IYA/Bk77-G0vc), [Dexin](https://ethglobal.com/showcase/dexin-64bp5) | We build a target-date pension funded by swaps, not just an index |
| Target-date funds | Vanguard and others ([Vanguard](https://workplace.vanguard.com/investment/strategies/tdf-your-options.html)) | On-chain, transparent, with tokenized ETFs and cashback from fees |
| Tokenized ETFs | Ondo (SPYon, QQQon), SPY on Robinhood Chain ([Crypto Briefing](https://cryptobriefing.com/ethereum-tokenized-etf-market-cap/)) | We don’t replace them, we use them as the fund’s assets |
| Round-up savings hook | Built at a hackathon as simple saving (SpendSave) | We give cashback from fees, treat humans and bots differently, and invest it in a pension |
| Lower fees for verified humans | ProofOfPool (ETHGlobal Lisbon 2026, World ID) | They give a discount. We put the difference into the pension, as a match from LPs |
| Loyalty-based fees | FidelHook (HackMoney 2026) | We don’t reward frequency, we build savings |
| Cheap FX and round-ups in an app | Revolut (free FX up to a limit, round-ups into vaults) | We are not cheaper. We are on-chain, open infrastructure, with a pension you own |

The judges’ likely question, “how is this different from an index hook?”, has an answer: an index is a tool, we build a habit. Maria doesn’t buy anything, she just swaps. And to “why not Revolut?”: Revolut proved people want automatic saving. We bring it on-chain, into a pension you own that plugs into any wallet or app.

## Risks and limitations

We say them first in the presentation: a pension product that hides its risks loses the judges’ trust.

| Risk | What we do |
| --- | --- |
| Tokenized ETFs are not available to US persons and require KYC ([MEXC News](https://www.mexc.com/news/1187776)) | We target Europeans. A KYC step in onboarding after the hackathon |
| Some tokens are synthetic, not a claim on the real shares | Choose only tokens backed by real ETFs, with public reserve reports |
| Pension products are strictly regulated | At the hackathon it is a testnet prototype and we say so explicitly. In practice, a partnership with a licensed provider |
| Pool LPs lose to arbitrage bots (impermanent loss, LVR) | Cashback goes only to humans, while bots pay the full fee. The LP dashboard shows fees from members and from bots |
| Tokenized ETF prices move even when the stock exchange is closed | Not solved in the MVP. Next step: fees by market hours, as other stock hooks do |
| Routers that don’t trust new hooks | A simple hook, no price change for non-members, with tests and later an audit, so it can get on Uniswap’s list |
| The pension estimate looks like a promise | Always “hypothetical return, not a guarantee”, and the user changes the assumptions |
| Cashback alone gives small amounts | We say it openly and show the 45-year scenarios. The big amounts come from the contribution |
| The model relies on members bringing new volume | We measure it: LP fees from members and non-members, before and after |
| Bots that pass KYC to get cashback | One person, one membership, and cashback capped at €50,000 of volume a year |
| The penalty and vesting feel unfair | Your own money is never locked. Vesting only on cashback, and the penalty stays with the members |
| Revolut and other fintechs already have cheap FX | We don’t compete on price. We target people already swapping on-chain, and remittances |
| On-ramp/off-ramp (bank ↔ stablecoins) has a cost | The best user already pays with stablecoins or a crypto card. We say it openly |
| “Lower fees for humans” already exists (ProofOfPool) | We don’t claim it as ours. Our difference is that it goes into the pension |
| The ETF purchase inside the swap (nested swap from the hook) may hold surprises | We test it first, on day one. Fallback: the contribution stays in USDC and buys ETFs in a batch |
| A default contribution may put people off | It is shown clearly before every swap, changes with one click and is compared with the bank’s cost |

## Implementation plan

We estimate 4 days at the same pace as the gym booking project. If the hackathon rules require code written on site, the plan is the order of the steps, not the days.

1. **Day 1, contracts:** PensionHook (contribution, ETF purchase in afterSwap, cashback), MemberRegistry, PensionVault (with vesting and penalty), GlidePath, mock tokens and feeds. First test: the ETF purchase inside the swap. Unit and fuzz tests in Foundry.
2. **Day 2, testnet:** mining the hook address, deploying to Unichain Sepolia, the pools, liquidity, a router with `hookData`. This is where most surprises are.
3. **Day 3, indexer and website:** Ponder + Postgres on Railway, the five screens in React, deploy to Vercel.
4. **Day 4, demo:** a script that seeds the demo, animations, Plan B video, a timed rehearsal of the presentation.

## Open decisions

- ~~Project name~~ → decided: **SwapToRetire**, hook contract **PensionHook**.
- ~~Chain~~ → decided: **Unichain Sepolia** (switched from Ethereum Sepolia: its Glamsterdam fork reprices state creation and Foundry cannot simulate it yet).
- Default contribution: 2% on currency, 1% on trading (proposed). Minimum contribution for cashback: >0%.
- Fees: 0.05% on currency (0.01% cashback), 0.30% on crypto (0.10% cashback) (proposed).
- Cashback cap: €50,000 of volume per member per year (proposed).
- Penalty: flat 10% or smaller as you approach 65. Cashback vesting over 5 years (proposed).
- Hackathon rules: is code written before the event allowed?
- Tracks: Uniswap hooks (main), RWA / tokenized assets, Chainlink if we use their prices.
- Who does what in the team.

## Sources

- [AP: US debt passes $40 trillion (19 Aug 2026)](https://www.hawaiinewsnow.com/2026/08/19/us-national-debt-now-stands-40-trillion/)
- [Uniswap: v4 deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)
- [Uniswap: v4 community indexer (Envio)](https://developers.uniswap.org/docs/community/tooling/v4-community-indexer)
- [Ponder](https://github.com/ponder-sh/ponder)
- [Cointelegraph: Chainlink feeds for SPYon, QQQon](https://cointelegraph.com/news/ondo-integrates-chainlink-data-feeds-for-tokenized-stocks-on-ethereum-mainnet)
- [Crypto Briefing: tokenized ETFs on-chain](https://cryptobriefing.com/ethereum-tokenized-etf-market-cap/)
- [MEXC News: access and KYC for tokenized stocks](https://www.mexc.com/news/1187776)
- [Vanguard: target-date funds](https://workplace.vanguard.com/investment/strategies/tdf-your-options.html)
- [Bundl](https://github.com/rusrio/bundl) · [Weighted Hook Index](https://hackmd.io/@wO0YbFFVSdmBMKPKbM7IYA/Bk77-G0vc) · [Dexin](https://ethglobal.com/showcase/dexin-64bp5)
- [Bankrate: airport currency exchange costs](https://www.bankrate.com/personal-finance/common-misconceptions-about-currency-exchange)
- [Experian: foreign transaction fees on cards (1–3%)](https://www.experian.com/blogs/ask-experian/what-is-a-foreign-transaction-fee/)
- [Revolut: Standard plan fees (exchange limit, 1% after)](https://www.revolut.com/en-HR/legal/standard-fees)
- [Revolut: spare change round-ups](https://help.revolut.com/en-ES/help/app-features/vaults/how-do-spare-change-round-ups-work/)
- [World Bank: Remittance Prices Worldwide, Q1 2025](https://remittanceprices.worldbank.org/sites/default/files/rpw_main_report_and_annex_q125_1_0.pdf)
- [ProofOfPool, ETHGlobal Lisbon 2026](https://ethglobal.com/showcase/proofofpool-vjo92)
- [FidelHook, HackMoney 2026](https://ethglobal.com/showcase/fidelhook-vb33o)
