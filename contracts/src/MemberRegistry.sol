// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IMemberRegistry} from "./interfaces/IMemberRegistry.sol";
import {IClock} from "./interfaces/IClock.sol";
import {YearLib} from "./libraries/YearLib.sol";

/// @title MemberRegistry
/// @notice Verified members: one wallet per person (mock KYC in the demo: the admin verifies), the
/// member's chosen retirement year, join date and the swap volume that earned cashback this calendar
/// year. Cashback is paid only on the first `cashbackCapUsd` of volume per member per year, so running
/// a bot under a membership is pointless (US13, FR6).
contract MemberRegistry is IMemberRegistry, Ownable {
    uint256 public constant MAX_CAP_USD = 1_000_000e18; // bound for the admin setting

    struct Member {
        bool verified;
        uint16 targetYear;
        uint64 joinedAt;
        uint16 capYear; // calendar year that volumeUsed refers to
        uint256 volumeUsed; // USD (1e18) of volume that earned cashback in capYear
    }

    IClock public immutable clock;
    address public hook;
    uint256 public cashbackCapUsd = 50_000e18; // ≈ €50,000 of volume per member per year (USD-denominated)

    mapping(address => Member) public members;
    uint256 public memberCount;

    event HookSet(address hook);
    event MemberVerified(address indexed user, uint16 targetYear, uint64 joinedAt);
    event MemberRevoked(address indexed user);
    event TargetYearSet(address indexed user, uint16 targetYear);
    event CashbackCapSet(uint256 capUsd);
    event CashbackVolume(address indexed user, uint16 indexed year, uint256 eligibleUsd, uint256 volumeUsed);

    error OnlyHook();
    error HookAlreadySet();
    error InvalidParams();
    error NotMember();

    constructor(IClock clock_, address owner_) Ownable(owner_) {
        clock = clock_;
    }

    function setHook(address hook_) external onlyOwner {
        if (hook != address(0)) revert HookAlreadySet();
        hook = hook_;
        emit HookSet(hook_);
    }

    function setCashbackCap(uint256 capUsd) external onlyOwner {
        if (capUsd > MAX_CAP_USD) revert InvalidParams();
        cashbackCapUsd = capUsd;
        emit CashbackCapSet(capUsd);
    }

    /// @notice Mock KYC: the admin marks a wallet as a verified person.
    function verify(address user, uint16 targetYear) external onlyOwner {
        if (user == address(0) || targetYear < 2000 || targetYear > 2150) revert InvalidParams();
        Member storage m = members[user];
        if (!m.verified) {
            m.verified = true;
            memberCount++;
            if (m.joinedAt == 0) m.joinedAt = uint64(clock.time());
        }
        m.targetYear = targetYear;
        emit MemberVerified(user, targetYear, m.joinedAt);
    }

    function revoke(address user) external onlyOwner {
        Member storage m = members[user];
        if (!m.verified) revert NotMember();
        m.verified = false;
        memberCount--;
        emit MemberRevoked(user);
    }

    /// @notice A member changes their own retirement year (it is free).
    function setTargetYear(uint16 targetYear) external {
        Member storage m = members[msg.sender];
        if (!m.verified) revert NotMember();
        if (targetYear < 2000 || targetYear > 2150) revert InvalidParams();
        m.targetYear = targetYear;
        emit TargetYearSet(msg.sender, targetYear);
    }

    function isMember(address user) external view returns (bool) {
        return members[user].verified;
    }

    /// @notice Cap still available to `user` this calendar year (USD, 1e18).
    function remainingCap(address user) public view returns (uint256) {
        Member memory m = members[user];
        if (!m.verified) return 0;
        uint16 year = uint16(YearLib.yearOf(clock.time()));
        uint256 used = m.capYear == year ? m.volumeUsed : 0;
        return used >= cashbackCapUsd ? 0 : cashbackCapUsd - used;
    }

    /// @inheritdoc IMemberRegistry
    function consumeCashbackVolume(address user, uint256 volumeUsd) external returns (uint256 eligibleUsd) {
        if (msg.sender != hook) revert OnlyHook();
        Member storage m = members[user];
        if (!m.verified) return 0;
        uint16 year = uint16(YearLib.yearOf(clock.time()));
        if (m.capYear != year) {
            m.capYear = year;
            m.volumeUsed = 0;
        }
        uint256 remaining = m.volumeUsed >= cashbackCapUsd ? 0 : cashbackCapUsd - m.volumeUsed;
        eligibleUsd = Math.min(volumeUsd, remaining);
        if (eligibleUsd != 0) {
            m.volumeUsed += eligibleUsd;
            emit CashbackVolume(user, year, eligibleUsd, m.volumeUsed);
        }
    }
}
