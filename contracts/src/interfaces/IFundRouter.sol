// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

/// @notice Swaps the vault's assets through Uniswap v4 pools for a rebalance.
interface IFundRouter {
    /// @notice Swaps `amountIn` of `sell` (already sent to the router, or as msg.value for ETH) into `buy`
    /// and sends the output to the vault in the same call.
    function swap(Currency sell, Currency buy, uint256 amountIn) external payable returns (uint256 amountOut);
}
