import { createConfig } from "ponder";

import { ExampleContractAbi } from "./abis/ExampleContractAbi";

// Phase 4: replace ExampleContract with PensionHook + PensionVault (ABIs from contracts/out)
// and the addresses from contracts/deployments/sepolia.json.
export default createConfig({
  chains: {
    sepolia: {
      id: 11155111,
      rpc: process.env.PONDER_RPC_URL_11155111!,
    },
  },
  contracts: {
    ExampleContract: {
      chain: "sepolia",
      abi: ExampleContractAbi,
      address: "0x0000000000000000000000000000000000000000",
      startBlock: 0,
    },
  },
});
