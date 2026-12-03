// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Fixture} from "./utils/Fixture.sol";
import {PensionHook} from "../src/PensionHook.sol";
import {PensionVault} from "../src/PensionVault.sol";

/// @notice Agent mandates: Maria allows her trading agent once; every swap the agent signs for her saves into
/// her pension, within her limits. The agent pays with its own tokens and can never touch her fund.
contract MandatesTest is Fixture {
    uint256 internal agentPk = 0xB07;
    address internal agent;
    uint256 internal strangerPk = 0x5757;
    uint256 internal nonce;

    uint16 internal constant MAX_BPS = 300;
    uint128 internal constant DAILY = 10_000e18; // $10k of swap volume per day

    function setUp() public {
        setUpFixture();
        agent = vm.addr(agentPk);
        _mintAndApprove(agent, 1e30);
    }

    function _allow() internal {
        vm.prank(maria);
        hook.setMandate(agent, MAX_BPS, VINTAGE, DAILY, uint64(block.timestamp + 30 days));
    }

    /// @dev The agent swaps `usdc` of its own USDC, signing an intent for Maria.
    function _agentSwap(uint256 usdc, uint16 bps, uint16 vintage) internal {
        bytes memory data = signedHookData(agentPk, intent(maria, bps, vintage, ++nonce));
        swapIn(agent, eurPool, USDC, usdc, data);
    }

    function _mariaShares() internal view returns (uint256) {
        PensionVault.Position memory p = vault.positionOf(maria, VINTAGE);
        return p.contributionShares + p.cashbackShares;
    }

    // ---------------------------------------------------------------- setting

    function test_setMandate_validates() public {
        uint64 exp = uint64(block.timestamp + 1 days);
        vm.startPrank(maria);
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setMandate(address(0), 100, VINTAGE, DAILY, exp);
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setMandate(maria, 100, VINTAGE, DAILY, exp);
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setMandate(agent, 501, VINTAGE, DAILY, exp);
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setMandate(agent, 0, VINTAGE, DAILY, exp);
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setMandate(agent, 100, 1999, DAILY, exp);
        vm.expectRevert(PensionHook.InvalidConfig.selector);
        hook.setMandate(agent, 100, VINTAGE, DAILY, uint64(block.timestamp));
        vm.stopPrank();
    }

    function test_setMandate_emits() public {
        uint64 exp = uint64(block.timestamp + 30 days);
        vm.expectEmit(address(hook));
        emit PensionHook.MandateSet(maria, agent, MAX_BPS, VINTAGE, DAILY, exp);
        vm.prank(maria);
        hook.setMandate(agent, MAX_BPS, VINTAGE, DAILY, exp);
    }

    // ---------------------------------------------------------------- saving by the agent

    function test_agentSaves_intoOwnersPension_withAgentsTokens() public {
        _allow();
        uint256 agentUsdc = mUSDC.balanceOf(agent);
        uint256 mariaUsdc = mUSDC.balanceOf(maria);

        vm.expectEmit(address(hook));
        emit PensionHook.AgentSaved(maria, agent, 1_000e18);
        _agentSwap(1_000e6, 200, VINTAGE);

        assertGt(_mariaShares(), 0, "Maria's pension grew");
        assertEq(vault.vintagesOf(agent).length, 0, "agent has no pension");
        assertEq(mUSDC.balanceOf(agent), agentUsdc - 1_000e6, "agent paid");
        assertEq(mUSDC.balanceOf(maria), mariaUsdc, "Maria's wallet untouched");
        (uint256 value,,,,,) = vault.breakdown(maria, VINTAGE);
        assertApproxEqRel(value, 20e18, 0.01e18, "2% of $1,000");
    }

    function test_noMandate_normalSwap() public {
        vm.expectEmit(address(hook));
        emit PensionHook.SaveSkipped(maria, 4); // bad signature: the agent is not allowed
        _agentSwap(1_000e6, 200, VINTAGE);
        assertEq(_mariaShares(), 0);
    }

    function test_revoked_normalSwap() public {
        _allow();
        vm.prank(maria);
        hook.revokeMandate(agent);
        _agentSwap(1_000e6, 200, VINTAGE);
        assertEq(_mariaShares(), 0);
    }

    function test_expired_skipped() public {
        _allow();
        vm.warp(block.timestamp + 31 days);
        vm.expectEmit(address(hook));
        emit PensionHook.SaveSkipped(maria, 6);
        // deadline is relative to the new block.timestamp in `intent`
        _agentSwap(1_000e6, 200, VINTAGE);
        assertEq(_mariaShares(), 0);
    }

    function test_overMaxBps_skipped_includingDefault() public {
        vm.prank(maria);
        hook.setMandate(agent, 100, VINTAGE, DAILY, uint64(block.timestamp + 1 days));
        vm.expectEmit(address(hook));
        emit PensionHook.SaveSkipped(maria, 7);
        _agentSwap(1_000e6, 200, VINTAGE);
        // USE_DEFAULT resolves to the pool's 2% first, which is over the 1% limit too
        _agentSwap(1_000e6, hook.USE_DEFAULT(), VINTAGE);
        assertEq(_mariaShares(), 0);
        _agentSwap(1_000e6, 100, VINTAGE);
        assertGt(_mariaShares(), 0);
    }

    function test_wrongFund_skipped() public {
        _allow();
        vm.expectEmit(address(hook));
        emit PensionHook.SaveSkipped(maria, 7);
        _agentSwap(1_000e6, 200, 2040);
        assertEq(vault.vintagesOf(maria).length, 0);
    }

    function test_dailyVolume_resetsNextDay() public {
        _allow();
        _agentSwap(6_000e6, 200, VINTAGE);
        uint256 shares = _mariaShares();
        _agentSwap(6_000e6, 200, VINTAGE); // 12k > 10k: skipped
        assertEq(_mariaShares(), shares, "over the daily volume");
        _agentSwap(4_000e6, 200, VINTAGE); // exactly 10k: fine
        assertGt(_mariaShares(), shares);

        shares = _mariaShares();
        clock.advance(1 days);
        _agentSwap(6_000e6, 200, VINTAGE);
        assertGt(_mariaShares(), shares, "new day");
    }

    function test_agentCannotSaveForSomeoneElse() public {
        _allow();
        address other = vm.addr(strangerPk);
        bytes memory data = signedHookData(agentPk, intent(other, 200, VINTAGE, 1));
        swapIn(agent, eurPool, USDC, 1_000e6, data);
        assertEq(vault.vintagesOf(other).length, 0);
    }

    function test_strangerCannotUseMariasMandate() public {
        _allow();
        bytes memory data = signedHookData(strangerPk, intent(maria, 200, VINTAGE, 1));
        swapIn(agent, eurPool, USDC, 1_000e6, data);
        assertEq(_mariaShares(), 0);
    }

    function test_ownerSignatureStillWorks() public {
        _allow();
        swapIn(maria, eurPool, USDC, 1_000e6, mariaData(1));
        assertGt(_mariaShares(), 0);
    }

    function test_nonceReplay_skipped() public {
        _allow();
        bytes memory data = signedHookData(agentPk, intent(maria, 200, VINTAGE, 7));
        swapIn(agent, eurPool, USDC, 1_000e6, data);
        uint256 shares = _mariaShares();
        swapIn(agent, eurPool, USDC, 1_000e6, data);
        assertEq(_mariaShares(), shares, "same nonce twice");
    }

    function test_cashback_toOwner_countsAgainstOwnersCap() public {
        registry.verify(maria, VINTAGE);
        _allow();
        uint256 capBefore = registry.remainingCap(maria);
        vm.expectEmit(false, false, false, false, address(hook));
        emit PensionHook.Cashback(maria, eurPool.toId(), USDC, 0, 0);
        _agentSwap(1_000e6, 200, VINTAGE);
        assertEq(registry.remainingCap(maria), capBefore - 1_000e18, "owner's cap used");
        PensionVault.Position memory p = vault.positionOf(maria, VINTAGE);
        assertGt(p.cashbackShares, 0, "cashback in Maria's pension");
    }
}
