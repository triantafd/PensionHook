# Notes for live judging

Short lines to have ready. Details: [ARCHITECTURE.md](ARCHITECTURE.md), [security-review.md](security-review.md).

- **One sentence:** every Uniswap v4 swap can save into your pension, and agents can trade for you, only inside
  limits the contracts enforce.
- **The thesis:** the intelligence isn't the point, the guardrails are. Any agent, rules-based or AI, acts only inside
  limits checked on-chain.
- **Agent-to-agent markets** (if asked): mandates are the safety layer agent-to-agent markets need: any agent, for any
  person, only inside limits the chain enforces. Next step: agents paying other agents (x402-style), with spending
  limits inside the same mandate.
- **Why is the fund manager not an AI?** A pension fund's trades should be predictable and explainable. The AI is on
  the user's side ("tell your agent"), and even there the contract has the last word.
- **What was built during the event?** The fund-manager agent with `rebalance()` and the FundRouter, mandates in the
  hook, the demo trading bot, "Tell your agent" (LLM), and the UI for all of it. Everything before is tagged
  `pre-hackathon`.
- **Biggest known risks** (from our own review): the owner can replace a price feed (F1); a signed saving isn't tied
  to one swap, so someone could use it first, but can't take anything (F4). Both are fixes for after the hackathon.
- **What's mock:** tokens, price feeds, KYC, the demo clock, and a script that plays the arbitrage bots on testnet.
