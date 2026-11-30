import { createConfig } from "ponder";

import { ExampleContractAbi } from "./abis/ExampleContractAbi";

// Phase 4: replace ExampleContract with PensionHook + PensionVault (ABIs from contracts/out)
// and the addresses from contracts/deployments/1301.json.
export default createConfig({
  chains: {
    unichainSepolia: {
      id: 1301,
      rpc: process.env.PONDER_RPC_URL_1301!,
    },
  },
  contracts: {
    ExampleContract: {
      chain: "unichainSepolia",
      abi: ExampleContractAbi,
      address: "0x0000000000000000000000000000000000000000",
      startBlock: 0,
    },
  },
});
