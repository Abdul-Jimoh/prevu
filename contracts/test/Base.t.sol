// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PrevuOracle} from "../src/PrevuOracle.sol";
import {ReplayAggregator} from "../src/demo/ReplayAggregator.sol";
import {TestToken} from "../src/demo/TestToken.sol";

/// @dev Shared setup: one asset, one closed window. Real MSTR numbers from the weekend that reopened 2026-11-16:
///      last official round 109.50, first round at the reopen 103.62 (estimator/results/backtest.json).
abstract contract BaseTest is Test {
    uint64 constant CLOSE = 1794618000; // Fri 2026-11-13 20:00 ET
    uint64 constant REOPEN = 1794790800; // Sun 2026-11-15 20:00 ET
    int256 constant FRIDAY = 109_50000000;
    int256 constant REOPEN_PRICE = 103_62078649;

    address owner = makeAddr("owner");
    address publisher = makeAddr("publisher");
    PrevuOracle oracle;
    ReplayAggregator feed;
    TestToken stock;

    function setUp() public virtual {
        vm.warp(CLOSE - 1 hours);
        oracle = new PrevuOracle(owner, publisher);
        feed = new ReplayAggregator(8, "Coinbase MSTR (replay)", owner);
        stock = new TestToken("Prevu test MSTR", "tMSTR", 8, owner);
        _replay(FRIDAY, CLOSE - 3 hours);
        vm.startPrank(owner);
        oracle.addAsset(address(stock), feed);
        PrevuOracle.Window[] memory ws = new PrevuOracle.Window[](1);
        ws[0] = PrevuOracle.Window(CLOSE, REOPEN, false);
        oracle.addWindows(ws);
        vm.stopPrank();
    }

    function _replay(int256 answer, uint64 at) internal {
        int256[] memory a = new int256[](1);
        uint64[] memory t = new uint64[](1);
        (a[0], t[0]) = (answer, at);
        vm.prank(owner);
        feed.push(a, t);
    }

    /// Schedules the next weekend (Fri Nov 20 20:00 ET → Sun Nov 22 20:00 ET).
    function _addNextWeekend() internal {
        PrevuOracle.Window[] memory ws = new PrevuOracle.Window[](1);
        ws[0] = PrevuOracle.Window(REOPEN + 5 days, REOPEN + 7 days, false);
        vm.prank(owner);
        oracle.addWindows(ws);
    }

    function _publish(int256 fair, int256 lower, int256 upper, uint64 asOf) internal {
        vm.prank(publisher);
        oracle.publish(address(stock), fair, lower, upper, asOf);
    }
}
