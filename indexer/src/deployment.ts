import { readFileSync } from "node:fs";
import type { Address } from "viem";

const chainId = Number(process.env.PONDER_CHAIN_ID ?? 1301);

/** Addresses written by contracts/script/DeploySwapToRetire.s.sol. */
export const deployment = JSON.parse(
  readFileSync(new URL(`../../contracts/deployments/${chainId}.json`, import.meta.url), "utf8"),
) as Record<string, Address>;

const lower = (a: string) => a.toLowerCase() as Address;

/** Chainlink-style feed (8 decimals, USD) for each token that can be swapped in a hooked pool. */
export const feedOf: Record<Address, Address> = {
  [lower(deployment.mEURC!)]: deployment.feedEURC!,
  [lower(deployment.mETH!)]: deployment.feedETH!,
  [lower(deployment.mUSDC!)]: deployment.feedUSDC!,
  [lower(deployment.mSPY!)]: deployment.feedSPY!,
  [lower(deployment.mQQQ!)]: deployment.feedQQQ!,
};

export const hookAddress = lower(deployment.pensionHook!);
export const fundRouterAddress = lower(deployment.fundRouter ?? "0x0000000000000000000000000000000000000000");
