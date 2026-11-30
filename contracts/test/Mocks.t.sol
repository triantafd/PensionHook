// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MockToken} from "../src/mocks/MockToken.sol";
import {MockPriceFeed} from "../src/mocks/MockPriceFeed.sol";

contract MocksTest is Test {
    MockToken spy;
    MockPriceFeed feed;
    address alice = makeAddr("alice");

    function setUp() public {
        spy = new MockToken("Mock S&P 500", "mSPY", 18, 100e18, address(this));
        feed = new MockPriceFeed("mSPY / USD", 600e8, address(this));
    }

    function test_token_decimalsAndMint() public {
        MockToken usdc = new MockToken("Mock USDC", "mUSDC", 6, 10_000e6, address(this));
        assertEq(usdc.decimals(), 6);
        spy.mint(alice, 1e18);
        assertEq(spy.balanceOf(alice), 1e18);
    }

    function test_token_onlyOwnerMints() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        spy.mint(alice, 1);
    }

    function test_token_faucetLimit() public {
        vm.startPrank(alice);
        spy.faucet(alice, 100e18);
        vm.expectRevert(MockToken.FaucetTooMuch.selector);
        spy.faucet(alice, 100e18 + 1);
        vm.stopPrank();
        assertEq(spy.balanceOf(alice), 100e18);
    }

    function test_feed_chainlinkShape() public {
        vm.warp(1_000);
        feed.setAnswer(650e8);
        (uint80 r, int256 a,, uint256 u, uint80 ar) = feed.latestRoundData();
        assertEq(feed.decimals(), 8);
        assertEq(a, 650e8);
        assertEq(u, 1_000);
        assertEq(r, 2);
        assertEq(ar, r);
    }

    function test_feed_rejectsNonPositive() public {
        vm.expectRevert(MockPriceFeed.InvalidAnswer.selector);
        feed.setAnswer(0);
    }
}
