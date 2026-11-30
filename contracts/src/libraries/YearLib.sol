// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title YearLib
/// @notice Calendar-year helpers (UTC, proleptic Gregorian), from Howard Hinnant's date algorithms.
library YearLib {
    uint256 internal constant SECONDS_PER_DAY = 86_400;

    /// @notice Calendar year of a unix timestamp.
    function yearOf(uint256 timestamp) internal pure returns (uint256) {
        uint256 z = timestamp / SECONDS_PER_DAY + 719_468;
        uint256 era = z / 146_097;
        uint256 doe = z - era * 146_097;
        uint256 yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        uint256 y = yoe + era * 400;
        // months 1 and 2 (Jan, Feb) belong to the next "March-based" year
        return mp >= 10 ? y + 1 : y;
    }

    /// @notice Unix timestamp of 1 January 00:00 UTC of `year` (year >= 1970).
    function yearStart(uint256 year) internal pure returns (uint256) {
        uint256 y = year - 1; // January is month 11 of the previous March-based year
        uint256 era = y / 400;
        uint256 yoe = y - era * 400;
        uint256 doe = yoe * 365 + yoe / 4 - yoe / 100 + 306;
        return (era * 146_097 + doe - 719_468) * SECONDS_PER_DAY;
    }
}
