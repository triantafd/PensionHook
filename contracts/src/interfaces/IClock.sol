// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface IClock {
    /// @notice Current time used by the pension logic (block.timestamp plus any demo offset).
    function time() external view returns (uint256);
}
