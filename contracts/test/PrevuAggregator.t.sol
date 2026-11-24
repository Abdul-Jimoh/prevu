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
        lower = new PrevuAggregator(oracle, address(stock), PrevuAggregator.Kind.Lower, 2 hours);
        fair = new PrevuAggregator(oracle, address(stock), PrevuAggregator.Kind.Fair, 2 hours);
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
        vm.warp(CLOSE + 47 hours);
        _publish(102e8, 99e8, 105e8, CLOSE + 47 hours);
        vm.warp(REOPEN + 1);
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
        if (readAt < REOPEN && !fresh) vm.expectRevert(PrevuAggregator.NoFreshEstimate.selector);
        (, int256 a,, uint256 at,) = lower.latestRoundData();
        if (fresh) {
            assertEq(a, 99e8);
            assertEq(at, publishAt);
        } else if (readAt >= REOPEN) {
            assertEq(a, FRIDAY); // open again: official passthrough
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
        new PrevuAggregator(oracle, makeAddr("unknown"), PrevuAggregator.Kind.Lower, 2 hours);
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
