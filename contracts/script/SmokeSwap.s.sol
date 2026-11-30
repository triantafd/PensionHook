// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {V4Quoter} from "@uniswap/v4-periphery/src/lens/V4Quoter.sol";
import {IV4Quoter} from "@uniswap/v4-periphery/src/interfaces/IV4Quoter.sol";

import {PensionHook} from "../src/PensionHook.sol";
import {PensionVault} from "../src/PensionVault.sol";
import {MockToken} from "../src/mocks/MockToken.sol";

/// @notice After DeploySwapToRetire: the deployer gets test tokens, signs a Save intent (default 2%,
/// vintage 2071) and exchanges 2,500 mEURC for mUSDC through the router with hookData. Prints the quote,
/// the executed output and the pension balance. Proves router + hookData + quoter on the live chain.
///
///   forge script script/SmokeSwap.s.sol --rpc-url unichain_sepolia --broadcast --slow
contract SmokeSwap is Script {
    PensionHook hook;
    PensionVault vault;
    PoolSwapTest router;
    V4Quoter quoter;
    MockToken eurc;
    PoolKey key;
    bool zeroForOne;
    uint256 constant AMOUNT_IN = 2_500e6;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address me = vm.addr(pk);
        _load();
        bytes memory hookData = _hookData(pk, me);

        (uint256 quoted,) = quoter.quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams(key, zeroForOne, uint128(AMOUNT_IN), hookData)
        );
        uint256 valueBefore = vault.vintageValue(2071);

        vm.startBroadcast(pk);
        eurc.faucet(me, AMOUNT_IN);
        eurc.approve(address(router), type(uint256).max);
        BalanceDelta d = router.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(AMOUNT_IN),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            hookData
        );
        vm.stopBroadcast();

        int128 out = zeroForOne ? d.amount1() : d.amount0();
        console2.log("quoted mUSDC out  ", quoted);
        console2.log("executed mUSDC out", uint256(int256(out)));
        console2.log("Fund 2071 value added (USD, 1e18)", vault.vintageValue(2071) - valueBefore);
    }

    function _load() internal {
        string memory json =
            vm.readFile(string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json"));
        hook = PensionHook(vm.parseJsonAddress(json, ".pensionHook"));
        vault = PensionVault(payable(vm.parseJsonAddress(json, ".pensionVault")));
        router = PoolSwapTest(vm.parseJsonAddress(json, ".swapRouter"));
        quoter = V4Quoter(vm.parseJsonAddress(json, ".quoter"));
        eurc = MockToken(vm.parseJsonAddress(json, ".mEURC"));
        key = PoolKey(
            Currency.wrap(vm.parseJsonAddress(json, ".poolEURC_USDC.currency0")),
            Currency.wrap(vm.parseJsonAddress(json, ".poolEURC_USDC.currency1")),
            uint24(vm.parseJsonUint(json, ".poolEURC_USDC.fee")),
            int24(vm.parseJsonInt(json, ".poolEURC_USDC.tickSpacing")),
            IHooks(address(hook))
        );
        zeroForOne = Currency.unwrap(key.currency0) == address(eurc);
    }

    function _hookData(uint256 pk, address me) internal view returns (bytes memory) {
        PensionHook.SaveIntent memory s = PensionHook.SaveIntent({
            user: me,
            contributionBps: hook.USE_DEFAULT(),
            vintage: 2071,
            deadline: block.timestamp + 1 hours,
            nonce: uint256(keccak256(abi.encode(me, block.timestamp)))
        });
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(pk, hook.hashSaveIntent(s));
        return abi.encode(s, abi.encodePacked(r, ss, v));
    }
}
