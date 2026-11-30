// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {YearLib} from "./libraries/YearLib.sol";

/// @title GlidePath
/// @notice Target mix for a vintage (the member's freely chosen retirement year): the equity share
/// falls linearly from `startEquityBps` (>= `horizonYears` away) to `endEquityBps` (at and after the
/// target year). Equity is split between mSPY and mQQQ by `spyShareBps`; the rest stays in USDC.
contract GlidePath is Ownable {
    uint16 public constant BPS = 10_000;

    uint16 public startEquityBps = 9_000; // 90/10 far from retirement
    uint16 public endEquityBps = 3_500; // 35/65 at the target year
    uint8 public horizonYears = 45; // 20 -> 65
    uint16 public spyShareBps = 6_000; // equity: 60% S&P 500, 40% Nasdaq

    event ParamsUpdated(uint16 startEquityBps, uint16 endEquityBps, uint8 horizonYears, uint16 spyShareBps);

    error InvalidParams();

    constructor(address owner_) Ownable(owner_) {}

    /// @notice Bounded admin setting: end <= start <= 100%, 1..60 year horizon.
    function setParams(uint16 startEquity, uint16 endEquity, uint8 horizon, uint16 spyShare) external onlyOwner {
        if (startEquity > BPS || endEquity > startEquity || horizon == 0 || horizon > 60 || spyShare > BPS) {
            revert InvalidParams();
        }
        (startEquityBps, endEquityBps, horizonYears, spyShareBps) = (startEquity, endEquity, horizon, spyShare);
        emit ParamsUpdated(startEquity, endEquity, horizon, spyShare);
    }

    /// @notice Equity share (bps) for a vintage at a given time.
    function equityBps(uint256 targetYear, uint256 timestamp) public view returns (uint256) {
        uint256 year = YearLib.yearOf(timestamp);
        if (year >= targetYear) return endEquityBps;
        uint256 yearsLeft = targetYear - year;
        if (yearsLeft >= horizonYears) return startEquityBps;
        return endEquityBps + (uint256(startEquityBps) - endEquityBps) * yearsLeft / horizonYears;
    }

    /// @notice Target mix in bps: (mSPY, mQQQ, USDC), summing to 10,000.
    function targetMix(uint256 targetYear, uint256 timestamp)
        external
        view
        returns (uint256 spyBps, uint256 qqqBps, uint256 cashBps)
    {
        uint256 eq = equityBps(targetYear, timestamp);
        spyBps = eq * spyShareBps / BPS;
        qqqBps = eq - spyBps;
        cashBps = BPS - eq;
    }
}
