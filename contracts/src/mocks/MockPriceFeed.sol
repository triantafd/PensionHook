// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AggregatorV3Interface} from "../interfaces/AggregatorV3Interface.sol";

/// @title MockPriceFeed
/// @notice Chainlink-style USD price feed (8 decimals) whose answer the owner sets. TESTNET ONLY.
contract MockPriceFeed is AggregatorV3Interface, Ownable {
    uint8 public constant override decimals = 8;
    string public override description;
    uint256 public constant override version = 1;

    uint80 public roundId;
    int256 public answer;
    uint256 public updatedAt;

    event AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt);

    error InvalidAnswer();

    constructor(string memory description_, int256 initialAnswer, address owner_) Ownable(owner_) {
        description = description_;
        _set(initialAnswer);
    }

    function setAnswer(int256 newAnswer) external onlyOwner {
        _set(newAnswer);
    }

    function latestRoundData() external view override returns (uint80, int256, uint256, uint256, uint80) {
        return (roundId, answer, updatedAt, updatedAt, roundId);
    }

    function _set(int256 newAnswer) private {
        if (newAnswer <= 0) revert InvalidAnswer();
        roundId++;
        answer = newAnswer;
        updatedAt = block.timestamp;
        emit AnswerUpdated(newAnswer, roundId, block.timestamp);
    }
}
