import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAccount, useBalance } from "wagmi";

import { chain } from "../lib/deployment";

/**
 * "New here?" card: a fresh testnet wallet has no gas. One click gets 0.001 testnet ETH, 5,000 mEURC and 5,000 mUSDC from the
 * demo admin (once, while the wallet has almost none). Hidden when the wallet already has gas.
 */
export function TestFunds({ className = "" }: { className?: string }) {
  const { address, isConnected } = useAccount();
  const qc = useQueryClient();
  const gas = useBalance({ address, chainId: chain.id, query: { enabled: !!address, refetchInterval: 15_000 } });
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  if (!isConnected || !address || gas.data === undefined) return null;
  if (state !== "done" && gas.data.value >= 500_000_000_000_000n) return null;

  async function get() {
    setState("busy");
    setError(null);
    try {
      const r = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address }),
      });
      const data = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(data.error ?? "Could not send test funds.");
      setState("done");
      await qc.invalidateQueries();
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  }

  return (
    <div className={`flex min-w-0 flex-col gap-2 rounded-2xl border border-dashed border-warn/60 bg-warn/5 p-4 ${className}`}>
      {state === "done" ? (
        <span className="text-sm text-good">✓ Sent: 0.001 testnet ETH for gas, 5,000 mEURC and 5,000 mUSDC. You're ready.</span>
      ) : (
        <>
          <span className="font-semibold text-bright">New here? Get test funds</span>
          <span className="text-sm text-muted">
            This is a testnet: you need a little Unichain Sepolia ETH for gas. One click sends 0.001 ETH, 5,000 mEURC and 5,000
            mUSDC to your wallet, free.
          </span>
          <button
            type="button"
            disabled={state === "busy"}
            onClick={get}
            className="pill self-start bg-warn px-4 py-2.5 text-sm font-semibold text-ink disabled:opacity-50"
          >
            {state === "busy" ? "Sending…" : "Get test funds"}
          </button>
          {error && <span className="text-sm text-bad">{error}</span>}
        </>
      )}
    </div>
  );
}
