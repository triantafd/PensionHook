// Save intent helpers with no app imports, so the server functions (web/api) can use them too.
import { encodeAbiParameters, type Address, type Hex } from "viem";

/** EIP-712 Save intent, as PensionHook.hashSaveIntent expects it. */
export const saveTypes = {
  Save: [
    { name: "user", type: "address" },
    { name: "contributionBps", type: "uint16" },
    { name: "vintage", type: "uint16" },
    { name: "deadline", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export type SaveIntent = { user: Address; contributionBps: number; vintage: number; deadline: bigint; nonce: bigint };

/** hookData = abi.encode(SaveIntent, bytes signature). */
export function encodeHookData(s: SaveIntent, signature: Hex): Hex {
  return encodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "user", type: "address" },
          { name: "contributionBps", type: "uint16" },
          { name: "vintage", type: "uint16" },
          { name: "deadline", type: "uint256" },
          { name: "nonce", type: "uint256" },
        ],
      },
      { type: "bytes" },
    ],
    [s, signature],
  );
}

export function randomNonce(): bigint {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return BigInt(`0x${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`);
}
