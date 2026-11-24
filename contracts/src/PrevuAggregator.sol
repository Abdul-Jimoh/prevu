// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AggregatorV3Interface} from "./interfaces/AggregatorV3Interface.sol";
import {PrevuOracle} from "./PrevuOracle.sol";

/// @title PrevuAggregator
/// @notice A drop-in Chainlink AggregatorV3Interface for one stock: the official feed while the market is open,
///         Prevu's lower band (or fair value) while it is closed. A lender swaps its feed address for this one.
/// @dev Fails closed: while the market is closed, it returns a price only from a Prevu estimate made in the current
///      closed window and at most `maxEstimateAge` old; with none, latestRoundData reverts (NoFreshEstimate), so a
///      lender halts instead of using the frozen official price. While the market is open it passes the official
///      round through, and the lender's usual heartbeat-sized staleness bound applies, with two more checks so an
///      unknown closure can never pass for "open": the oracle's window schedule must reach at least
///      `scheduleHorizon` ahead (else ScheduleExpired), and after a closure the official feed must have posted a
///      round since the reopen (else OfficialNotResumed: the round is from before the closure).
///      Round ids: official rounds pass through unchanged; Prevu rounds are PREVU_FLAG | prevuRound.
contract PrevuAggregator is AggregatorV3Interface {
    enum Kind {
        Lower,
        Fair
    }

    uint80 public constant PREVU_FLAG = uint80(1) << 79;

    PrevuOracle public immutable oracle;
    address public immutable token;
    Kind public immutable kind;
    AggregatorV3Interface public immutable official;
    uint256 public immutable maxEstimateAge;
    uint256 public immutable scheduleHorizon;
    /// The official feed posts its first round at the reopen; allow this much clock skew.
    uint256 public constant RESUME_GRACE = 5 minutes;

    error NoRound();
    error NoFreshEstimate();
    error ScheduleExpired();
    error OfficialNotResumed(uint256 updatedAt);

    constructor(PrevuOracle oracle_, address token_, Kind kind_, uint256 maxEstimateAge_, uint256 scheduleHorizon_) {
        oracle = oracle_;
        token = token_;
        kind = kind_;
        (AggregatorV3Interface off,) = oracle_.assets(token_);
        if (address(off) == address(0)) revert PrevuOracle.UnknownAsset();
        official = off;
        maxEstimateAge = maxEstimateAge_;
        scheduleHorizon = scheduleHorizon_;
    }

    function decimals() external view returns (uint8) {
        return official.decimals();
    }

    function description() external view returns (string memory) {
        return string.concat("Prevu ", official.description(), kind == Kind.Lower ? " (lower band)" : " (fair value)");
    }

    function version() external pure returns (uint256) {
        return 1;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        (bool closed, PrevuOracle.Window memory w) = oracle.windowAt(block.timestamp);
        if (closed) {
            (, uint80 round) = oracle.assets(token);
            if (round != 0) {
                PrevuOracle.Estimate memory e = oracle.estimate(token, round);
                if (e.asOf >= w.close && block.timestamp - e.asOf <= maxEstimateAge) {
                    uint80 id = PREVU_FLAG | round;
                    return (id, _pick(e), e.asOf, e.asOf, id);
                }
            }
            revert NoFreshEstimate();
        }
        uint256 n = oracle.windowCount();
        if (n == 0 || oracle.windowByIndex(n - 1).reopen < block.timestamp + scheduleHorizon) revert ScheduleExpired();
        (uint80 id_, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredIn) =
            official.latestRoundData();
        // w is the last window that has ended (or empty): a round older than its reopen is the frozen pre-closure one.
        if (updatedAt + RESUME_GRACE < w.reopen) revert OfficialNotResumed(updatedAt);
        return (id_, answer, startedAt, updatedAt, answeredIn);
    }

    function getRoundData(uint80 roundId) external view returns (uint80, int256, uint256, uint256, uint80) {
        if (roundId & PREVU_FLAG == 0) return official.getRoundData(roundId);
        uint80 round = roundId & ~PREVU_FLAG;
        PrevuOracle.Estimate memory e = oracle.estimate(token, round);
        return (roundId, _pick(e), e.asOf, e.asOf, roundId);
    }

    function _pick(PrevuOracle.Estimate memory e) internal view returns (int256) {
        return kind == Kind.Lower ? e.lower : e.fair;
    }
}
