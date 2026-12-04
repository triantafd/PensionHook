/**
 * "Tell your agent": turns one sentence into one trade plan with an LLM. The model never signs or sends
 * anything: it only returns a structured plan; the server clamps it, the bot executes it, and the hook checks
 * the saving against the owner's mandate on-chain.
 */
export type Plan = {
  direction: "eur_to_usd" | "usd_to_eur";
  amount: number; // in the input currency (€ for eur_to_usd, $ for usd_to_eur)
  saveBps: number; // what the user asked for; defaults to the mandate's maximum
  reason: string;
};

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["direction", "amount", "save_percent", "reason"],
  properties: {
    direction: { type: "string", enum: ["eur_to_usd", "usd_to_eur"] },
    amount: { type: "number", description: "Amount in the input currency" },
    save_percent: { type: "number", description: "Percent of the swap to save into the pension" },
    reason: { type: "string", description: "One short sentence for the user" },
  },
} as const;

export async function planTrade(text: string, mandatePercent: number): Promise<Plan> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("The AI agent is not configured (OPENAI_API_KEY).");
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      temperature: 0,
      max_tokens: 200,
      response_format: { type: "json_schema", json_schema: { name: "trade_plan", strict: true, schema } },
      messages: [
        {
          role: "system",
          content:
            "You are a trading agent for one user on a testnet app. The only market is euros <-> US dollars. " +
            "Turn the user's message into exactly one swap. eur_to_usd spends euros, usd_to_eur spends dollars; " +
            "amount is in the currency being spent (between 10 and 5000; if the user names the other currency, convert at about 1.08 dollars per euro). " +
            `Each swap also saves a percent into the user's pension. If the user names a saving percent, use exactly that number, even if it is above their limit of ${mandatePercent}% (the contract will decide). ` +
            `Otherwise use ${mandatePercent}. ` +
            "The reason is one short, friendly sentence in English. If the message is not about a swap, plan 100 euros to dollars and say so in the reason.",
        },
        { role: "user", content: text },
      ],
    }),
  });
  const data = (await r.json()) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
  if (!r.ok) throw new Error(data.error?.message ?? `AI request failed (${r.status})`);
  const raw = JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as {
    direction: Plan["direction"];
    amount: number;
    save_percent: number;
    reason: string;
  };
  return {
    direction: raw.direction === "usd_to_eur" ? "usd_to_eur" : "eur_to_usd",
    amount: Math.min(Math.max(Math.round(Number(raw.amount) || 100), 10), 5000),
    saveBps: Math.min(Math.max(Math.round((Number(raw.save_percent) || mandatePercent) * 100), 1), 500),
    reason: String(raw.reason ?? "").slice(0, 160),
  };
}
