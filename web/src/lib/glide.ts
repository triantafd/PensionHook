import { useReadContracts } from "wagmi";

import { demoClockAbi } from "../abis/demoClockAbi";
import { glidePathAbi } from "../abis/glidePathAbi";
import { chain, deployment } from "./deployment";

/** GlidePath params + the demo clock's year, so the site draws the same mix the contracts use. */
export function useGlide() {
  const { data } = useReadContracts({
    allowFailure: true,
    contracts: [
      { abi: glidePathAbi, address: deployment.glidePath, functionName: "startEquityBps", chainId: chain.id },
      { abi: glidePathAbi, address: deployment.glidePath, functionName: "endEquityBps", chainId: chain.id },
      { abi: glidePathAbi, address: deployment.glidePath, functionName: "horizonYears", chainId: chain.id },
      { abi: glidePathAbi, address: deployment.glidePath, functionName: "spyShareBps", chainId: chain.id },
      { abi: demoClockAbi, address: deployment.demoClock, functionName: "time", chainId: chain.id },
    ],
    query: { staleTime: 30_000 },
  });
  const start = Number(data?.[0]?.result ?? 9000);
  const end = Number(data?.[1]?.result ?? 3500);
  const horizon = Number(data?.[2]?.result ?? 45);
  const spyShare = Number(data?.[3]?.result ?? 6000);
  const now = data?.[4]?.result as bigint | undefined;
  const thisYear = now ? new Date(Number(now) * 1000).getUTCFullYear() : new Date().getUTCFullYear();

  /** Same formula as GlidePath.equityBps. */
  const equityBps = (target: number, year = thisYear) => {
    if (year >= target) return end;
    const left = target - year;
    if (left >= horizon) return start;
    return end + Math.floor(((start - end) * left) / horizon);
  };
  return { start, end, horizon, spyShare, thisYear, equityBps };
}
