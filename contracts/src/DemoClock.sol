// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IClock} from "./interfaces/IClock.sol";

/// @title DemoClock
/// @notice block.timestamp plus an offset the owner can move forward ("+5 years" in the demo),
/// so vesting and the early-withdrawal penalty can be shown without waiting.
/// Refuses to move on Ethereum mainnet: on a real deployment time is always block.timestamp.
contract DemoClock is IClock, Ownable {
    uint256 public offset;

    event Advanced(uint256 bySeconds, uint256 newOffset);

    error MainnetForbidden();

    constructor(address owner_) Ownable(owner_) {}

    function time() external view returns (uint256) {
        return block.timestamp + offset;
    }

    function advance(uint256 bySeconds) external onlyOwner {
        if (block.chainid == 1) revert MainnetForbidden();
        offset += bySeconds;
        emit Advanced(bySeconds, offset);
    }

    /// @notice Back to real time (useful to reset the demo state).
    function reset() external onlyOwner {
        offset = 0;
        emit Advanced(0, 0);
    }
}
