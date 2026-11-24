// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaseTest} from "./Base.t.sol";
import {PrevuAggregator} from "../src/PrevuAggregator.sol";
import {PrevuOracle as PrevuOracle_} from "../src/PrevuOracle.sol";
import {Vm as Vm_} from "forge-std/Vm.sol";

contract PrevuAggregatorTest is BaseTest {
    PrevuAggregator lower;
    PrevuAggregator fair;

    function setUp() public override {
        super.setUp();
        lower = new PrevuAggregator(oracle, address(stock), PrevuAggregator.Kind.Lower, 2 hours, 0);
        fair = new PrevuAggregator(oracle, address(stock), PrevuAggregator.Kind.Fair, 2 hours, 0);
    }

    function test_servesOfficialWhileOpen() public view {
        (, int256 a,, uint256 at,) = lower.latestRoundData();
        assertEq(a, FRIDAY);
        assertEq(at, CLOSE - 3 hours);
        assertEq(lower.decimals(), 8);
        assertEq(lower.description(), "Prevu Coinbase MSTR (replay) (lower band)");
    }

    function test_servesPrevuWhileClosed() public {
        vm.warp(CLOSE + 24 hours);
        _publish(102_45078820, 99_46565344, 105_94249360, CLOSE + 24 hours);
        (uint80 id, int256 a,, uint256 at,) = lower.latestRoundData();
        assertEq(a, 99_46565344);
        assertEq(at, CLOSE + 24 hours);
        assertEq(id, lower.PREVU_FLAG() | 1);
        (, int256 f,,,) = fair.latestRoundData();
        assertEq(f, 102_45078820);
        (, int256 again,,,) = lower.getRoundData(id);
        assertEq(again, 99_46565344);
    }

    /// No fresh estimate while closed: no price at all, so a lender halts instead of using the frozen one.
    function test_failsClosedWithoutFreshEstimate() public {
        vm.warp(CLOSE + 1 hours);
        vm.expectRevert(PrevuAggregator.NoFreshEstimate.selector);
        lower.latestRoundData();
        _publish(102e8, 99e8, 105e8, CLOSE + 1 hours);
        vm.warp(CLOSE + 10 hours); // 9 h old > maxEstimateAge
        vm.expectRevert(PrevuAggregator.NoFreshEstimate.selector);
        lower.latestRoundData();
    }

    function test_defersToOfficialAfterReopen() public {
        _addNextWeekend();
        vm.warp(CLOSE + 47 hours);
        _publish(102e8, 99e8, 105e8, CLOSE + 47 hours);
        vm.warp(REOPEN + 1);
        // Until the feed posts its reopen round, the latest official round is the frozen pre-closure one.
        vm.expectRevert(abi.encodeWithSelector(PrevuAggregator.OfficialNotResumed.selector, CLOSE - 3 hours));
        lower.latestRoundData();
        _replay(REOPEN_PRICE, REOPEN);
        (, int256 a,,,) = lower.latestRoundData();
        assertEq(a, REOPEN_PRICE);
    }

    function test_ignoresEstimatesFromAnEarlierWindow() public {
        // An estimate from this window must not be served in the next one.
        vm.warp(CLOSE + 47 hours);
        _publish(102e8, 99e8, 105e8, CLOSE + 47 hours);
        uint64 nextClose = REOPEN + 5 days;
        PrevuAggregatorWindowHelper.add(vm, oracle, owner, nextClose, nextClose + 2 days);
        vm.warp(nextClose + 30 minutes);
        vm.expectRevert(PrevuAggregator.NoFreshEstimate.selector);
        lower.latestRoundData();
    }

    /// Back-to-back windows (close == previous reopen): an estimate young enough to pass the age check must still
    /// not carry over into the next window.
    function test_adjacentWindowDoesNotReuseEstimate() public {
        vm.warp(REOPEN - 10 minutes);
        _publish(102e8, 99e8, 105e8, REOPEN - 10 minutes);
        PrevuAggregatorWindowHelper.add(vm, oracle, owner, REOPEN, REOPEN + 1 days);
        vm.warp(REOPEN + 20 minutes); // estimate is 30 min old, inside maxEstimateAge
        vm.expectRevert(PrevuAggregator.NoFreshEstimate.selector);
        lower.latestRoundData();
    }

    /// Fuzz: whatever time it is, the adapter returns either the official round or an estimate from the current
    /// closed window that is at most maxEstimateAge old.
    function testFuzz_onlyFreshCurrentWindowEstimates(uint256 publishAt, uint256 readAt) public {
        publishAt = bound(publishAt, CLOSE, REOPEN - 1);
        vm.warp(publishAt);
        _publish(102e8, 99e8, 105e8, uint64(publishAt));
        readAt = bound(readAt, publishAt, REOPEN + 1 days);
        vm.warp(readAt);
        bool fresh = readAt < REOPEN && readAt - publishAt <= 2 hours;
        // Closed and stale: no price. Open again: with this test's one-window schedule the schedule has run out
        // (or, exactly at the reopen, the feed hasn't resumed); never the frozen round.
        if (!fresh) {
            if (readAt < REOPEN) {
                vm.expectRevert(PrevuAggregator.NoFreshEstimate.selector);
            } else if (readAt > REOPEN) {
                vm.expectRevert(PrevuAggregator.ScheduleExpired.selector);
            } else {
                vm.expectRevert(abi.encodeWithSelector(PrevuAggregator.OfficialNotResumed.selector, CLOSE - 3 hours));
            }
        }
        (, int256 a,, uint256 at,) = lower.latestRoundData();
        if (fresh) {
            assertEq(a, 99e8);
            assertEq(at, publishAt);
        }
    }

    function test_readsAndRoundLookups() public {
        assertEq(fair.version(), 1);
        assertEq(fair.description(), "Prevu Coinbase MSTR (replay) (fair value)");
        // Official round ids pass straight through.
        (uint80 id, int256 a,,,) = lower.getRoundData(1);
        assertEq(id, 1);
        assertEq(a, FRIDAY);
        // Prevu round ids carry the flag and resolve to the stored estimate.
        vm.warp(CLOSE + 24 hours);
        _publish(102_45078820, 99_46565344, 105_94249360, CLOSE + 24 hours);
        uint80 flagged = lower.PREVU_FLAG() | 1;
        (, int256 lo,,,) = lower.getRoundData(flagged);
        (, int256 fv,,,) = fair.getRoundData(flagged);
        assertEq(lo, 99_46565344);
        assertEq(fv, 102_45078820);
        uint80 missing = lower.PREVU_FLAG() | 2;
        vm.expectRevert(PrevuOracle_.NoRound.selector);
        lower.getRoundData(missing);
    }

    function test_constructorRejectsUnknownAsset() public {
        vm.expectRevert(PrevuOracle_.UnknownAsset.selector);
        new PrevuAggregator(oracle, makeAddr("unknown"), PrevuAggregator.Kind.Lower, 2 hours, 0);
    }

    /// An unscheduled closure must not pass for "open": with the schedule ending inside the horizon, no price.
    function test_refusesWhenScheduleRunsOut() public {
        PrevuAggregator h = new PrevuAggregator(oracle, address(stock), PrevuAggregator.Kind.Lower, 2 hours, 7 days);
        vm.expectRevert(PrevuAggregator.ScheduleExpired.selector); // the only window reopens in 49 h
        h.latestRoundData();
        PrevuOracle_.Window[] memory ws = new PrevuOracle_.Window[](1);
        ws[0] = PrevuOracle_.Window(REOPEN + 5 days, REOPEN + 7 days, false);
        vm.prank(owner);
        oracle.addWindows(ws);
        (, int256 a,,,) = h.latestRoundData();
        assertEq(a, FRIDAY);
        PrevuOracle_ empty = new PrevuOracle_(owner, publisher);
        vm.prank(owner);
        empty.addAsset(address(stock), feed);
        PrevuAggregator none = new PrevuAggregator(empty, address(stock), PrevuAggregator.Kind.Lower, 2 hours, 0);
        vm.expectRevert(PrevuAggregator.ScheduleExpired.selector);
        none.latestRoundData();
    }

    /// A short (holiday) closure: the pre-closure round is under the lender's 26 h bound at the reopen, but the
    /// adapter still refuses it until the reopen round arrives.
    function test_refusesPreClosureRoundAfterShortHoliday() public {
        uint64 hClose = REOPEN + 3 days;
        PrevuAggregatorWindowHelper.add(vm, oracle, owner, hClose, hClose + 24 hours);
        _addLaterWindow(hClose + 3 days);
        vm.warp(hClose - 1 hours);
        _replay(104e8, hClose - 1 hours);
        vm.warp(hClose + 24 hours + 10 minutes);
        vm.expectRevert(abi.encodeWithSelector(PrevuAggregator.OfficialNotResumed.selector, hClose - 1 hours));
        lower.latestRoundData();
        _replay(105e8, hClose + 24 hours + 1 minutes);
        (, int256 a,,,) = lower.latestRoundData();
        assertEq(a, 105e8);
    }

    /// Boundaries: a schedule reaching exactly `horizon` ahead is enough; a round exactly RESUME_GRACE before the
    /// reopen counts as resumed, one second earlier does not.
    function test_horizonAndGraceBoundaries() public {
        PrevuAggregator h = new PrevuAggregator(oracle, address(stock), PrevuAggregator.Kind.Lower, 2 hours, 7 days);
        _addNextWeekend(); // reopens at REOPEN + 7 days
        vm.warp(REOPEN);
        _replay(104e8, REOPEN - 5 minutes);
        (, int256 a,,,) = h.latestRoundData(); // schedule ends exactly now + 7 days; round exactly at the grace edge
        assertEq(a, 104e8);
        vm.warp(REOPEN + 1);
        vm.expectRevert(PrevuAggregator.ScheduleExpired.selector);
        h.latestRoundData();
    }

    function test_roundJustBeforeGraceIsPreClosure() public {
        _addNextWeekend();
        vm.warp(REOPEN - 5 minutes - 1);
        _replay(104e8, REOPEN - 5 minutes - 1); // feeds don't update while closed; this models a clock-skewed round
        vm.warp(REOPEN + 1 minutes);
        vm.expectRevert(abi.encodeWithSelector(PrevuAggregator.OfficialNotResumed.selector, REOPEN - 5 minutes - 1));
        lower.latestRoundData();
    }

    function _addLaterWindow(uint64 close) internal {
        PrevuAggregatorWindowHelper.add(vm, oracle, owner, close, close + 2 days);
    }
}

library PrevuAggregatorWindowHelper {
    function add(Vm_ vm, PrevuOracle_ oracle, address owner, uint64 close, uint64 reopen) internal {
        vm.prank(owner);
        PrevuOracle_.Window[] memory ws = new PrevuOracle_.Window[](1);
        ws[0] = PrevuOracle_.Window(close, reopen, false);
        oracle.addWindows(ws);
    }
}
