/**
 * Demo state for the presentation (testnet only).
 *
 *   npx tsx scripts/demo.ts reset   clock to real time, prices to deploy values, pools at the feed price
 *   npx tsx scripts/demo.ts seed    demo wallets with history (see below)
 *   npx tsx scripts/demo.ts all     reset + seed
 *
 * Reads PRIVATE_KEY (the deployer = demo admin) and UNICHAIN_SEPOLIA_RPC_URL from the root .env.
 * Demo wallet keys are created once and kept in the root .env.demo (git-ignored, never committed).
 * DEMO_CHAIN=31337 runs against a local Anvil (deployments/31337.json).
 *
 * Seed:
 *   maria      fresh wallet with gas and 10,000 mEURC: onboarding and the first saving swap happen live
 *   bot        non-member with mETH: big ETH → $ swap paying the full fee to LPs
 *   member1-3  verified members of Fund 2071 with a few saving swaps each
 *   member3    then withdraws half early: the 10% penalty stays with the others ("Left by early leavers")
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  createWalletClient,
  formatEther,
  http,
  maxUint256,
  parseEther,
  parseUnits,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { foundry, unichainSepolia } from "viem/chains";

import { makeDemo, type Deployment } from "../api/_demo";
import { memberRegistryAbi } from "../src/abis/memberRegistryAbi";
import { mockTokenAbi } from "../src/abis/mockTokenAbi";
import { pensionVaultAbi } from "../src/abis/pensionVaultAbi";
import { poolSwapTestAbi } from "../src/abis/poolSwapTestAbi";
import { encodeHookData, MAX_SQRT_PRICE, MIN_SQRT_PRICE, randomNonce, saveTypes } from "../src/lib/swap";

const root = new URL("../../", import.meta.url);
const env = (file: string) =>
  existsSync(new URL(file, root))
    ? Object.fromEntries(
        readFileSync(new URL(file, root), "utf8")
          .split("\n")
          .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/))
          .filter((m): m is RegExpMatchArray => !!m)
          .map((m) => [m[1], m[2]!.replace(/^["']|["']$/g, "")]),
      )
    : {};

const local = process.env.DEMO_CHAIN === "31337";
const chain: Chain = local ? foundry : unichainSepolia;
const vars = { ...env(".env"), ...process.env };
const rpc = local ? "http://127.0.0.1:8545" : vars.UNICHAIN_SEPOLIA_RPC_URL ?? "https://sepolia.unichain.org";
const adminKey = (local ? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" : vars.PRIVATE_KEY) as Hex;
if (!adminKey) throw new Error("PRIVATE_KEY missing in the root .env");
const d = JSON.parse(readFileSync(new URL(`contracts/deployments/${chain.id}.json`, root), "utf8")) as Deployment;
const demo = makeDemo(d, chain, rpc, adminKey);
const { pc, send } = demo;

// ------------------------------------------------------------------ demo wallets (.env.demo)
const NAMES = ["maria", "bot", "member1", "member2", "member3"] as const;
type Name = (typeof NAMES)[number];
const walletsFile = local ? ".env.demo.local" : ".env.demo";

function wallets(): Record<Name, Hex> {
  const have = env(walletsFile);
  const out = {} as Record<Name, Hex>;
  let changed = false;
  for (const n of NAMES) {
    const k = `DEMO_${n.toUpperCase()}_KEY`;
    out[n] = (have[k] as Hex) ?? generatePrivateKey();
    if (!have[k]) changed = true;
  }
  if (changed) {
    const body = NAMES.map((n) => `DEMO_${n.toUpperCase()}_KEY=${out[n]}`).join("\n");
    writeFileSync(new URL(walletsFile, root), `# Demo wallets (testnet only). Created by web/scripts/demo.ts. Never commit.\n${body}\n`);
    console.log(`created ${walletsFile} (git-ignored)`);
  }
  return out;
}

const log = (...a: unknown[]) => console.log("  ", ...a);

// ------------------------------------------------------------------ helpers
async function gas(to: Address, min = parseEther("0.003")) {
  const bal = await pc.getBalance({ address: to });
  if (bal >= min) return;
  const hash = await demo.wc.sendTransaction({ to, value: min * 2n - bal, chain, account: demo.wc.account! });
  await pc.waitForTransactionReceipt({ hash });
}

async function mint(token: Address, to: Address, amount: bigint) {
  const bal = await pc.readContract({ abi: mockTokenAbi, address: token, functionName: "balanceOf", args: [to] });
  if (bal < amount) await send({ abi: mockTokenAbi, address: token, functionName: "mint", args: [to, amount - bal] } as never);
}

async function swap(key: Hex, pool: Deployment["poolEURC_USDC"], tokenIn: Address, amountIn: bigint, save: { vintage: number } | null) {
  const account = privateKeyToAccount(key);
  const wc = createWalletClient({ account, chain, transport: http(rpc) });
  const allowance = await pc.readContract({ abi: mockTokenAbi, address: tokenIn, functionName: "allowance", args: [account.address, d.swapRouter] });
  if (allowance < amountIn) {
    const h = await wc.writeContract({ abi: mockTokenAbi, address: tokenIn, functionName: "approve", args: [d.swapRouter, maxUint256] });
    await pc.waitForTransactionReceipt({ hash: h });
  }
  let hookData: Hex = "0x";
  if (save) {
    const intent = {
      user: account.address,
      contributionBps: 65535, // pool default
      vintage: save.vintage,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
      nonce: randomNonce(),
    };
    const sig = await wc.signTypedData({
      domain: { name: "SwapToRetire", version: "1", chainId: chain.id, verifyingContract: d.pensionHook },
      types: saveTypes,
      primaryType: "Save",
      message: intent,
    });
    hookData = encodeHookData(intent, sig);
  }
  const zeroForOne = tokenIn.toLowerCase() === pool.currency0.toLowerCase();
  const h = await wc.writeContract({
    abi: poolSwapTestAbi,
    address: d.swapRouter,
    functionName: "swap",
    gas: 1_500_000n,
    args: [
      { currency0: pool.currency0, currency1: pool.currency1, fee: pool.fee, tickSpacing: pool.tickSpacing, hooks: pool.hooks },
      { zeroForOne, amountSpecified: -amountIn, sqrtPriceLimitX96: zeroForOne ? MIN_SQRT_PRICE + 1n : MAX_SQRT_PRICE - 1n },
      { takeClaims: false, settleUsingBurn: false },
      hookData,
    ],
  });
  const r = await pc.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error(`swap reverted ${h}`);
  // keep the pools at the feed price so the next saving buys ETFs
  await demo.realignHooked();
  return h;
}

// ------------------------------------------------------------------ steps
async function reset() {
  console.log("reset: clock, prices, pools");
  const pools = await demo.reset();
  log("pools", pools.map((p) => `${p.poolId.slice(0, 8)} ${p.devBps}bps${p.swapped ? " → 0" : ""}`).join(", "));
}

async function seed() {
  const w = wallets();
  const addr = Object.fromEntries(NAMES.map((n) => [n, privateKeyToAccount(w[n]).address])) as Record<Name, Address>;
  console.log("seed: wallets");
  for (const n of NAMES) log(n.padEnd(8), addr[n]);

  console.log("gas + tokens");
  for (const n of NAMES) await gas(addr[n]);
  await mint(d.mEURC, addr.maria, parseUnits("10000", 6));
  for (const n of ["member1", "member2", "member3"] as const) await mint(d.mEURC, addr[n], parseUnits("20000", 6));
  await mint(d.mETH, addr.bot, parseEther("40"));

  console.log("members of Fund 2071 with saving swaps");
  let fresh = false;
  const plan: Record<"member1" | "member2" | "member3", number[]> = { member1: [2500, 1800, 3200], member2: [1200, 2500], member3: [4000, 900] };
  for (const [n, amounts] of Object.entries(plan) as [keyof typeof plan, number[]][]) {
    const m = await pc.readContract({ abi: memberRegistryAbi, address: d.memberRegistry, functionName: "members", args: [addr[n]] });
    if (!m[0]) await demo.verify(addr[n], 2071);
    const vintages = await pc.readContract({ abi: pensionVaultAbi, address: d.pensionVault, functionName: "vintagesOf", args: [addr[n]] });
    if (vintages.length > 0) {
      log(n, "already has savings, skipped");
      continue;
    }
    fresh = true;
    for (const a of amounts) {
      await swap(w[n], d.poolEURC_USDC, d.mEURC, parseUnits(String(a), 6), { vintage: 2071 });
      log(n, `saving swap €${a}`);
    }
  }

  console.log("bot: ETH → $ without saving (full fee to LPs)");
  await swap(w.bot, d.poolETH_USDC, d.mETH, parseEther("8"), null);
  log("bot swapped 8 mETH");

  console.log("member3 leaves early (50%): the penalty stays with the other members");
  const pos = await pc.readContract({ abi: pensionVaultAbi, address: d.pensionVault, functionName: "positionOf", args: [addr.member3, 2071] });
  if (fresh && pos.contributionShares > 0n) {
    const wc3 = createWalletClient({ account: privateKeyToAccount(w.member3), chain, transport: http(rpc) });
    const h = await wc3.writeContract({ abi: pensionVaultAbi, address: d.pensionVault, functionName: "withdraw", args: [2071, 5000n, addr.member3] });
    await pc.waitForTransactionReceipt({ hash: h });
    log("member3 withdrew 50%");
  } else log("already done on an earlier run");

  console.log(`\nMaria: ${addr.maria} (import DEMO_MARIA_KEY from ${walletsFile} into MetaMask)`);
  console.log(`admin gas left: ${formatEther(await pc.getBalance({ address: demo.admin }))} ETH`);
}

const cmd = process.argv[2] ?? "all";
if (cmd === "reset" || cmd === "all") await reset();
if (cmd === "seed" || cmd === "all") await seed();
if (!["reset", "seed", "all"].includes(cmd)) console.log("usage: npx tsx scripts/demo.ts reset|seed|all");
