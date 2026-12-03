// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IFundRouter} from "./interfaces/IFundRouter.sol";

/// @title FundRouter
/// @notice Swaps for the fund manager's rebalances. Only the PensionVault can call it. Every asset is
/// routed through its USDC pool: one hop when USDC is on either side, otherwise two hops via USDC
/// (e.g. EURC → USDC → mSPY), all inside one PoolManager unlock (flash accounting: the USDC from the
/// first hop pays for the second without ever leaving the PoolManager). The output is taken straight
/// to the vault. Swaps on the hooked pools carry no hookData, so the hook treats them as plain swaps.
/// The router holds no funds between calls; the vault enforces the oracle-based minimum output.
contract FundRouter is IFundRouter, IUnlockCallback, Ownable {
    using PoolIdLibrary for PoolKey;

    IPoolManager public immutable poolManager;
    address public immutable vault;
    Currency public immutable usdc;

    mapping(Currency asset => PoolKey) internal _poolOf; // the asset's pool against USDC

    event PoolSet(Currency indexed asset, PoolId poolId);

    error OnlyVault();
    error OnlyPoolManager();
    error NoPool(Currency asset);
    error InvalidPool();
    error SameAsset();

    constructor(IPoolManager poolManager_, address vault_, Currency usdc_, address owner_) Ownable(owner_) {
        poolManager = poolManager_;
        vault = vault_;
        usdc = usdc_;
    }

    /// @notice The pool used to trade `asset` against USDC.
    function setPool(Currency asset, PoolKey calldata key) external onlyOwner {
        bool pairs =
            (key.currency0 == asset && key.currency1 == usdc) || (key.currency0 == usdc && key.currency1 == asset);
        if (!pairs || asset == usdc) revert InvalidPool();
        _poolOf[asset] = key;
        emit PoolSet(asset, key.toId());
    }

    function poolOf(Currency asset) external view returns (PoolKey memory) {
        return _poolOf[asset];
    }

    /// @inheritdoc IFundRouter
    function swap(Currency sell, Currency buy, uint256 amountIn) external payable returns (uint256 amountOut) {
        if (msg.sender != vault) revert OnlyVault();
        if (sell == buy) revert SameAsset();
        amountOut = abi.decode(poolManager.unlock(abi.encode(sell, buy, amountIn)), (uint256));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        (Currency sell, Currency buy, uint256 amountIn) = abi.decode(data, (Currency, Currency, uint256));

        uint256 amount = amountIn;
        if (!(sell == usdc)) amount = _swapExactIn(_pool(sell), sell, amount); // sell → USDC
        if (!(buy == usdc)) amount = _swapExactIn(_pool(buy), usdc, amount); // USDC → buy

        _settle(sell, amountIn);
        poolManager.take(buy, vault, amount);
        return abi.encode(amount);
    }

    function _pool(Currency asset) internal view returns (PoolKey memory key) {
        key = _poolOf[asset];
        if (key.tickSpacing == 0) revert NoPool(asset);
    }

    function _swapExactIn(PoolKey memory key, Currency tokenIn, uint256 amountIn) internal returns (uint256) {
        bool zeroForOne = tokenIn == key.currency0;
        BalanceDelta d = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        int128 out = zeroForOne ? d.amount1() : d.amount0();
        return out > 0 ? uint256(int256(out)) : 0;
    }

    /// @dev Pays the PoolManager what the first hop owes, from the tokens the vault sent to the router.
    function _settle(Currency c, uint256 amount) internal {
        if (c.isAddressZero()) {
            poolManager.settle{value: amount}();
        } else {
            poolManager.sync(c);
            c.transfer(address(poolManager), amount);
            poolManager.settle();
        }
    }
}
