/**
 * One run of both agents, then exit. Railway runs it on a schedule (cron, every 10 minutes); the site's buttons
 * call the same code through /api/fund-manager and /api/demo-trader.
 *
 *   1. arbitrage stand-in (testnet only): pools back to the oracle price
 *   2. fund manager: at most one rebalance per fund
 *   3. demo trading bot, its own strategy (DCA €250 per run) for every owner who gave it a mandate
 *
 *   npx tsx scripts/agent.ts [--no-arb] [--no-dca] [--owners 0xA,0xB]
 *
 * Env (Railway variables, or the root .env locally):
 *   FUND_MANAGER_PRIVATE_KEY   the agent's own wallet (vault.manager). Only allowed to call rebalance().
 *   DEMO_ADMIN_PRIVATE_KEY     testnet arbitrage stand-in (realign); PRIVATE_KEY locally. Optional.
 *   DEMO_TRADER_PRIVATE_KEY    the demo trading bot's own wallet. Optional (no DCA without it).
 *   INDEXER_URL                where to find the bot's owners (default: the live indexer).
 *   DEMO_RPC_URL               RPC without an Origin allowlist (UNICHAIN_SEPOLIA_RPC_URL locally).
 * DEMO_CHAIN=31337 runs against a local Anvil (deployments/31337.json, Anvil keys).
 */
import { existsSync, readFileSync } from "node:fs";
import type { Address, Chain, Hex } from "viem";
import { foundry, unichainSepolia } from "viem/chains";

import { makeAgent } from "../api/_agent";
import { makeDemo, type Deployment } from "../api/_demo";
import { deployment1301 } from "../src/deployment.gen";

const root = new URL("../../", import.meta.url);
const fileEnv = existsSync(new URL(".env", root))
  ? Object.fromEntries(
      readFileSync(new URL(".env", root), "utf8")
        .split("\n")
        .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/))
        .filter((m): m is RegExpMatchArray => !!m)
        .map((m) => [m[1], m[2]!.replace(/^["']|["']$/g, "")]),
    )
  : {};
const vars: Record<string, string | undefined> = { ...fileEnv, ...process.env };

const local = vars.DEMO_CHAIN === "31337";
const chain: Chain = local ? foundry : unichainSepolia;
const rpc = local
  ? "http://127.0.0.1:8545"
  : (vars.DEMO_RPC_URL ?? vars.UNICHAIN_SEPOLIA_RPC_URL ?? "https://sepolia.unichain.org");
const managerKey = (local ? "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" : vars.FUND_MANAGER_PRIVATE_KEY) as Hex;
const adminKey = (local
  ? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
  : (vars.DEMO_ADMIN_PRIVATE_KEY ?? vars.PRIVATE_KEY)) as Hex | undefined;
if (!managerKey) throw new Error("FUND_MANAGER_PRIVATE_KEY is not set");
const traderKey = (local ? "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6" : vars.DEMO_TRADER_PRIVATE_KEY) as
  | Hex
  | undefined;
const indexer = vars.INDEXER_URL ?? "https://pensionhook-production.up.railway.app";
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

// Unichain Sepolia: the generated copy inside web/ (the Railway image only contains web/). Anvil: the deploy output.
const d = (local
  ? JSON.parse(readFileSync(new URL(`contracts/deployments/${chain.id}.json`, root), "utf8"))
  : deployment1301) as unknown as Deployment;

async function main() {
  if (adminKey && !process.argv.includes("--no-arb")) {
    const pools = await makeDemo(d, chain, rpc, adminKey).realignAll();
    const moved = pools.filter((p) => p.swapped).map((p) => `${p.poolId.slice(0, 8)} ${p.devBps}bps`);
    console.log(`arbitrage stand-in: ${moved.length ? moved.join(", ") : "pools at the oracle price"}`);
  }
  const run = await makeAgent(d, chain, rpc, managerKey).run();
  console.log(`agent ${run.agent}`);
  for (const f of run.funds) {
    console.log(`  ${f.vintage}  ${f.action.padEnd(12)} ${f.note}${f.tx ? `  ${f.tx}` : ""}`);
  }
  if (!run.funds.length) console.log("  no funds with money, or the manager is paused");

  if (adminKey && traderKey && !process.argv.includes("--no-dca")) {
    const demo = makeDemo(d, chain, rpc, adminKey, traderKey);
    const owners = (arg("--owners")?.split(",") ??
      ((await (await fetch(`${indexer}/mandates/agent/${demo.trader}`)).json()) as { mandates: { owner: string }[] }).mandates.map(
        (m) => m.owner,
      )) as Address[];
    console.log(`demo trading bot ${demo.trader}: ${owners.length} owner(s)`);
    for (const r of await demo.botDca(owners)) {
      console.log(`  ${r.owner.slice(0, 8)}  ${r.action.padEnd(8)} ${r.note}${r.hash ? `  ${r.hash}` : ""}`);
    }
  }
}

main().catch((e) => {
  console.error((e as { shortMessage?: string }).shortMessage ?? e);
  process.exit(1);
});
