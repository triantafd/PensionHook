// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface IMemberRegistry {
    /// @notice True if `user` is a verified member (one verified wallet per person).
    function isMember(address user) external view returns (bool);

    /// @notice Records `volumeUsd` (1e18) of swap volume for cashback and returns the part that is still
    /// under the member's yearly cap. Returns 0 for non-members. Only callable by the hook.
    function consumeCashbackVolume(address user, uint256 volumeUsd) external returns (uint256 eligibleUsd);
}
