// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {PensionVault} from "../src/PensionVault.sol";
import {DemoClock} from "../src/DemoClock.sol";
import {MockToken} from "../src/mocks/MockToken.sol";
import {MockPriceFeed} from "../src/mocks/MockPriceFeed.sol";

/// @notice Vault unit tests. This contract plays the hook (it sends tokens, then records the deposit).
contract PensionVaultTest is Test {
    uint256 constant NOW = 1_796_040_000; // 30 Nov 2026
    uint16 constant V = 2071;
    uint256 constant YEAR = 365 days;

    DemoClock clock;
    PensionVault vault;
    MockToken usdc;
    MockToken spy;
    MockPriceFeed spyFeed;
    Currency USDC;
    Currency SPY;
    Currency constant ETH = CurrencyLibrary.ADDRESS_ZERO;

    address maria = makeAddr("maria");
    address nikos = makeAddr("nikos");

    function setUp() public {
        vm.warp(NOW);
        clock = new DemoClock(address(this));
        vault = new PensionVault(clock, address(this));
        usdc = new MockToken("Mock USDC", "mUSDC", 6, 0, address(this));
        spy = new MockToken("Mock S&P 500", "mSPY", 18, 0, address(this));
        spyFeed = new MockPriceFeed("mSPY / USD", 600e8, address(this));
        (USDC, SPY) = (Currency.wrap(address(usdc)), Currency.wrap(address(spy)));
        vault.listAsset(USDC, new MockPriceFeed("USDC / USD", 1e8, address(this)));
        vault.listAsset(SPY, spyFeed);
        vault.listAsset(ETH, new MockPriceFeed("ETH / USD", 3000e8, address(this)));
        vault.setHook(address(this));
    }

    /// @dev Sends `usd` worth as 50% USDC + 50% mSPY and records it with the given weights.
    function _deposit(address user, uint16 vintage, uint256 usd, uint256 contribW, uint256 cashbackW) internal {
        uint256 u = usd * 1e6 / 2;
        uint256 s = usd * 1e18 / 2 / 600;
        usdc.mint(address(vault), u);
        spy.mint(address(vault), s);
        Currency[] memory cs = new Currency[](2);
        uint256[] memory a = new uint256[](2);
        (cs[0], cs[1], a[0], a[1]) = (USDC, SPY, u, s);
        vault.deposit(user, vintage, cs, a, contribW, cashbackW);
    }

    function _valueOfWallet(address who) internal view returns (uint256) {
        return usdc.balanceOf(who) * 1e12 + spy.balanceOf(who) * 600;
    }

    // ---------------------------------------------------------------- deposits (FR8)

    function test_deposit_splitsContributionAndCashback() public {
        _deposit(maria, V, 110, 100, 10);
        PensionVault.Position memory p = vault.positionOf(maria, V);
        assertApproxEqAbs(p.contributedValue, 100e18, 1e3);
        assertApproxEqAbs(p.cashbackValue, 10e18, 1e3);
        assertEq(p.contributionShares + p.cashbackShares, vault.totalShares(V));
        assertApproxEqAbs(vault.vintageValue(V), 110e18, 1e3);
        assertEq(vault.memberSince(maria), NOW);
        assertEq(vault.vintagesOf(maria).length, 1);
    }

    function test_deposit_onlyHook() public {
        Currency[] memory cs = new Currency[](0);
        uint256[] memory a = new uint256[](0);
        vm.prank(maria);
        vm.expectRevert(PensionVault.OnlyHook.selector);
        vault.deposit(maria, V, cs, a, 1, 0);
    }

    function test_deposit_sharesAtNav() public {
        _deposit(maria, V, 100, 1, 0);
        spyFeed.setAnswer(1200e8); // mSPY doubles: vintage worth 150
        _deposit(nikos, V, 100, 1, 0); // 50 USDC + mSPY now worth 100 ⇒ 150
        // New shares are priced at NAV: Maria's value is unchanged, Nikos owns exactly what he put in.
        (uint256 mariaValue,,,,,) = vault.breakdown(maria, V);
        (uint256 nikosValue,,,,,) = vault.breakdown(nikos, V);
        assertApproxEqAbs(mariaValue, 150e18, 1e4);
        assertApproxEqAbs(nikosValue, 150e18, 1e4);
    }

    // ---------------------------------------------------------------- withdrawals (FR9, US11, US12)

    /// Doc example: leaves after 2 years ⇒ keeps contribution and 40% of cashback, all minus 10%.
    function test_withdrawAll_afterTwoYears_vesting40_penalty10() public {
        _deposit(maria, V, 110, 100, 10);
        clock.advance(2 * YEAR);
        PensionVault.WithdrawPreview memory w = vault.previewWithdraw(maria, V, 10_000);
        assertEq(w.vestedBps, 4_000);
        assertApproxEqAbs(w.grossValue, 104e18, 1e6); // 100 + 40% of 10
        assertApproxEqAbs(w.penaltyValue, 10.4e18, 1e6);
        assertApproxEqAbs(w.forfeitedValue, 6e18, 1e6);

        vm.prank(maria);
        vault.withdraw(V, 10_000, maria);
        assertApproxEqAbs(_valueOfWallet(maria), 93.6e18, 1e13);
        // penalty + unvested stay in the vintage (no shares left: they wait for the next member)
        assertApproxEqAbs(vault.vintageValue(V), 16.4e18, 1e13);
        assertEq(vault.totalShares(V), 0);
    }

    /// "+5 years" on the demo clock ⇒ cashback 100% vested; penalty still applies before the target year.
    function test_demoClock_plusFiveYears_fullyVested() public {
        _deposit(maria, V, 110, 100, 10);
        clock.advance(5 * YEAR);
        PensionVault.WithdrawPreview memory w = vault.previewWithdraw(maria, V, 10_000);
        assertEq(w.vestedBps, 10_000);
        assertEq(w.forfeitedValue, 0);
        assertApproxEqAbs(w.penaltyValue, 11e18, 1e6);
    }

    /// At/after the target year: no penalty and everything vested, even for a recent member.
    function test_afterTargetYear_noPenalty() public {
        _deposit(maria, 2027, 110, 100, 10); // retires in 2027
        clock.advance(40 days); // 9 Jan 2027
        assertFalse(vault.isBeforeTarget(2027));
        vm.prank(maria);
        vault.withdraw(2027, 10_000, maria);
        assertApproxEqAbs(_valueOfWallet(maria), 110e18, 1e13);
    }

    /// US12: what Maria leaves behind goes to Nikos, who stays in the same fund.
    function test_penaltyAndForfeit_stayWithRemainingMembers() public {
        _deposit(maria, V, 110, 100, 10);
        _deposit(nikos, V, 110, 100, 10);
        clock.advance(2 * YEAR);
        vm.prank(maria);
        vault.withdraw(V, 10_000, maria);
        (uint256 nikosValue,,,,,) = vault.breakdown(nikos, V);
        assertApproxEqAbs(nikosValue, 110e18 + 16.4e18, 1e13);
        assertEq(vault.totalShares(V), vault.positionOf(nikos, V).contributionShares + vault.positionOf(nikos, V).cashbackShares);
    }

    function test_partialWithdraw_half() public {
        _deposit(maria, V, 100, 1, 0);
        clock.advance(YEAR);
        vm.prank(maria);
        vault.withdraw(V, 5_000, maria);
        assertApproxEqAbs(_valueOfWallet(maria), 45e18, 1e13); // 50 - 10%
        PensionVault.Position memory p = vault.positionOf(maria, V);
        assertApproxEqAbs(p.contributedValue, 50e18, 1e3);
    }

    function test_withdraw_nothing_reverts() public {
        vm.prank(maria);
        vm.expectRevert(PensionVault.NothingToWithdraw.selector);
        vault.withdraw(V, 10_000, maria);
        vm.expectRevert(PensionVault.InvalidParams.selector);
        vault.previewWithdraw(maria, V, 10_001);
    }

    function test_withdraw_paysNativeEth() public {
        vm.deal(address(vault), 1 ether);
        Currency[] memory cs = new Currency[](1);
        uint256[] memory a = new uint256[](1);
        (cs[0], a[0]) = (ETH, 1 ether);
        vault.deposit(maria, V, cs, a, 1, 0);
        clock.advance(50 * YEAR);
        vm.prank(maria);
        vault.withdraw(V, 10_000, maria);
        assertEq(maria.balance, 1 ether);
    }

    // ---------------------------------------------------------------- dashboard (FR12)

    function test_breakdown_returnsAndVested() public {
        _deposit(maria, V, 110, 100, 10);
        spyFeed.setAnswer(900e8); // mSPY +50% ⇒ half the fund +50% ⇒ +25%
        clock.advance(YEAR);
        (uint256 value, uint256 contributed, uint256 cashback, int256 ret, uint256 cbVested, uint256 vested) =
            vault.breakdown(maria, V);
        assertApproxEqAbs(value, 137.5e18, 1e13);
        assertApproxEqAbs(contributed, 100e18, 1e3);
        assertApproxEqAbs(cashback, 10e18, 1e3);
        assertApproxEqAbs(ret, 27.5e18, 1e13);
        assertEq(vested, 2_000);
        assertApproxEqAbs(cbVested, 12.5e18 * 2_000 / 10_000, 1e13);
    }

    // ---------------------------------------------------------------- admin (bounded)

    function test_admin_bounds() public {
        vault.setParams(500, 4);
        assertEq(vault.penaltyBps(), 500);
        vm.expectRevert(PensionVault.InvalidParams.selector);
        vault.setParams(2_001, 5);
        vm.expectRevert(PensionVault.InvalidParams.selector);
        vault.setParams(1_000, 0);
        vm.expectRevert(PensionVault.HookAlreadySet.selector);
        vault.setHook(maria);
        vm.prank(maria);
        vm.expectRevert();
        vault.setParams(0, 5);
    }

    function testFuzz_withdraw_neverPaysMoreThanGross(uint256 usd, uint256 years_, uint256 bps) public {
        usd = bound(usd, 1, 1_000_000);
        years_ = bound(years_, 0, 60);
        bps = bound(bps, 1, 10_000);
        _deposit(maria, V, usd, 9, 1);
        _deposit(nikos, V, usd, 1, 0);
        clock.advance(years_ * YEAR);
        PensionVault.WithdrawPreview memory w = vault.previewWithdraw(maria, V, bps);
        uint256 before = vault.vintageValue(V);
        vm.prank(maria);
        try vault.withdraw(V, bps, maria) {
            assertLe(_valueOfWallet(maria), w.payoutValue + 1);
            assertApproxEqAbs(before - vault.vintageValue(V), _valueOfWallet(maria), 1e13);
        } catch {
            assertEq(w.contributionSharesBurned + w.cashbackSharesBurned, 0);
        }
    }
}
