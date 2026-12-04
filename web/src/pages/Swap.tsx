import { TestFunds } from "../components/TestFunds";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { PiggyDrop } from "../components/Piggy";
import { Link } from "react-router-dom";
import {
  formatUnits,
  maxUint256,
  parseEventLogs,
  parseUnits,
  UserRejectedRequestError,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { useAccount, useBalance, usePublicClient, useReadContracts, useSignTypedData, useSwitchChain, useWriteContract } from "wagmi";

import { glidePathAbi } from "../abis/glidePathAbi";
import { demoClockAbi } from "../abis/demoClockAbi";
import { mockTokenAbi } from "../abis/mockTokenAbi";
import { pensionHookAbi } from "../abis/pensionHookAbi";
import { pensionVaultAbi } from "../abis/pensionVaultAbi";
import { poolSwapTestAbi } from "../abis/poolSwapTestAbi";
import { v4QuoterAbi } from "../abis/v4QuoterAbi";
import { chain, deployment, tokens, txUrl } from "../lib/deployment";
import { demoApi } from "../lib/demoApi";
import { useMyFund } from "../lib/fund";
import { useMoney } from "../lib/money";
import {
  encodeHookData,
  eq,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  pairs,
  poolKey,
  randomNonce,
  saveDomain,
  saveTypes,
  storeBps,
  storedBps,
  type Pair,
  type SaveIntent,
} from "../lib/swap";

// A saving swap uses ~530–860k gas (more on a first, cold swap). Set it explicitly: a wallet's gas estimate finds the lowest gas at which the
// transaction does not revert, and at that gas the hook's try/catch could fall back to "kept in cash".
const SAVING_GAS = 1_500_000n;

const fmt = (v: bigint, decimals: number, digits = 2) =>
  Number(formatUnits(v, decimals)).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Mono amount size that still fits next to the token pill on a 360px phone. */
const amountSize = (text: string) =>
  text.length > 12
    ? "text-xl sm:text-2xl"
    : text.length > 9
      ? "text-2xl sm:text-3xl"
      : text.length > 7
        ? "text-[28px] sm:text-[32px]"
        : "text-[28px] sm:text-4xl";

/** Received amount: fewer decimals as it grows, so it fits next to the token pill. */
const outText = (v: bigint, decimals: number) => {
  const n = Number(formatUnits(v, decimals));
  return fmt(v, decimals, n >= 10_000 ? 0 : decimals > 6 && n < 10 ? 4 : 2);
};

function parseAmount(s: string, decimals: number): bigint {
  try {
    const clean = s.replace(/,/g, "").trim();
    return clean ? parseUnits(clean, decimals) : 0n;
  } catch {
    return 0n;
  }
}

type Stage = "edit" | "review" | "working" | "done";
type Step = { label: string; state: "todo" | "doing" | "done" };
type Result = {
  hash: Hex;
  received: bigint;
  intoFundUsd: bigint;
  contributionUsd: bigint;
  cashbackUsd: bigint;
  spy: boolean;
  qqq: boolean;
  keptInCash: boolean;
  saved: boolean;
};

export function Swap() {
  const { address, chainId, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChain } = useSwitchChain();
  const publicClient = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const { signTypedDataAsync } = useSignTypedData();
  const fund = useMyFund();
  const money = useMoney();

  const [pairId, setPairId] = useState<Pair["id"]>("eur");
  const pair = pairs.find((p) => p.id === pairId)!;
  const [flipped, setFlipped] = useState(false);
  const tokenIn = flipped ? pair.usdc : pair.base;
  const tokenOut = flipped ? pair.base : pair.usdc;
  const inInfo = tokens[tokenIn.toLowerCase()]!;
  const outInfo = tokens[tokenOut.toLowerCase()]!;
  const zeroForOne = eq(tokenIn, pair.pool.currency0);

  const [amountStr, setAmountStr] = useState("2,500");
  const amountIn = parseAmount(amountStr, inInfo.decimals);
  const [saveOn, setSaveOn] = useState(true);
  const [editingBps, setEditingBps] = useState(false);
  const [bpsOverride, setBpsOverride] = useState<number | null>(() => storedBps("eur"));

  const [stage, setStage] = useState<Stage>("edit");
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  // Keep the hooked pools at the feed price so the saving buys S&P 500 / Nasdaq (see ROADMAP, Phase 5).
  useEffect(() => {
    demoApi.realign();
  }, []);

  const wrongChain = isConnected && chainId !== chain.id;
  const me = address ?? "0x0000000000000000000000000000000000000000";

  // -------------------------------------------------------------- on-chain reads
  const reads = useReadContracts({
    allowFailure: true,
    contracts: [
      { abi: pensionHookAbi, address: deployment.pensionHook, functionName: "poolConfig", args: [pair.pool.poolId], chainId: chain.id },
      { abi: mockTokenAbi, address: tokenIn, functionName: "balanceOf", args: [me], chainId: chain.id },
      { abi: mockTokenAbi, address: tokenIn, functionName: "allowance", args: [me, deployment.swapRouter], chainId: chain.id },
      { abi: mockTokenAbi, address: tokenIn, functionName: "faucetAmount", chainId: chain.id },
      { abi: pensionVaultAbi, address: deployment.pensionVault, functionName: "valueOf", args: [tokenIn, amountIn], chainId: chain.id },
      { abi: demoClockAbi, address: deployment.demoClock, functionName: "time", chainId: chain.id },
    ],
    query: { refetchInterval: 15_000 },
  });
  const cfg = reads.data?.[0]?.result as readonly [boolean, number, number, number] | undefined;
  const balance = reads.data?.[1]?.result as bigint | undefined;
  const allowance = (reads.data?.[2]?.result as bigint | undefined) ?? 0n;
  const faucetAmount = reads.data?.[3]?.result as bigint | undefined;
  const volumeUsd = (reads.data?.[4]?.result as bigint | undefined) ?? 0n;
  const clockTime = reads.data?.[5]?.result as bigint | undefined;
  const gas = useBalance({ address, chainId: chain.id, query: { enabled: !!address } });

  const baseFee = cfg?.[1] ?? 0;
  const memberFee = cfg?.[2] ?? 0;
  const defaultBps = cfg?.[3] ?? (pairId === "eur" ? 200 : 100);
  const bps = bpsOverride ?? defaultBps;

  // -------------------------------------------------------------- preview (same maths as PensionHook._save)
  const contribution = saveOn ? (amountIn * BigInt(bps)) / 10_000n : 0n;
  let cashback = 0n;
  if (contribution > 0n && fund.isMember && memberFee < baseFee && volumeUsd > 0n) {
    const eligibleUsd = fund.remainingCapUsd < volumeUsd ? fund.remainingCapUsd : volumeUsd;
    const eligibleIn = (amountIn * eligibleUsd) / volumeUsd;
    cashback = (eligibleIn * BigInt(baseFee - memberFee)) / 1_000_000n;
  }
  const taken = contribution + cashback;
  const usdOf = (amt: bigint) => (amountIn > 0n ? (volumeUsd * amt) / amountIn : 0n);
  const intoFundUsd = usdOf(taken);
  const feeUsd = usdOf(((amountIn - taken) * BigInt(cashback > 0n ? memberFee : baseFee)) / 1_000_000n);

  const mix = useReadContracts({
    allowFailure: true,
    contracts: [
      {
        abi: glidePathAbi,
        address: deployment.glidePath,
        functionName: "targetMix",
        args: [BigInt(fund.vintage), clockTime ?? 0n],
        chainId: chain.id,
      },
    ],
    query: { enabled: clockTime !== undefined },
  });
  const mixBps = mix.data?.[0]?.result as readonly [bigint, bigint, bigint] | undefined;

  // Output estimate: the pool swaps amountIn - taken (fee may be a bit lower for members, so "≈").
  const quote = useQuery({
    queryKey: ["quote", pair.pool.poolId, zeroForOne, (amountIn - taken).toString()],
    enabled: !!publicClient && amountIn > taken && amountIn > 0n,
    staleTime: 10_000,
    queryFn: async () => {
      const { result } = await publicClient!.simulateContract({
        abi: v4QuoterAbi,
        address: deployment.quoter,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey: poolKey(pair.pool), zeroForOne, exactAmount: amountIn - taken, hookData: "0x" }],
      });
      return result[0];
    },
  });

  // Price impact of the pool itself (testnet pools are small): value out vs value of the swapped part.
  const outValue = useReadContracts({
    allowFailure: true,
    contracts: [
      { abi: pensionVaultAbi, address: deployment.pensionVault, functionName: "valueOf", args: [tokenOut, quote.data ?? 0n], chainId: chain.id },
    ],
    query: { enabled: quote.data !== undefined },
  });
  const outUsd = outValue.data?.[0]?.result as bigint | undefined;
  const swappedUsd = usdOf(amountIn - taken);
  const impactPct = outUsd !== undefined && swappedUsd > 0n ? Number(((swappedUsd - outUsd) * 10_000n) / swappedUsd) / 100 : 0;
  const bigImpact = impactPct > 1;

  // -------------------------------------------------------------- actions
  const notEnough = balance !== undefined && amountIn > balance;
  const noTokens = isConnected && !wrongChain && balance === 0n;
  const noGas = isConnected && gas.data?.value === 0n;

  async function getTestTokens() {
    if (!address || !faucetAmount) return;
    setError(null);
    try {
      const hash = await writeContractAsync({
        abi: mockTokenAbi,
        address: tokenIn,
        functionName: "faucet",
        args: [address, faucetAmount],
        chainId: chain.id,
      });
      await publicClient!.waitForTransactionReceipt({ hash });
      await reads.refetch();
    } catch (e) {
      setError(explain(e));
    }
  }

  async function confirm() {
    if (!address || !publicClient) return;
    setError(null);
    const needApprove = allowance < amountIn;
    const plan: Step[] = [
      ...(needApprove ? [{ label: `Approve ${inInfo.symbol} · first time only`, state: "todo" as const }] : []),
      ...(saveOn ? [{ label: "Sign your saving · free", state: "todo" as const }] : []),
      { label: saveOn ? "Swap and invest · confirm in your wallet" : "Swap · confirm in your wallet", state: "todo" },
    ];
    setSteps(plan);
    setStage("working");
    let i = 0;
    const mark = (s: Step["state"]) => {
      const idx = i; // capture now: the state update runs later, after i++
      setSteps((prev) => prev.map((x, k) => (k === idx ? { ...x, state: s } : x)));
    };

    try {
      if (needApprove) {
        mark("doing");
        const hash = await writeContractAsync({
          abi: mockTokenAbi,
          address: tokenIn,
          functionName: "approve",
          args: [deployment.swapRouter, maxUint256],
          chainId: chain.id,
        });
        await publicClient.waitForTransactionReceipt({ hash });
        mark("done");
        i++;
      }

      let hookData: Hex = "0x";
      if (saveOn) {
        mark("doing");
        const intent: SaveIntent = {
          user: address,
          contributionBps: bps,
          vintage: fund.vintage,
          deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
          nonce: randomNonce(),
        };
        const signature = await signTypedDataAsync({
          domain: saveDomain(chain.id),
          types: saveTypes,
          primaryType: "Save",
          message: intent,
        });
        hookData = encodeHookData(intent, signature);
        mark("done");
        i++;
      }

      mark("doing");
      const swapIdx = i;
      const hash = await writeContractAsync({
        abi: poolSwapTestAbi,
        address: deployment.swapRouter,
        functionName: "swap",
        args: [
          poolKey(pair.pool),
          { zeroForOne, amountSpecified: -amountIn, sqrtPriceLimitX96: zeroForOne ? MIN_SQRT_PRICE + 1n : MAX_SQRT_PRICE - 1n },
          { takeClaims: false, settleUsingBurn: false },
          hookData,
        ],
        chainId: chain.id,
        gas: SAVING_GAS,
      });
      setSteps((prev) =>
        prev.map((x, k) => (k === swapIdx ? { ...x, label: saveOn ? "Swapping and investing · ~2 seconds" : "Swapping · ~2 seconds" } : x)),
      );
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The transaction reverted.");
      demoApi.realign();
      mark("done");
      setResult(readReceipt(receipt, address, tokenOut, saveOn));
      setStage("done");
      reads.refetch();
      fund.refetch();
    } catch (e) {
      setError(explain(e));
      setStage("review");
    }
  }

  const button = useMemo(() => {
    if (!isConnected) return { label: "Connect wallet", onClick: () => openConnectModal?.(), disabled: false };
    if (wrongChain) return { label: "Switch to Unichain Sepolia", onClick: () => switchChain({ chainId: chain.id }), disabled: false };
    if (amountIn === 0n) return { label: "Enter an amount", disabled: true };
    if (notEnough) return { label: `Not enough ${inInfo.symbol}`, disabled: true };
    return { label: "Review swap", onClick: () => setStage("review"), disabled: false };
  }, [isConnected, wrongChain, amountIn, notEnough, inInfo.symbol, openConnectModal, switchChain]);

  const pickPair = (id: Pair["id"]) => {
    setPairId(id);
    setFlipped(false);
    setAmountStr(id === "eur" ? "2,500" : "1");
    setBpsOverride(storedBps(id));
    setEditingBps(false);
  };

  // -------------------------------------------------------------- view
  return (
    <div className="mx-auto grid max-w-[1200px] grid-cols-1 items-start gap-8 px-3 pb-20 pt-6 sm:px-5 sm:pt-10 md:px-8 md:pt-12 lg:grid-cols-2">
      <TestFunds className="lg:col-span-2" />
      <section aria-label="Swap" className="card flex min-w-0 flex-col gap-3 rounded-[24px] p-3 sm:rounded-[28px] sm:p-5 md:p-6">
        <div role="tablist" className="grid grid-cols-2 gap-1.5 rounded-[14px] bg-white/5 p-1">
          {pairs.map((p) => (
            <button
              key={p.id}
              role="tab"
              type="button"
              aria-selected={p.id === pairId}
              onClick={() => pickPair(p.id)}
              className={`rounded-[10px] py-2.5 text-[15px] ${p.id === pairId ? "bg-bright font-semibold text-ink" : "font-medium text-muted hover:text-bright"}`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] bg-white/5 px-4 py-4 sm:px-5">
          <label htmlFor="payin" className="text-sm text-muted">
            You pay
          </label>
          <div className="flex items-center justify-between gap-3">
            <input
              id="payin"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9.,]/g, ""))}
              onBlur={() => amountIn > 0n && setAmountStr(fmt(amountIn, inInfo.decimals).replace(/\.00$/, ""))}
              className={`min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-bright outline-none ${amountSize(amountStr)}`}
            />
            <span className="pill shrink-0 bg-white/10 px-3 py-2 font-semibold text-bright sm:px-3.5">{inInfo.symbol}</span>
          </div>
          {noTokens ? (
            <div className="mt-2 flex flex-col gap-2 rounded-2xl border border-dashed border-warn/60 bg-warn/5 p-4">
              <span className="font-semibold text-bright">You have no {inInfo.symbol} yet</span>
              <span className="text-sm text-muted">It's a testnet. Get free test tokens to try a saving swap.</span>
              <button type="button" onClick={getTestTokens} className="pill self-start bg-warn px-4 py-2.5 text-sm font-semibold text-ink">
                Get {faucetAmount ? fmt(faucetAmount, inInfo.decimals, 0) : ""} test {inInfo.symbol}
              </button>
            </div>
          ) : (
            <span className={`text-[13px] ${notEnough ? "text-warn" : "text-dim"}`}>
              {balance !== undefined ? `Balance ${fmt(balance, inInfo.decimals)}` : " "}
            </span>
          )}
        </div>

        <button
          type="button"
          aria-label="Flip direction"
          onClick={() => setFlipped(!flipped)}
          className="-my-5 z-10 mx-auto flex h-10 w-10 items-center justify-center rounded-xl border-4 border-ink bg-white/10 text-bright hover:bg-white/20"
        >
          ↓
        </button>

        <div className="flex flex-col gap-2 rounded-[20px] bg-white/5 px-4 py-4 sm:px-5">
          <span className="text-sm text-muted">You receive</span>
          <div className="flex items-center justify-between gap-3">
            <span
              className={`min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono leading-tight text-bright ${amountSize(quote.data !== undefined ? outText(quote.data, outInfo.decimals) : "")}`}
            >
              {quote.data !== undefined ? (
                <>
                  <span className="mr-1.5 text-lg text-dim sm:text-2xl">≈</span>
                  {outText(quote.data, outInfo.decimals)}
                </>
              ) : amountIn > 0n ? (
                "…"
              ) : (
                "0.00"
              )}
            </span>
            <span className="pill shrink-0 bg-white/10 px-3 py-2 font-semibold text-bright sm:px-3.5">{outInfo.symbol}</span>
          </div>
          {bigImpact && (
            <span className="text-[13px] leading-snug text-warn">
              You get {impactPct.toFixed(1)}% less than the market rate: this testnet pool is small for this amount.
              {saveOn ? " Your saving may stay as cash instead of buying S&P 500 / Nasdaq." : ""} Try a smaller amount.
            </span>
          )}
          {saveOn && !bigImpact && (
            <span className="self-start rounded-full border border-good/35 bg-good/10 px-3 py-1.5 text-[13px] text-good">
              ✓ Same rate as a normal swap · the saving goes to your pension
            </span>
          )}
        </div>

        <div className={`flex items-center justify-between gap-3 rounded-[18px] border px-4 py-3.5 ${saveOn ? "border-pink/50" : "border-white/15"}`}>
          <div className="flex flex-col gap-0.5">
            <span className="text-[15px] font-semibold text-bright">
              Save {(bps / 100).toLocaleString("en-US")}% on this swap ·{" "}
              <button type="button" className="font-medium text-pink" onClick={() => setEditingBps(!editingBps)}>
                change
              </button>
            </span>
            <span className="text-[13px] text-muted">Off = a normal swap at the same price</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={saveOn}
            aria-label="Save on this swap"
            onClick={() => setSaveOn(!saveOn)}
            className={`relative h-[30px] w-[52px] shrink-0 rounded-full ${saveOn ? "bg-pink" : "bg-white/20"}`}
          >
            <span className={`absolute top-[3px] h-6 w-6 rounded-full bg-ink transition-all ${saveOn ? "right-[3px]" : "left-[3px]"}`} />
          </button>
        </div>
        {editingBps && (
          <label className="flex items-center gap-3 px-1 text-sm text-muted">
            0%
            <input
              type="range"
              min={0}
              max={500}
              step={50}
              value={bps}
              onChange={(e) => {
                const v = Number(e.target.value);
                setBpsOverride(v);
                storeBps(pairId, v);
              }}
              className="flex-1 accent-pink"
            />
            5%
          </label>
        )}

        {isConnected && !wrongChain && fund.source === "default" && saveOn && (
          <div className="flex flex-col gap-2 rounded-2xl border border-warn/50 bg-warn/5 p-4 text-sm">
            <span className="text-bright">
              Your saving goes to <b>Fund {fund.vintage}</b>: the year you turn 65 if you are about {65 - (fund.vintage - new Date().getFullYear())} now.
            </span>
            <span className="text-muted">Savings stay in the fund they go into, so pick your year before your first swap.</span>
            <Link to="/join" className="self-start font-semibold">
              Pick your year (20 seconds) →
            </Link>
          </div>
        )}

        {noGas && (
          <p className="m-0 text-[13px] text-warn">
            Your wallet has no Unichain Sepolia ETH for gas. A tiny amount is enough (bridge some Sepolia ETH).
          </p>
        )}

        <button
          type="button"
          disabled={button.disabled}
          onClick={button.onClick}
          className="pill bg-pink py-[18px] text-lg font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          {button.label}
        </button>
      </section>

      <section className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-5 rounded-[28px] border border-pink/35 bg-[linear-gradient(160deg,rgba(255,79,160,.14),rgba(255,255,255,.03)_60%)] p-7 md:p-8">
          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-xs uppercase tracking-[2px] text-muted">Into your pension</span>
            <span className="font-mono text-5xl leading-none text-pink md:text-[64px]">
              {saveOn ? money(intoFundUsd, { sign: true }) : money(0n)}
            </span>
            <span className="text-base text-bright">
              into{" "}
              <Link to="/join" className="text-bright underline decoration-white/30 underline-offset-4 hover:text-pink">
                Fund {fund.vintage}
              </Link>
              , in this same swap
            </span>
            <span className="text-[13px] text-dim">
              {saveOn
                ? `${(bps / 100).toLocaleString("en-US")}% saved ${money(usdOf(contribution))} · ${
                    cashback > 0n ? `cashback from LPs ${money(usdOf(cashback))}` : fund.isMember ? "no cashback on this swap" : "verify to get cashback from LPs"
                  }`
                : "Saving is off: this is a normal swap."}
            </span>
            {!fund.isMember && (
              <Link to="/join" className="text-[13px]">
                Join (20 seconds) to choose your year and get cashback →
              </Link>
            )}
          </div>
          <div className="flex flex-col gap-3 border-t border-white/10 pt-5">
            <span className="text-sm text-muted">Invested right away in</span>
            <div className="flex flex-wrap gap-2.5">
              <span className="rounded-[14px] bg-white/10 px-4 py-3 font-semibold text-bright">S&amp;P 500</span>
              <span className="rounded-[14px] bg-white/10 px-4 py-3 font-semibold text-bright">Nasdaq</span>
              <span className="rounded-[14px] border border-dashed border-white/20 px-4 py-3 text-sm text-muted">+ a little cash</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4 rounded-[22px] border border-warn/35 bg-warn/5 px-6 py-5">
          <span className="whitespace-nowrap font-mono text-[28px] text-warn">~{money(usdOf((amountIn * 2n) / 100n), { digits: 0 })}</span>
          <span className="text-[15px] leading-normal text-text">
            A bank keeps about 2% when you change money. Here that money goes to <b>your</b> pension, at the same pool price.
          </span>
        </div>
        <p className="mx-1 my-0 text-[13px] text-dim">Rate, pool fee and the exact mix are on the next step, Review.</p>
      </section>

      {stage !== "edit" && (
        <Modal onClose={stage === "working" ? undefined : () => setStage("edit")}>
          {stage === "review" && (
            <div className="flex flex-col gap-3">
              <h2 className="m-0 font-display text-2xl font-extrabold text-bright">Review your swap</h2>
              <Row a="You pay" b={`${fmt(amountIn, inInfo.decimals)} ${inInfo.symbol}`} />
              <Row a="You receive (estimate)" b={quote.data !== undefined ? `${fmt(quote.data, outInfo.decimals)} ${outInfo.symbol}` : "…"} />
              {bigImpact && <Row a="Price impact (small testnet pool)" b={`−${impactPct.toFixed(1)}%`} warn />}
              <Row
                a={`Pool fee · ${((cashback > 0n ? memberFee : baseFee) / 10_000).toLocaleString("en-US")}%${cashback > 0n ? " for members" : ""}`}
                b={money(feeUsd)}
              />
              <hr className="my-1 border-white/10" />
              {saveOn ? (
                <>
                  <Row a={`Into Fund ${fund.vintage}`} b={money(intoFundUsd, { sign: true })} strong />
                  <Row a={`· saved ${(bps / 100).toLocaleString("en-US")}%`} b={money(usdOf(contribution))} />
                  <Row a="· cashback from LPs" b={money(usdOf(cashback))} />
                  {mixBps && (
                    <Row
                      a="· mix"
                      b={`${Math.round(Number(mixBps[0]) / 100)}% S&P · ${Math.round(Number(mixBps[1]) / 100)}% Nasdaq · ${Math.round(Number(mixBps[2]) / 100)}% cash`}
                    />
                  )}
                  <Row a="Rate on the swapped part" b="same as a normal swap" good />
                </>
              ) : (
                <Row a="Saving" b="off · normal swap" />
              )}
              <hr className="my-1 border-white/10" />
              <p className="m-0 text-xs leading-normal text-dim">
                Your wallet asks{allowance < amountIn ? ": approve (first time only)," : ":"}
                {saveOn ? " a free signature for the saving," : ""} then the swap.
              </p>
              {error && <p className="m-0 text-sm text-warn">{error}</p>}
              <div className="mt-1 flex gap-2.5">
                <button type="button" onClick={() => setStage("edit")} className="pill flex-1 border border-white/20 py-3 font-semibold text-bright">
                  Back
                </button>
                <button type="button" onClick={confirm} className="pill flex-1 bg-pink py-3 font-semibold text-ink">
                  Confirm
                </button>
              </div>
            </div>
          )}

          {stage === "working" && (
            <div className="flex flex-col gap-3">
              <h2 className="m-0 font-display text-2xl font-extrabold text-bright">{saveOn ? "Saving and swapping" : "Swapping"}</h2>
              {steps.map((s) => (
                <Tick key={s.label} label={s.label} state={s.state} />
              ))}
              {saveOn && (
                <p className="m-0 text-xs leading-normal text-dim">
                  The swap, the saving and the S&amp;P 500 / Nasdaq purchase are <b className="text-muted">one transaction</b>. They all
                  happen, or none does.
                </p>
              )}
            </div>
          )}

          {stage === "done" && result && (
            <div className="flex flex-col gap-3">
              <span className="text-sm font-semibold text-good">Swap done</span>
              {result.saved ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <span className="font-mono text-[40px] leading-none text-pink">{money(result.intoFundUsd, { sign: true })}</span>
                      <span className="text-sm text-bright">into Fund {fund.vintage}</span>
                    </div>
                    <PiggyDrop size={112} />
                  </div>
                  <Tick label={`${money(result.contributionUsd)} saved`} state="done" />
                  {result.cashbackUsd > 0n && <Tick label={`${money(result.cashbackUsd)} cashback from LPs`} state="done" />}
                  {result.keptInCash ? (
                    <Tick label="Kept as cash this time: buying would have cost more than 1% (pool price moved). It stays in your fund." state="done" warn />
                  ) : (
                    <>
                      <Tick label="S&P 500 bought" state={result.spy ? "done" : "todo"} />
                      <Tick label="Nasdaq bought" state={result.qqq ? "done" : "todo"} />
                    </>
                  )}
                  <span className="text-xs text-dim">
                    All in this one transaction · you received {fmt(result.received, outInfo.decimals)} {outInfo.symbol}
                  </span>
                </>
              ) : (
                <span className="text-sm text-bright">
                  You received {fmt(result.received, outInfo.decimals)} {outInfo.symbol}. Saving was off.
                </span>
              )}
              <div className="mt-1 flex gap-2.5">
                <a href={txUrl(result.hash)} target="_blank" rel="noreferrer" className="pill flex-1 border border-white/20 py-3 text-center font-semibold text-bright no-underline hover:text-bright">
                  Uniscan ↗
                </a>
                <Link to="/pension" className="pill flex-1 bg-pink py-3 text-center font-semibold text-ink no-underline hover:text-ink">
                  My pension
                </Link>
              </div>
              <button type="button" onClick={() => setStage("edit")} className="text-sm text-muted hover:text-bright">
                Swap again
              </button>
            </div>
          )}
        </Modal>
      )}

      {error && stage === "edit" && <p className="m-0 text-sm text-warn md:col-span-2">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function readReceipt(receipt: TransactionReceipt, user: Address, tokenOut: Address, saved: boolean): Result {
  const hookLogs = parseEventLogs({ abi: pensionHookAbi, logs: receipt.logs.filter((l) => eq(l.address, deployment.pensionHook)) });
  const vaultLogs = parseEventLogs({ abi: pensionVaultAbi, logs: receipt.logs.filter((l) => eq(l.address, deployment.pensionVault)) });
  const outLogs = parseEventLogs({ abi: mockTokenAbi, eventName: "Transfer", logs: receipt.logs.filter((l) => eq(l.address, tokenOut)) });

  const dep = vaultLogs.find((l) => l.eventName === "Deposited");
  const bought = hookLogs.filter((l) => l.eventName === "EtfBought").map((l) => (l.args as { token: Address }).token);
  const failed = hookLogs.some((l) => l.eventName === "ConversionFailed" || l.eventName === "EtfPurchaseFailed");
  const received = outLogs.filter((l) => eq(l.args.to, user)).reduce((s, l) => s + l.args.value, 0n);
  const d = dep?.args as { contributionValue: bigint; cashbackValue: bigint } | undefined;

  return {
    hash: receipt.transactionHash,
    received,
    contributionUsd: d?.contributionValue ?? 0n,
    cashbackUsd: d?.cashbackValue ?? 0n,
    intoFundUsd: (d?.contributionValue ?? 0n) + (d?.cashbackValue ?? 0n),
    spy: bought.some((t) => eq(t, deployment.mSPY)),
    qqq: bought.some((t) => eq(t, deployment.mQQQ)),
    keptInCash: failed,
    saved: saved && !!dep,
  };
}

function explain(e: unknown): string {
  if (e instanceof UserRejectedRequestError || (e as { name?: string })?.name === "UserRejectedRequestError") {
    return "You cancelled in your wallet. Nothing was sent.";
  }
  const msg = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  if (/user rejected|denied/i.test(msg)) return "You cancelled in your wallet. Nothing was sent.";
  if (/insufficient funds/i.test(msg)) return "Not enough Unichain Sepolia ETH for gas.";
  return msg.length > 160 ? `${msg.slice(0, 160)}…` : msg;
}

function Row({ a, b, strong, good, warn }: { a: string; b: string; strong?: boolean; good?: boolean; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-muted">{a}</span>
      <span className={`text-right font-mono ${warn ? "text-warn" : good ? "text-good" : strong ? "font-semibold text-pink" : "text-bright"}`}>{b}</span>
    </div>
  );
}

function Tick({ label, state, warn }: { label: string; state: Step["state"]; warn?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 text-sm ${state === "todo" ? "text-dim" : "text-bright"}`}>
      <span
        className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-xs ${
          state === "done"
            ? warn
              ? "bg-warn text-ink"
              : "bg-good text-ink"
            : state === "doing"
              ? "animate-spin border-2 border-pink border-r-transparent"
              : "border-2 border-white/20"
        }`}
      >
        {state === "done" ? (warn ? "!" : "✓") : ""}
      </span>
      {label}
    </div>
  );
}

function Modal({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div className="w-full max-w-[420px] rounded-[24px] border border-white/12 bg-ink p-6" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
