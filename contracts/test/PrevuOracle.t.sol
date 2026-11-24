// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaseTest} from "./Base.t.sol";
import {PrevuOracle} from "../src/PrevuOracle.sol";
import {ReplayAggregator} from "../src/demo/ReplayAggregator.sol";
import {AggregatorV3Interface} from "../src/interfaces/AggregatorV3Interface.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract PrevuOracleTest is BaseTest {
    function test_regime() public view {
        assertEq(uint256(oracle.regimeAt(CLOSE - 1)), uint256(PrevuOracle.Regime.Open));
        assertEq(uint256(oracle.regimeAt(CLOSE)), uint256(PrevuOracle.Regime.Closed));
        assertEq(uint256(oracle.regimeAt(REOPEN - 1)), uint256(PrevuOracle.Regime.Closed));
        assertEq(uint256(oracle.regimeAt(REOPEN)), uint256(PrevuOracle.Regime.Open));
    }

    function test_publishAndRead() public {
        vm.warp(CLOSE + 24 hours);
        _publish(102_45078820, 99_46565344, 105_94249360, CLOSE + 24 hours);
        (PrevuOracle.Estimate memory e, uint80 round, PrevuOracle.Regime r, bool stale) = oracle.latest(address(stock));
        assertEq(round, 1);
        assertEq(e.lower, 99_46565344);
        assertEq(uint256(r), uint256(PrevuOracle.Regime.Closed));
        assertTrue(stale);
    }

    function test_onlyPublisher() public {
        vm.warp(CLOSE + 1 hours);
        vm.expectRevert(PrevuOracle.NotPublisher.selector);
        oracle.publish(address(stock), 100, 99, 101, CLOSE + 1 hours);
    }

    function test_rejectsEstimatesWhileOpen() public {
        vm.warp(CLOSE + 1 hours);
        vm.expectRevert(abi.encodeWithSelector(PrevuOracle.NotClosedAt.selector, CLOSE - 1));
        _publish(100e8, 99e8, 101e8, CLOSE - 1);
    }

    function test_rejectsFutureAndOutOfOrder() public {
        vm.warp(CLOSE + 2 hours);
        vm.expectRevert(abi.encodeWithSelector(PrevuOracle.StaleOrFuture.selector, CLOSE + 3 hours));
        _publish(100e8, 99e8, 101e8, CLOSE + 3 hours);
        _publish(100e8, 99e8, 101e8, CLOSE + 2 hours);
        vm.expectRevert(abi.encodeWithSelector(PrevuOracle.StaleOrFuture.selector, CLOSE + 1 hours));
        _publish(100e8, 99e8, 101e8, CLOSE + 1 hours);
    }

    function test_rejectsBadOrWideBands() public {
        vm.warp(CLOSE + 1 hours);
        vm.expectRevert(PrevuOracle.BadBand.selector);
        _publish(100e8, 101e8, 102e8, CLOSE + 1 hours);
        vm.expectRevert(PrevuOracle.BadBand.selector);
        _publish(100e8, 0, 101e8, CLOSE + 1 hours);
        vm.expectRevert(PrevuOracle.BandTooWide.selector);
        _publish(100e8, 70e8, 121e8, CLOSE + 1 hours);
    }

    function test_noPastWindowsAfterSeeding() public {
        vm.warp(REOPEN + 3 days);
        PrevuOracle.Window[] memory ws = new PrevuOracle.Window[](1);
        ws[0] = PrevuOracle.Window(REOPEN + 1 days, REOPEN + 2 days, false); // after the last window, but past
        vm.prank(owner);
        vm.expectRevert(PrevuOracle.BadWindow.selector);
        oracle.addWindows(ws);
        ws[0] = PrevuOracle.Window(REOPEN + 4 days, REOPEN + 5 days, false);
        vm.prank(owner);
        oracle.addWindows(ws);
        assertEq(oracle.windowCount(), 2);
    }

    function test_windowsAppendOnly() public {
        PrevuOracle.Window[] memory ws = new PrevuOracle.Window[](1);
        ws[0] = PrevuOracle.Window(REOPEN - 1, REOPEN + 1 days, false); // overlaps the existing window
        vm.prank(owner);
        vm.expectRevert(PrevuOracle.BadWindow.selector);
        oracle.addWindows(ws);
        ws[0] = PrevuOracle.Window(REOPEN + 5 days, REOPEN + 5 days, false); // empty
        vm.prank(owner);
        vm.expectRevert(PrevuOracle.BadWindow.selector);
        oracle.addWindows(ws);
    }

    function test_officialStaleAfterHeartbeat() public {
        vm.warp(REOPEN + 1);
        _replay(REOPEN_PRICE, REOPEN);
        assertFalse(oracle.officialFeedStale(address(stock)));
        vm.warp(REOPEN + 27 hours);
        assertTrue(oracle.officialFeedStale(address(stock)));
    }

    /// Fuzz: the on-chain binary search agrees with a linear scan over many random windows.
    function testFuzz_regimeMatchesLinearScan(uint64 seed, uint256 t) public {
        PrevuOracle fresh = new PrevuOracle(address(this), publisher);
        PrevuOracle.Window[] memory ws = new PrevuOracle.Window[](20);
        uint64 cursor = 1_000_000;
        for (uint256 i; i < 20; i++) {
            uint64 gap = uint64(uint256(keccak256(abi.encode(seed, i))) % 7 days);
            uint64 len = 1 + uint64(uint256(keccak256(abi.encode(seed, i, 1))) % 3 days);
            ws[i] = PrevuOracle.Window(cursor + gap, cursor + gap + len, i % 5 == 0);
            cursor = cursor + gap + len;
        }
        fresh.addWindows(ws);
        t = bound(t, 0, cursor + 7 days);
        PrevuOracle.Regime expected = PrevuOracle.Regime.Open;
        for (uint256 i; i < 20; i++) {
            if (t >= ws[i].close && t < ws[i].reopen) {
                expected = ws[i].holiday ? PrevuOracle.Regime.Holiday : PrevuOracle.Regime.Closed;
            }
        }
        assertEq(uint256(fresh.regimeAt(t)), uint256(expected));
    }

    /// Fuzz: any accepted publish keeps 0 < lower <= fair <= upper and a band within MAX_BAND_BPS.
    function testFuzz_publishedBandsAreOrdered(int256 fair, int256 lower, int256 upper) public {
        vm.warp(CLOSE + 1 hours);
        vm.prank(publisher);
        try oracle.publish(address(stock), fair, lower, upper, CLOSE + 1 hours) {
            (PrevuOracle.Estimate memory e,,,) = oracle.latest(address(stock));
            assertGt(e.lower, 0);
            assertLe(e.lower, e.fair);
            assertLe(e.fair, e.upper);
            assertLe(uint256(e.upper - e.lower) * 10_000, uint256(e.fair) * oracle.MAX_BAND_BPS());
        } catch {}
    }

    // ----- admin and reads -----

    function test_setPublisherOwnerOnly() public {
        address next = makeAddr("next");
        vm.expectPartialRevert(Ownable.OwnableUnauthorizedAccount.selector);
        oracle.setPublisher(next);
        vm.prank(owner);
        oracle.setPublisher(next);
        assertEq(oracle.publisher(), next);
        vm.warp(CLOSE + 1 hours);
        vm.expectRevert(PrevuOracle.NotPublisher.selector);
        _publish(100, 99, 101, CLOSE + 1 hours); // the old publisher is out
    }

    function test_addAssetRejectsDuplicatesAndZero() public {
        vm.startPrank(owner);
        vm.expectRevert(PrevuOracle.AssetExists.selector);
        oracle.addAsset(address(stock), feed);
        vm.expectRevert(PrevuOracle.UnknownAsset.selector);
        oracle.addAsset(makeAddr("t2"), AggregatorV3Interface(address(0)));
        vm.expectRevert(PrevuOracle.UnknownAsset.selector);
        oracle.addAsset(address(0), feed);
        vm.stopPrank();
    }

    function test_unknownAssetAndMissingRounds() public {
        address nobody = makeAddr("nobody");
        vm.warp(CLOSE + 1 hours);
        vm.prank(publisher);
        vm.expectRevert(PrevuOracle.UnknownAsset.selector);
        oracle.publish(nobody, 100, 99, 101, CLOSE + 1 hours);
        vm.expectRevert(PrevuOracle.UnknownAsset.selector);
        oracle.officialFeedStale(nobody);
        vm.expectRevert(PrevuOracle.NoRound.selector);
        oracle.latest(address(stock));
        vm.expectRevert(PrevuOracle.NoRound.selector);
        oracle.estimate(address(stock), 1);
    }

    function test_windowListingAndHolidayRegime() public {
        PrevuOracle.Window[] memory ws = new PrevuOracle.Window[](1);
        ws[0] = PrevuOracle.Window(REOPEN + 4 days, REOPEN + 5 days, true);
        vm.prank(owner);
        oracle.addWindows(ws);
        assertEq(oracle.windowCount(), 2);
        PrevuOracle.Window memory w = oracle.windowByIndex(1);
        assertEq(w.close, REOPEN + 4 days);
        assertTrue(w.holiday);
        assertEq(uint256(oracle.regimeAt(REOPEN + 4 days + 1)), uint256(PrevuOracle.Regime.Holiday));
        assertEq(uint256(oracle.regimeAt(REOPEN + 1 days)), uint256(PrevuOracle.Regime.Open));
    }

    // ----- replay stand-in feed -----

    function test_replayRejectsFutureAndBackwardsRounds() public {
        int256[] memory a = new int256[](1);
        uint64[] memory t = new uint64[](1);
        (a[0], t[0]) = (1, uint64(block.timestamp + 1));
        vm.startPrank(owner);
        vm.expectRevert(ReplayAggregator.OutOfOrder.selector);
        feed.push(a, t);
        t[0] = CLOSE - 4 hours; // before the round replayed in setUp
        vm.expectRevert(ReplayAggregator.OutOfOrder.selector);
        feed.push(a, t);
        vm.stopPrank();
        vm.expectPartialRevert(Ownable.OwnableUnauthorizedAccount.selector);
        feed.push(a, t);
    }

    function test_replayRounds() public view {
        (uint80 id, int256 answer,, uint256 at,) = feed.getRoundData(1);
        assertEq(id, 1);
        assertEq(answer, FRIDAY);
        assertEq(at, CLOSE - 3 hours);
        assertEq(feed.version(), 1);
    }

    function test_replayMissingRound() public {
        vm.expectRevert(ReplayAggregator.NoRound.selector);
        feed.getRoundData(2);
    }
}
