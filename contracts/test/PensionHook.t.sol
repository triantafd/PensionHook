// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {Fixture} from "./utils/Fixture.sol";
import {PensionHook} from "../src/PensionHook.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";

contract PensionHookTest is Fixture {
    function setUp() public {
        setUpFixture();
    }

    // ---------------------------------------------------------------- the trip (FR1–FR4)

    /// Maria exchanges €2,500 into dollars with her default 2%: €50 goes into Fund 2071 as
    /// mSPY / mQQQ / USDC (90% equity at 45 years out), all in the same transaction.
    function test_maria_trip_defaultContribution_buysEtfsInSameTx() public {
        uint256 eurBefore = mEURC.balanceOf(maria);
        BalanceDelta d = swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));

        assertEq(eurBefore - mEURC.balanceOf(maria), 2_500e6, "pays the full 2,500");
        uint256 out = amountOut(d, eurPool, EURC);
        // 2,450 EURC swapped at 1.08 minus 0.05% fee
        assertApproxEqRel(out, 2_450e6 * 108 / 100, 0.001e18, "receives USDC for 2,450 EURC");

        // ~$54 of value in the vault: 54% mSPY, 36% mQQQ, 10% USDC
        uint256 v = vault.vintageValue(VINTAGE);
        assertApproxEqRel(v, 54e18, 0.002e18, "~$54 saved");
        assertApproxEqRel(vault.valueOf(SPY, vault.holdings(VINTAGE, SPY)), v * 54 / 100, 0.003e18);
        assertApproxEqRel(vault.valueOf(QQQ, vault.holdings(VINTAGE, QQQ)), v * 36 / 100, 0.003e18);
        assertApproxEqRel(vault.holdings(VINTAGE, USDC), 5.4e6, 0.003e18);

        // the hook keeps nothing
        assertEq(mEURC.balanceOf(address(hook)), 0);
        assertEq(mUSDC.balanceOf(address(hook)), 0);
        assertEq(mSPY.balanceOf(address(hook)), 0);
    }

    function test_trip_emitsContributedAndEtfBought() public {
        vm.recordLogs();
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool contributed;
        uint256 etfBought;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(hook)) continue;
            if (logs[i].topics[0] == PensionHook.Contributed.selector) {
                contributed = true;
                assertEq(address(uint160(uint256(logs[i].topics[1]))), maria);
                (, uint256 amount) = abi.decode(logs[i].data, (Currency, uint256));
                assertEq(amount, 50e6);
            }
            if (logs[i].topics[0] == PensionHook.EtfBought.selector) etfBought++;
        }
        assertTrue(contributed);
        assertEq(etfBought, 2);
    }

    /// USDC is already the input: no conversion, straight to the ETF pools.
    function test_usdcInput_noConversion() public {
        swapIn(maria, eurPool, USDC, 1_000e6, mariaData(1));
        assertApproxEqRel(vault.vintageValue(VINTAGE), 20e18, 0.002e18);
    }

    /// Native ETH on the crypto pool: default 1%.
    function test_ethInput_cryptoDefaultOnePercent() public {
        swapIn(maria, ethPool, ETH, 1 ether, mariaData(1));
        assertApproxEqRel(vault.vintageValue(VINTAGE), 30e18, 0.005e18, "1% of $3,000");
    }

    /// FR2: an explicit signed setting up to 5%.
    function test_explicitContribution_fivePercent() public {
        bytes memory data = signedHookData(mariaPk, intent(maria, 500, VINTAGE, 1));
        swapIn(maria, eurPool, USDC, 1_000e6, data);
        assertApproxEqRel(vault.vintageValue(VINTAGE), 50e18, 0.002e18);
    }

    function test_explicitZeroContribution_takesNothing() public {
        bytes memory data = signedHookData(mariaPk, intent(maria, 0, VINTAGE, 1));
        swapIn(maria, eurPool, USDC, 1_000e6, data);
        assertEq(vault.totalShares(VINTAGE), 0);
    }

    /// FR2: above 5% is rejected ⇒ normal swap, nothing taken.
    function test_aboveMax_isNormalSwap() public {
        bytes memory data = signedHookData(mariaPk, intent(maria, 501, VINTAGE, 1));
        swapIn(maria, eurPool, USDC, 1_000e6, data);
        assertEq(vault.totalShares(VINTAGE), 0);
        assertFalse(hook.nonceUsed(maria, 1));
    }

    /// End to end: swap, "+5 years" on the demo clock, withdraw everything in kind with the 10% penalty.
    function test_endToEnd_swapThenWithdrawWithPenalty() public {
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
        uint256 value = vault.vintageValue(VINTAGE);
        clock.advance(5 * 365 days);
        uint256 spyBefore = mSPY.balanceOf(maria);
        vm.prank(maria);
        vault.withdraw(VINTAGE, 10_000, maria);
        uint256 got = vault.valueOf(SPY, mSPY.balanceOf(maria) - spyBefore);
        assertGt(got, 0);
        assertApproxEqRel(vault.vintageValue(VINTAGE), value / 10, 0.001e18, "10% penalty stays in the fund");
    }

    // ---------------------------------------------------------------- FR7: never block a swap

    function test_noHookData_plainSwap_sameAsReference() public {
        uint256 snap = vm.snapshotState();
        uint256 outNoData = amountOut(swapIn(bot, eurPool, EURC, 10_000e6, ""), eurPool, EURC);
        assertEq(vault.totalShares(VINTAGE), 0);
        vm.revertToState(snap);
        // same swap with an invalid signature gives exactly the same output
        bytes memory bad = signedHookData(0xB0B, intent(maria, hook.USE_DEFAULT(), VINTAGE, 1));
        uint256 outBad = amountOut(swapIn(bot, eurPool, EURC, 10_000e6, bad), eurPool, EURC);
        assertEq(outNoData, outBad);
        assertEq(vault.totalShares(VINTAGE), 0);
    }

    function test_badSignature_isNormalSwap() public {
        bytes memory bad = signedHookData(0xB0B, intent(maria, hook.USE_DEFAULT(), VINTAGE, 1));
        swapIn(maria, eurPool, EURC, 2_500e6, bad);
        assertEq(vault.totalShares(VINTAGE), 0);
    }

    function test_malformedHookData_isNormalSwap() public {
        swapIn(maria, eurPool, EURC, 2_500e6, hex"deadbeef");
        swapIn(maria, eurPool, EURC, 2_500e6, abi.encode(uint256(1), uint256(2)));
        assertEq(vault.totalShares(VINTAGE), 0);
    }

    function test_expiredDeadline_isNormalSwap() public {
        PensionHook.SaveIntent memory s = intent(maria, hook.USE_DEFAULT(), VINTAGE, 1);
        s.deadline = block.timestamp - 1;
        swapIn(maria, eurPool, EURC, 2_500e6, signedHookData(mariaPk, s));
        assertEq(vault.totalShares(VINTAGE), 0);
    }

    /// Replay protection: the same signed intent works once.
    function test_replay_sameNonce_secondIsNormalSwap() public {
        bytes memory data = mariaData(7);
        swapIn(maria, eurPool, EURC, 2_500e6, data);
        uint256 shares = vault.totalShares(VINTAGE);
        assertGt(shares, 0);
        swapIn(maria, eurPool, EURC, 2_500e6, data);
        assertEq(vault.totalShares(VINTAGE), shares, "replay took nothing");
        assertTrue(hook.nonceUsed(maria, 7));
    }

    /// Unordered nonces: any unused nonce works, in any order.
    function test_nonces_unordered() public {
        swapIn(maria, eurPool, USDC, 100e6, mariaData(42));
        swapIn(maria, eurPool, USDC, 100e6, mariaData(3));
        assertApproxEqRel(vault.vintageValue(VINTAGE), 4e18, 0.002e18);
    }

    function test_exactOutput_isNormalSwap() public {
        vm.prank(maria);
        swapRouter.swap(
            eurPool,
            SwapParams({zeroForOne: EURC == eurPool.currency0, amountSpecified: 1_000e6, sqrtPriceLimitX96: EURC
                    == eurPool.currency0 ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            mariaData(1)
        );
        assertEq(vault.totalShares(VINTAGE), 0);
    }

    // ---------------------------------------------------------------- retirement year is free

    function test_vintage_anyYear() public {
        // retires early (2040) and late (2090): both accepted, separate funds
        swapIn(maria, eurPool, USDC, 1_000e6, signedHookData(mariaPk, intent(maria, 200, 2040, 1)));
        swapIn(maria, eurPool, USDC, 1_000e6, signedHookData(mariaPk, intent(maria, 200, 2090, 2)));
        assertGt(vault.totalShares(2040), 0);
        assertGt(vault.totalShares(2090), 0);
        // out of range ⇒ normal swap
        swapIn(maria, eurPool, USDC, 1_000e6, signedHookData(mariaPk, intent(maria, 200, 1999, 3)));
        assertEq(vault.totalShares(1999), 0);
    }

    /// The glide path follows the chosen year: 4 years out ⇒ ~39.9% equity.
    function test_glidePath_followsVintage() public {
        swapIn(maria, eurPool, USDC, 10_000e6, signedHookData(mariaPk, intent(maria, 200, 2030, 1)));
        uint256 v = vault.vintageValue(2030);
        uint256 cash = vault.valueOf(USDC, vault.holdings(2030, USDC));
        // equity = 35% + 55% * 4/45 = 39.88%
        assertApproxEqRel(cash, v * 6012 / 10_000, 0.003e18);
    }

    // ---------------------------------------------------------------- FR4 fallbacks

    /// mSPY's oracle moves 20% away from the pool price ⇒ that purchase fails, the USDC stays.
    function test_etfPurchaseFails_staysInUsdc() public {
        spyFeed.setAnswer(480e8); // pool still prices mSPY at $600 ⇒ output 20% below oracle
        swapIn(maria, eurPool, USDC, 1_000e6, mariaData(1));
        assertEq(vault.holdings(VINTAGE, SPY), 0, "no mSPY bought");
        assertGt(vault.holdings(VINTAGE, QQQ), 0, "mQQQ still bought");
        // 10% cash + the 54% that was meant for mSPY
        assertApproxEqRel(vault.holdings(VINTAGE, USDC), 20e6 * 64 / 100, 0.003e18);
    }

    /// EURC's oracle is off ⇒ the conversion fails, the contribution stays in EURC.
    function test_conversionFails_staysInInputAsset() public {
        eurcFeed.setAnswer(1.5e8);
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
        assertEq(vault.holdings(VINTAGE, EURC), 50e6);
        assertEq(vault.holdings(VINTAGE, SPY), 0);
    }

    // ---------------------------------------------------------------- pools & admin

    function test_initialize_requiresConfigAndDynamicFee() public {
        PoolKey memory k = _key(EURC, SPY, LPFeeLibrary.DYNAMIC_FEE_FLAG, 10, address(hook));
        vm.expectRevert();
        manager.initialize(k, SQRT_PRICE_1_1);
        PoolKey memory s = _key(EURC, SPY, 500, 10, address(hook));
        vm.expectRevert();
        manager.initialize(s, SQRT_PRICE_1_1);
    }

    function test_admin_bounds() public {
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setPoolConfig(eurPool, 500, 600, 200); // member fee above base
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setPoolConfig(eurPool, 500, 400, 501); // default above 5%
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setPoolConfig(eurPool, 20_000, 400, 200); // fee above 1%
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setMaxSlippageBps(1_001);
        vm.prank(bot);
        vm.expectRevert();
        hook.setMaxSlippageBps(50);
    }

    function test_swapExactIn_onlySelf() public {
        vm.expectRevert();
        hook.swapExactIn(spyPool, USDC, 1e6);
    }
}
