// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AggregatorV3Interface} from "../interfaces/AggregatorV3Interface.sol";

/// @notice Testnet stand-in for an official Coinbase equity feed (which has no Base Sepolia deployment). The owner
///         replays rounds recorded from the real Base mainnet feed, with their original answers and timestamps.
contract ReplayAggregator is AggregatorV3Interface, Ownable {
    struct Round {
        int256 answer;
        uint64 updatedAt;
    }

    uint8 public immutable decimals;
    string public description;
    uint80 public latestRound;
    mapping(uint80 => Round) internal _rounds;

    event Replayed(uint80 indexed round, int256 answer, uint64 updatedAt);

    error NoRound();
    error OutOfOrder();

    constructor(uint8 decimals_, string memory description_, address owner_) Ownable(owner_) {
        decimals = decimals_;
        description = description_;
    }

    function version() external pure returns (uint256) {
        return 1;
    }

    /// @notice Appends recorded rounds. `updatedAt` must not go backwards and must not be in the future.
    function push(int256[] calldata answers, uint64[] calldata updatedAts) external onlyOwner {
        for (uint256 i; i < answers.length; i++) {
            if (updatedAts[i] > block.timestamp) revert OutOfOrder();
            if (latestRound != 0 && updatedAts[i] < _rounds[latestRound].updatedAt) revert OutOfOrder();
            _rounds[++latestRound] = Round(answers[i], updatedAts[i]);
            emit Replayed(latestRound, answers[i], updatedAts[i]);
        }
    }

    function getRoundData(uint80 roundId) public view returns (uint80, int256, uint256, uint256, uint80) {
        Round memory r = _rounds[roundId];
        if (r.updatedAt == 0) revert NoRound();
        return (roundId, r.answer, r.updatedAt, r.updatedAt, roundId);
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return getRoundData(latestRound);
    }
}
