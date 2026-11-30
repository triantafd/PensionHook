// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {YearLib} from "../src/libraries/YearLib.sol";
import {GlidePath} from "../src/GlidePath.sol";
import {DemoClock} from "../src/DemoClock.sol";

contract YearLibHarness {
    function yearOf(uint256 t) external pure returns (uint256) {
        return YearLib.yearOf(t);
    }

    function yearStart(uint256 y) external pure returns (uint256) {
        return YearLib.yearStart(y);
    }
}

contract YearLibTest is Test {
    YearLibHarness h = new YearLibHarness();

    function test_knownYears() public view {
        assertEq(h.yearStart(1970), 0);
        assertEq(h.yearStart(2000), 946_684_800);
        assertEq(h.yearStart(2026), 1_767_225_600);
        assertEq(h.yearStart(2071), 3_187_296_000);
        assertEq(h.yearOf(1_796_040_000), 2026); // 30 Nov 2026
        assertEq(h.yearOf(1_767_225_599), 2025); // last second of 2025
        assertEq(h.yearOf(1_767_225_600), 2026);
        assertEq(h.yearOf(951_782_400), 2000); // 29 Feb 2000
    }

    function testFuzz_roundTrip(uint16 y) public view {
        uint256 year = bound(y, 1970, 2500);
        uint256 start = h.yearStart(year);
        assertEq(h.yearOf(start), year);
        assertEq(h.yearOf(start - (year == 1970 ? 0 : 1)), year == 1970 ? 1970 : year - 1);
        assertEq(h.yearOf(h.yearStart(year + 1) - 1), year);
    }
}

contract GlidePathTest is Test {
    GlidePath g;
    uint256 constant NOW = 1_796_040_000; // 2026

    function setUp() public {
        g = new GlidePath(address(this));
    }

    function test_defaults_90_10_far_35_65_at_target() public view {
        assertEq(g.equityBps(2071, NOW), 9_000); // 45 years
        assertEq(g.equityBps(2100, NOW), 9_000); // further than the horizon
        assertEq(g.equityBps(2026, NOW), 3_500); // target year
        assertEq(g.equityBps(2020, NOW), 3_500); // past target
        uint256 expected = 3_500 + uint256(5_500) * 4 / 45;
        assertEq(g.equityBps(2030, NOW), expected);
    }

    function test_mix_sumsTo100() public view {
        (uint256 s, uint256 q, uint256 c) = g.targetMix(2071, NOW);
        assertEq(s + q + c, 10_000);
        assertEq(s, 5_400);
        assertEq(q, 3_600);
        assertEq(c, 1_000);
    }

    function testFuzz_monotonic(uint16 target) public view {
        uint256 t = bound(target, 2000, 2150);
        // further from retirement ⇒ never less equity
        assertGe(g.equityBps(t + 1, NOW), g.equityBps(t, NOW));
        assertLe(g.equityBps(t, NOW), 9_000);
        assertGe(g.equityBps(t, NOW), 3_500);
    }

    function test_setParams_bounded() public {
        g.setParams(10_000, 2_000, 40, 5_000);
        assertEq(g.equityBps(2026, NOW), 2_000);
        vm.expectRevert(GlidePath.InvalidParams.selector);
        g.setParams(5_000, 6_000, 40, 5_000); // end > start
        vm.expectRevert(GlidePath.InvalidParams.selector);
        g.setParams(9_000, 3_500, 0, 5_000);
        vm.expectRevert(GlidePath.InvalidParams.selector);
        g.setParams(10_001, 3_500, 45, 5_000);
        vm.prank(address(0xBEEF));
        vm.expectRevert();
        g.setParams(9_000, 3_500, 45, 6_000);
    }
}

contract DemoClockTest is Test {
    DemoClock c;

    function setUp() public {
        c = new DemoClock(address(this));
    }

    function test_advanceFiveYears() public {
        uint256 t0 = c.time();
        c.advance(5 * 365 days);
        assertEq(c.time(), t0 + 5 * 365 days);
        c.reset();
        assertEq(c.time(), block.timestamp);
    }

    function test_onlyOwner() public {
        vm.prank(address(0xBEEF));
        vm.expectRevert();
        c.advance(1);
    }

    function test_refusesOnMainnet() public {
        vm.chainId(1);
        vm.expectRevert(DemoClock.MainnetForbidden.selector);
        c.advance(1);
    }
}
