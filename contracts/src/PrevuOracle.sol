// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {AggregatorV3Interface} from "./interfaces/AggregatorV3Interface.sol";

/// @title PrevuOracle
/// @notice Holds Prevu's estimates of what each tokenized stock is worth while its official 24/5 feed is frozen:
///         a fair value and a band (lower, upper), published by an off-chain estimator.
/// @dev Whether the market is closed is decided on-chain from a published schedule of closed windows (the NYSE
///      calendar is not computable on-chain), so a publisher outage can never make a closed market look open or the
///      reverse. Estimates may only describe closed windows.
contract PrevuOracle is Ownable2Step {
    enum Regime {
        Open,
        Closed,
        Holiday
    }

    struct Window {
        uint64 close; // feeds freeze at this time (unix seconds)
        uint64 reopen; // first official round expected at this time
        bool holiday; // the window includes a weekday exchange holiday
    }

    struct Estimate {
        int256 fair;
        int256 lower;
        int256 upper;
        uint64 asOf; // the time the estimate describes
        uint64 publishedAt;
    }

    struct Asset {
        AggregatorV3Interface official;
        uint80 latestRound; // Prevu's own round counter for this asset, from 1
    }

    /// @notice Maximum band width, (upper - lower) / fair, in basis points. Rejects malformed publishes.
    uint256 public constant MAX_BAND_BPS = 5_000;
    /// @notice The official feed counts as stale after this long without a round (24 h heartbeat + 2 h grace).
    uint256 public constant OFFICIAL_MAX_AGE = 26 hours;

    address public publisher;
    Window[] internal _windows;
    mapping(address token => Asset) public assets;
    mapping(address token => mapping(uint80 round => Estimate)) internal _estimates;

    event PublisherSet(address indexed publisher);
    event AssetAdded(address indexed token, address indexed official);
    event WindowAdded(uint64 close, uint64 reopen, bool holiday);
    event Published(address indexed token, uint80 indexed round, int256 fair, int256 lower, int256 upper, uint64 asOf);

    error NotPublisher();
    error UnknownAsset();
    error AssetExists();
    error BadWindow();
    error BadBand();
    error BandTooWide();
    error NotClosedAt(uint64 asOf);
    error StaleOrFuture(uint64 asOf);
    error NoRound();

    constructor(address owner_, address publisher_) Ownable(owner_) {
        publisher = publisher_;
        emit PublisherSet(publisher_);
    }

    // ----- admin -----

    function setPublisher(address publisher_) external onlyOwner {
        publisher = publisher_;
        emit PublisherSet(publisher_);
    }

    function addAsset(address token, AggregatorV3Interface official) external onlyOwner {
        if (address(assets[token].official) != address(0)) revert AssetExists();
        if (address(official) == address(0) || token == address(0)) revert UnknownAsset();
        assets[token].official = official;
        emit AssetAdded(token, address(official));
    }

    /// @notice Appends closed windows. Windows are append-only, ordered and non-overlapping, and after the first
    ///         call each new window must start in the future, so time that has already passed as open (or closed)
    ///         can't be relabelled. The first call may include past windows, to seed the schedule's history.
    function addWindows(Window[] calldata ws) external onlyOwner {
        bool seeding = _windows.length == 0;
        for (uint256 i; i < ws.length; i++) {
            Window calldata w = ws[i];
            if (w.reopen <= w.close) revert BadWindow();
            if (!seeding && w.close <= block.timestamp) revert BadWindow();
            uint256 n = _windows.length;
            if (n > 0 && w.close < _windows[n - 1].reopen) revert BadWindow();
            _windows.push(w);
            emit WindowAdded(w.close, w.reopen, w.holiday);
        }
    }

    // ----- publishing -----

    /// @notice Publishes an estimate for `token` describing time `asOf`, which must lie in a closed window and be
    ///         newer than the asset's previous estimate. Prices use the official feed's decimals.
    function publish(address token, int256 fair, int256 lower, int256 upper, uint64 asOf)
        external
        returns (uint80 round)
    {
        if (msg.sender != publisher) revert NotPublisher();
        Asset storage a = assets[token];
        if (address(a.official) == address(0)) revert UnknownAsset();
        if (!(0 < lower && lower <= fair && fair <= upper)) revert BadBand();
        if (uint256(upper - lower) * 10_000 > uint256(fair) * MAX_BAND_BPS) revert BandTooWide();
        if (asOf > block.timestamp) revert StaleOrFuture(asOf);
        if (a.latestRound != 0 && asOf <= _estimates[token][a.latestRound].asOf) revert StaleOrFuture(asOf);
        (bool found,) = _windowAt(asOf);
        if (!found) revert NotClosedAt(asOf);

        round = ++a.latestRound;
        _estimates[token][round] = Estimate(fair, lower, upper, asOf, uint64(block.timestamp));
        emit Published(token, round, fair, lower, upper, asOf);
    }

    // ----- reads -----

    /// @notice The market regime at time `t`.
    function regimeAt(uint256 t) public view returns (Regime) {
        (bool found, Window memory w) = _windowAt(t);
        if (!found) return Regime.Open;
        return w.holiday ? Regime.Holiday : Regime.Closed;
    }

    /// @notice The closed window containing `t`, if any.
    function windowAt(uint256 t) external view returns (bool found, Window memory w) {
        return _windowAt(t);
    }

    function windowCount() external view returns (uint256) {
        return _windows.length;
    }

    function windowByIndex(uint256 i) external view returns (Window memory) {
        return _windows[i];
    }

    /// @notice True when lenders should not rely on the official feed alone: the market is closed now, or the feed
    ///         has missed its heartbeat.
    function officialFeedStale(address token) public view returns (bool) {
        Asset storage a = assets[token];
        if (address(a.official) == address(0)) revert UnknownAsset();
        if (regimeAt(block.timestamp) != Regime.Open) return true;
        (,,, uint256 updatedAt,) = a.official.latestRoundData();
        return block.timestamp - updatedAt > OFFICIAL_MAX_AGE;
    }

    function estimate(address token, uint80 round) public view returns (Estimate memory e) {
        e = _estimates[token][round];
        if (e.asOf == 0) revert NoRound();
    }

    /// @notice The latest estimate, plus the current regime and the official feed's staleness.
    function latest(address token)
        external
        view
        returns (Estimate memory e, uint80 round, Regime regime, bool officialStale)
    {
        round = assets[token].latestRound;
        if (round == 0) revert NoRound();
        return (_estimates[token][round], round, regimeAt(block.timestamp), officialFeedStale(token));
    }

    /// @dev Binary search for the last window with close <= t, then check t < reopen.
    function _windowAt(uint256 t) internal view returns (bool, Window memory) {
        uint256 lo = 0;
        uint256 hi = _windows.length;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            if (_windows[mid].close <= t) lo = mid + 1;
            else hi = mid;
        }
        if (lo == 0) return (false, Window(0, 0, false));
        Window memory w = _windows[lo - 1];
        return (t < w.reopen, w);
    }
}
