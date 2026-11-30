// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {Fixture} from "./utils/Fixture.sol";
import {PensionHook} from "../src/PensionHook.sol";
import {PensionVault} from "../src/PensionVault.sol";
import {MemberRegistry} from "../src/MemberRegistry.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";

contract CashbackTest is Fixture {
    function setUp() public {
        setUpFixture();
        registry.verify(maria, VINTAGE); // mock KYC
    }

    function _lastCashback() internal returns (bool found, uint256 amount, uint24 lpFee) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == PensionHook.Cashback.selector) {
                (, amount, lpFee) = abi.decode(logs[i].data, (Currency, uint256, uint24));
                found = true;
            }
        }
    }

    /// Doc example: €2,500 at 0.05% ⇒ €1.25 fee: €1 to LPs (0.04%), €0.25 into her pension.
    function test_member_trip_cashback() public {
        vm.recordLogs();
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
        (bool found, uint256 cb, uint24 fee) = _lastCashback();
        assertTrue(found);
        assertEq(cb, 0.25e6);
        assertEq(fee, 400);
        PensionVault.Position memory p = vault.positionOf(maria, VINTAGE);
        assertGt(p.cashbackShares, 0);
        // cashback value ≈ 0.25 EURC × 1.08
        assertApproxEqRel(p.cashbackValue, 0.27e18, 0.005e18);
        assertApproxEqRel(p.contributedValue, 54e18, 0.005e18);
    }

    /// The total charge is the same for members and non-members: same contribution, same output.
    function test_sameTotalCharge_memberVsNonMember() public {
        uint256 snap = vm.snapshotState();
        uint256 outMember = amountOut(swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1)), eurPool, EURC);
        vm.revertToState(snap);
        registry.revoke(maria);
        uint256 outPlain = amountOut(swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1)), eurPool, EURC);
        // member pays 0.01% to her pension instead of to LPs: what she receives is (almost) identical
        assertApproxEqRel(outMember, outPlain, 0.00001e18);
    }

    function test_crypto_member_cashback_point10() public {
        vm.recordLogs();
        swapIn(maria, ethPool, ETH, 1 ether, mariaData(1));
        (bool found, uint256 cb, uint24 fee) = _lastCashback();
        assertTrue(found);
        assertEq(cb, 0.001 ether); // 0.10%
        assertEq(fee, 2_000);
    }

    /// Cashback only with a contribution.
    function test_noContribution_noCashback() public {
        vm.recordLogs();
        swapIn(maria, eurPool, EURC, 2_500e6, signedHookData(mariaPk, intent(maria, 0, VINTAGE, 1)));
        (bool found,,) = _lastCashback();
        assertFalse(found);
        assertEq(vault.totalShares(VINTAGE), 0);
    }

    /// Non-member who signs: contribution yes, cashback no.
    function test_nonMember_contributionButNoCashback() public {
        registry.revoke(maria);
        vm.recordLogs();
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
        (bool found,,) = _lastCashback();
        assertFalse(found);
        assertEq(vault.positionOf(maria, VINTAGE).cashbackShares, 0);
        assertGt(vault.positionOf(maria, VINTAGE).contributionShares, 0);
    }

    /// FR6: cashback on the first $50,000 of volume per year only; resets the next calendar year.
    function test_yearlyCap() public {
        // $54,000 of EURC: only $50,000 eligible
        vm.recordLogs();
        swapIn(maria, eurPool, EURC, 50_000e6, mariaData(1));
        (, uint256 cb, uint24 fee) = _lastCashback();
        uint256 eligibleIn = uint256(50_000e6) * 50_000e18 / 54_000e18;
        assertApproxEqAbs(cb, eligibleIn * 100 / 1e6, 1);
        assertEq(fee, 500 - uint24(100 * eligibleIn / 50_000e6));
        assertEq(registry.remainingCap(maria), 0);

        // cap used up: no more cashback this year
        vm.recordLogs();
        swapIn(maria, eurPool, EURC, 1_000e6, mariaData(2));
        (bool found,,) = _lastCashback();
        assertFalse(found);

        // next calendar year: fresh cap
        clock.advance(40 days);
        assertEq(registry.remainingCap(maria), 50_000e18);
        vm.recordLogs();
        swapIn(maria, eurPool, EURC, 1_000e6, mariaData(3));
        (found,,) = _lastCashback();
        assertTrue(found);
    }

    /// A bot that runs millions through one membership still gets at most the capped cashback.
    function test_botUnderMembership_capped() public {
        registry.setCashbackCap(1_000e18);
        uint256 total;
        for (uint256 i; i < 5; ++i) {
            vm.recordLogs();
            swapIn(maria, eurPool, USDC, 100_000e6, mariaData(10 + i));
            (, uint256 cb,) = _lastCashback();
            total += cb;
        }
        assertEq(total, 1_000e6 * 100 / 1e6); // 0.01% of $1,000
    }

    // ---------------------------------------------------------------- registry unit

    function test_registry_admin() public {
        assertTrue(registry.isMember(maria));
        assertEq(registry.memberCount(), 1);
        vm.prank(maria);
        registry.setTargetYear(2060);
        (, uint16 ty,,,) = registry.members(maria);
        assertEq(ty, 2060);
        vm.prank(bot);
        vm.expectRevert(MemberRegistry.NotMember.selector);
        registry.setTargetYear(2060);
        vm.expectRevert(MemberRegistry.OnlyHook.selector);
        registry.consumeCashbackVolume(maria, 1);
        vm.expectRevert(MemberRegistry.InvalidParams.selector);
        registry.setCashbackCap(1_000_001e18);
        vm.expectRevert(MemberRegistry.InvalidParams.selector);
        registry.verify(bot, 1999);
        vm.prank(bot);
        vm.expectRevert();
        registry.verify(bot, 2070);
        registry.revoke(maria);
        assertEq(registry.memberCount(), 0);
    }
}
