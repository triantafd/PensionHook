import { useAccount, useReadContracts } from "wagmi";

import { memberRegistryAbi } from "../abis/memberRegistryAbi";
import { pensionVaultAbi } from "../abis/pensionVaultAbi";
import { chain, deployment } from "./deployment";

export const DEFAULT_YEAR = 2071;

export function storedYear(): number | null {
  try {
    const v = Number(localStorage.getItem("targetYear"));
    return v >= 2000 && v <= 2150 ? v : null;
  } catch {
    return null;
  }
}

export function storeYear(y: number) {
  try {
    localStorage.setItem("targetYear", String(y));
  } catch {
    /* in-memory only */
  }
}

/**
 * The wallet's fund, by the rule agreed on the canvas:
 * the vault position's year if there is one, else the registry year, else the browser choice.
 */
export function useMyFund() {
  const { address } = useAccount();
  const enabled = !!address;
  const { data, refetch, isLoading } = useReadContracts({
    allowFailure: true,
    contracts: [
      { abi: pensionVaultAbi, address: deployment.pensionVault, functionName: "vintagesOf", args: [address!], chainId: chain.id },
      { abi: memberRegistryAbi, address: deployment.memberRegistry, functionName: "members", args: [address!], chainId: chain.id },
      { abi: memberRegistryAbi, address: deployment.memberRegistry, functionName: "remainingCap", args: [address!], chainId: chain.id },
    ],
    query: { enabled },
  });

  const vintages = (data?.[0]?.result as readonly number[] | undefined) ?? [];
  const m = data?.[1]?.result as readonly [boolean, number, bigint, number, bigint] | undefined;
  const isMember = !!m?.[0];
  const registryYear = isMember ? m![1] : null;
  const local = storedYear();
  const vintage = vintages[0] ?? registryYear ?? local ?? DEFAULT_YEAR;
  const source: "vault" | "registry" | "browser" | "default" = vintages[0]
    ? "vault"
    : registryYear
      ? "registry"
      : local
        ? "browser"
        : "default";

  return {
    address,
    vintage,
    source,
    isMember,
    remainingCapUsd: (data?.[2]?.result as bigint | undefined) ?? 0n,
    vintages,
    isLoading,
    refetch,
  };
}
