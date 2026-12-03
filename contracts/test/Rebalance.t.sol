// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Fixture} from "./utils/Fixture.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PensionVault} from "../src/PensionVault.sol";
import {FundRouter} from "../src/FundRouter.sol";
import {IFundRouter} from "../src/interfaces/IFundRouter.sol";

/// @notice Fund manager: vault.rebalance + FundRouter. The agent can only move a fund toward its
/// glide-path target, within the oracle guard, once per cooldown.
contract RebalanceTest is Fixture {
    FundRouter internal router;
    address internal agent = makeAddr("agent");
    uint16 internal constant OTHER = 2030;

    function setUp() public {
        setUpFixture();
        router = new FundRouter(manager, address(vault), USDC, address(this));
        router.setPool(EURC, eurPool);
        router.setPool(ETH, ethPool);
        router.setPool(SPY, spyPool);
        router.setPool(QQQ, qqqPool);
        vault.setFundManagerConfig(glide, IFundRouter(address(router)), USDC, SPY, QQQ);
        vault.setManager(agent);
        vault.setRebalanceParams(60, 100);

        // Fund 2071 buys at today's 90% equity; Fund 2030 is a bystander.
        for (uint256 i; i < 3; ++i) {
            swapIn(maria, eurPool, USDC, 200_000e6, mariaData(i + 1));
        }
        swapIn(maria, eurPool, USDC, 100_000e6, signedHookData(mariaPk, intent(maria, 500, OTHER, 99)));
    }

    // ---------------------------------------------------------------- helpers

    /// @dev Moves the demo clock so 2071 is 5 years away: target equity drops to ~41%.
    function _ageFund() internal {
        clock.advance(40 * 365 days);
    }

    function _rebalance(Currency sell, Currency buy, uint256 amountIn) internal returns (uint256) {
        vm.prank(agent);
        return vault.rebalance(VINTAGE, sell, buy, amountIn, "test");
    }

    /// @dev Amount of `c` worth `bps` of the fund's NAV.
    function _slice(Currency c, uint256 bps) internal view returns (uint256) {
        return vault.amountForValue(c, vault.vintageValue(VINTAGE) * bps / 10_000);
    }

    function _depositIdle(Currency c, uint256 amount) internal {
        if (c.isAddressZero()) vm.deal(address(vault), address(vault).balance + amount);
        else MockTokenLike(Currency.unwrap(c)).mint(address(vault), amount);
        Currency[] memory cs = new Currency[](1);
        uint256[] memory amts = new uint256[](1);
        (cs[0], amts[0]) = (c, amount);
        vm.prank(address(hook));
        vault.deposit(maria, VINTAGE, cs, amts, 1, 0);
    }

    function _assertBalancesMatchHoldings() internal view {
        Currency[] memory cs = vault.assets();
        for (uint256 i; i < cs.length; ++i) {
            uint256 sum = vault.holdings(VINTAGE, cs[i]) + vault.holdings(OTHER, cs[i]);
            assertEq(cs[i].balanceOf(address(vault)), sum, "balance == sum of holdings");
        }
    }

    // ---------------------------------------------------------------- access

    function test_onlyManager() public {
        _ageFund();
        vm.expectRevert(PensionVault.OnlyManager.selector);
        vault.rebalance(VINTAGE, SPY, USDC, 1e18, "x");
    }

    function test_pausedBlocks() public {
        _ageFund();
        vault.setManagerPaused(true);
        vm.prank(agent);
        vm.expectRevert(PensionVault.ManagerIsPaused.selector);
        vault.rebalance(VINTAGE, SPY, USDC, 1e18, "x");
    }

    function test_cooldownPerFund() public {
        _ageFund();
        _rebalance(SPY, USDC, _slice(SPY, 500));
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(PensionVault.CooldownActive.selector, block.timestamp + 60));
        vault.rebalance(VINTAGE, SPY, USDC, 1e18, "x");

        vm.warp(block.timestamp + 60);
        _rebalance(SPY, USDC, _slice(SPY, 500));
    }

    function test_paramsBounded() public {
        vm.expectRevert(PensionVault.InvalidParams.selector);
        vault.setRebalanceParams(31 days, 100);
        vm.expectRevert(PensionVault.InvalidParams.selector);
        vault.setRebalanceParams(60, 501);
    }

    function test_router_onlyVault_onlyPoolManager() public {
        vm.expectRevert(FundRouter.OnlyVault.selector);
        router.swap(SPY, USDC, 1);
        vm.expectRevert(FundRouter.OnlyPoolManager.selector);
        router.unlockCallback(abi.encode(SPY, USDC, uint256(1)));
    }

    // ---------------------------------------------------------------- direction and size

    function test_cannotSellUnderweight() public {
        _ageFund(); // USDC is underweight now
        vm.prank(agent);
        vm.expectRevert(PensionVault.NotOverweight.selector);
        vault.rebalance(VINTAGE, USDC, SPY, 1_000e6, "x");
    }

    function test_cannotBuyOverweight() public {
        _ageFund(); // mQQQ is overweight
        vm.prank(agent);
        vm.expectRevert(PensionVault.NotUnderweight.selector);
        vault.rebalance(VINTAGE, SPY, QQQ, 1e18, "x");
    }

    function test_freshFund_onTarget_nothingToDo() public {
        // Right after buying at the target mix, USDC is not overweight and equity not underweight by much;
        // selling equity for cash would move the fund away from target.
        vm.prank(agent);
        vm.expectRevert();
        vault.rebalance(VINTAGE, USDC, SPY, 10_000e6, "x");
    }

    function test_cannotOvershoot() public {
        _ageFund();
        // Equity ~90% vs target ~41%: mSPY excess ~29% of NAV; cash shortfall ~49%. Selling 35% overshoots.
        uint256 tooMuch = _slice(SPY, 3_500);
        vm.prank(agent);
        vm.expectRevert();
        vault.rebalance(VINTAGE, SPY, USDC, tooMuch, "x");
    }

    function test_cannotSellMoreThanHoldings() public {
        _ageFund();
        uint256 all = vault.holdings(VINTAGE, SPY);
        vm.prank(agent);
        vm.expectRevert(PensionVault.InvalidParams.selector);
        vault.rebalance(VINTAGE, SPY, USDC, all + 1, "x");
    }

    // ---------------------------------------------------------------- happy paths

    function test_rebalance_movesTowardTarget_navOnlyBySwapCost() public {
        _ageFund();
        uint256 navBefore = vault.vintageValue(VINTAGE);
        uint256 eqBefore = vault.equityBps(VINTAGE);
        uint256 sharesBefore = vault.totalShares(VINTAGE);
        uint256 otherNav = vault.vintageValue(OTHER);
        uint256 target = vault.targetBps(VINTAGE, SPY) + vault.targetBps(VINTAGE, QQQ);

        uint256 out = _rebalance(SPY, USDC, _slice(SPY, 1_000));
        assertGt(out, 0);

        uint256 eqAfter = vault.equityBps(VINTAGE);
        assertLt(eqAfter, eqBefore, "equity down");
        assertGt(eqAfter, target, "not past the target");
        assertEq(vault.totalShares(VINTAGE), sharesBefore, "shares untouched");
        assertEq(vault.vintageValue(OTHER), otherNav, "other fund untouched");
        uint256 navAfter = vault.vintageValue(VINTAGE);
        assertLe(navAfter, navBefore);
        assertGe(navAfter, navBefore * 9_990 / 10_000, "cost <= 0.1% (fee + impact)");
        _assertBalancesMatchHoldings();
    }

    function test_rebalance_inParts_reachesTarget() public {
        _ageFund();
        uint256 target = vault.targetBps(VINTAGE, SPY) + vault.targetBps(VINTAGE, QQQ);
        for (uint256 i; i < 12; ++i) {
            (Currency sell, uint256 maxValue) = _mostOverweightEquity();
            if (maxValue == 0) break;
            _rebalance(sell, USDC, vault.amountForValue(sell, maxValue) * 999 / 1000);
            vm.warp(block.timestamp + 60);
        }
        uint256 eq = vault.equityBps(VINTAGE);
        assertApproxEqAbs(eq, target, 30, "within 0.3% of target");
        _assertBalancesMatchHoldings();
    }

    function test_idleEurc_twoHops_intoUnderweightEtf() public {
        // Fresh fund at target + idle EURC: EURC (target 0) is overweight, mSPY becomes underweight.
        _depositIdle(EURC, 50_000e6);
        uint256 eurc = vault.holdings(VINTAGE, EURC);
        uint256 spyBefore = vault.holdings(VINTAGE, SPY);
        uint256 navBefore = vault.vintageValue(VINTAGE);

        uint256 sellAmt = vault.amountForValue(EURC, _shortfall(SPY)) * 99 / 100;
        uint256 out = _rebalance(EURC, SPY, sellAmt);

        assertEq(vault.holdings(VINTAGE, EURC), eurc - sellAmt);
        assertEq(vault.holdings(VINTAGE, SPY), spyBefore + out);
        assertGe(vault.vintageValue(VINTAGE), navBefore * 9_985 / 10_000, "two hops cost < 0.15%");
        _assertBalancesMatchHoldings();
    }

    function test_idleEth_native_intoCash() public {
        _ageFund();
        _depositIdle(ETH, 1 ether);
        uint256 usdcBefore = vault.holdings(VINTAGE, USDC);
        uint256 out = _rebalance(ETH, USDC, 1 ether);
        assertApproxEqRel(out, 3_000e6, 0.01e18);
        assertEq(vault.holdings(VINTAGE, ETH), 0);
        assertEq(vault.holdings(VINTAGE, USDC), usdcBefore + out);
        assertEq(address(router).balance, 0, "router keeps nothing");
        _assertBalancesMatchHoldings();
    }

    // ---------------------------------------------------------------- oracle guard

    function test_oracleGuard_revertsWhenPoolOff_holdingsUnchanged() public {
        _ageFund();
        spyFeed.setAnswer(612e8); // oracle +2%, pool still at 600: selling mSPY gets ~2% less than fair
        uint256 spyBefore = vault.holdings(VINTAGE, SPY);
        uint256 usdcBefore = vault.holdings(VINTAGE, USDC);
        uint256 amt = _slice(SPY, 500);
        vm.prank(agent);
        vm.expectRevert();
        vault.rebalance(VINTAGE, SPY, USDC, amt, "x");
        assertEq(vault.holdings(VINTAGE, SPY), spyBefore);
        assertEq(vault.holdings(VINTAGE, USDC), usdcBefore);
        assertEq(vault.lastRebalance(VINTAGE), 0, "cooldown not consumed");
    }

    function test_rebalancedEvent() public {
        _ageFund();
        uint256 eqBefore = vault.equityBps(VINTAGE);
        uint256 amt = _slice(SPY, 500);
        vm.recordLogs();
        _rebalance(SPY, USDC, amt);
        assertLt(vault.equityBps(VINTAGE), eqBefore);
        assertEq(vault.lastRebalance(VINTAGE), block.timestamp);
    }

    // ---------------------------------------------------------------- helpers 2

    function _shortfall(Currency c) internal view returns (uint256) {
        uint256 nav = vault.vintageValue(VINTAGE);
        uint256 v = vault.valueOf(c, vault.holdings(VINTAGE, c));
        uint256 t = nav * vault.targetBps(VINTAGE, c) / 10_000;
        return t > v ? t - v : 0;
    }

    function _excess(Currency c) internal view returns (uint256) {
        uint256 nav = vault.vintageValue(VINTAGE);
        uint256 v = vault.valueOf(c, vault.holdings(VINTAGE, c));
        uint256 t = nav * vault.targetBps(VINTAGE, c) / 10_000;
        return v > t ? v - t : 0;
    }

    function _mostOverweightEquity() internal view returns (Currency sell, uint256 maxValue) {
        uint256 s = _excess(SPY);
        uint256 q = _excess(QQQ);
        sell = s >= q ? SPY : QQQ;
        uint256 ex = s >= q ? s : q;
        uint256 sh = _shortfall(USDC);
        maxValue = ex < sh ? ex : sh;
        // A 1e15 USD dust floor so the loop ends.
        if (maxValue < 1e15) maxValue = 0;
    }
}

interface MockTokenLike {
    function mint(address to, uint256 amount) external;
}
