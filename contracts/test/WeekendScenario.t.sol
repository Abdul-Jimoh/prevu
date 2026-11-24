// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaseTest} from "./Base.t.sol";
import {PrevuAggregator} from "../src/PrevuAggregator.sol";
import {DemoLendingVault} from "../src/demo/DemoLendingVault.sol";
import {TestToken} from "../src/demo/TestToken.sol";

/// The demo's story, on the real MSTR weekend of 2026-11-13..15 (numbers from estimator/results/backtest.json):
/// the official feed held 109.50 all weekend; it reopened at 103.62 (-5.4%). On Saturday 20:00 ET (24 h before the
/// reopen) Prevu estimated 102.45 with a band of [99.47, 105.94] (rounded to 8 decimals here).
contract WeekendScenarioTest is BaseTest {
    TestToken usdc;
    DemoLendingVault frozenVault; // official feed, staleness bound loose enough to keep lending all weekend
    DemoLendingVault prevuVault; // Prevu lower band; heartbeat-sized bound like any lender on the official feed
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address keeper = makeAddr("keeper");

    uint256 constant LTV = 7_000;
    uint256 constant LIQ = 7_500;

    function setUp() public override {
        super.setUp();
        usdc = new TestToken("Prevu test USDC", "tUSDC", 6, owner);
        PrevuAggregator lower = new PrevuAggregator(oracle, address(stock), PrevuAggregator.Kind.Lower, 2 hours, 0);
        frozenVault = new DemoLendingVault(stock, usdc, feed, LTV, LIQ, 90 hours);
        prevuVault = new DemoLendingVault(stock, usdc, lower, LTV, LIQ, 26 hours);
        vm.startPrank(owner);
        usdc.mint(address(frozenVault), 1_000_000e6);
        usdc.mint(address(prevuVault), 1_000_000e6);
        stock.mint(alice, 100e8);
        stock.mint(bob, 100e8);
        usdc.mint(keeper, 1_000_000e6);
        vm.stopPrank();
    }

    function _maxBorrow(DemoLendingVault v, address who) internal returns (uint256 limit) {
        vm.startPrank(who);
        stock.approve(address(v), 100e8);
        v.deposit(100e8);
        limit = v.borrowLimit(who);
        v.borrow(limit);
        vm.stopPrank();
    }

    function test_frozenFeedOverLendsPrevuDoesNot() public {
        // Saturday 20:00 ET: Prevu has published; the official feed still says 109.50.
        uint64 sat = CLOSE + 24 hours;
        vm.warp(sat);
        _publish(102_45078820, 99_46565344, 105_94249360, sat);

        uint256 frozenLoan = _maxBorrow(frozenVault, alice); // 100 × 109.50 × 70%
        uint256 prevuLoan = _maxBorrow(prevuVault, bob); // 100 × 99.46565344 × 70%
        assertEq(frozenLoan, 7_665e6);
        assertEq(prevuLoan, 6_962_595_740); // 6,962.595740 USDC
        emit log_named_decimal_uint("frozen-feed loan (USDC)", frozenLoan, 6);
        emit log_named_decimal_uint("Prevu loan (USDC)", prevuLoan, 6);

        // Sunday 20:00 ET: the official feed reopens at 103.62.
        vm.warp(REOPEN + 1);
        _replay(REOPEN_PRICE, REOPEN);

        // The frozen-feed loan is now at 7665 / 10362 = 74.0%: below the 75% liquidation LTV, but above the 70% the
        // lender intended, i.e. it lent against value that had already gone.
        uint256 aliceValue = frozenVault.valueOf(100e8, REOPEN_PRICE);
        assertGt(frozenLoan * 10_000, aliceValue * LTV);
        // The Prevu loan stays inside the intended LTV at the reopen price.
        assertLe(prevuLoan * 10_000, prevuVault.valueOf(100e8, REOPEN_PRICE) * LTV);
    }

    /// The other choice lenders have today: a tight staleness bound halts the vault for the whole weekend.
    function test_tightBoundHaltsAllWeekend() public {
        DemoLendingVault strict = new DemoLendingVault(stock, usdc, feed, LTV, LIQ, 2 hours);
        vm.warp(CLOSE + 24 hours);
        vm.startPrank(alice);
        stock.approve(address(strict), 1e8);
        strict.deposit(1e8);
        vm.expectRevert(abi.encodeWithSelector(DemoLendingVault.StalePrice.selector, CLOSE - 3 hours));
        strict.borrow(1e6);
        vm.stopPrank();
    }

    /// Fuzz: a borrow never leaves debt above maxLtv of the collateral at the price the vault read.
    function testFuzz_borrowNeverExceedsLtv(uint256 collateralAmt, uint256 borrowAmt, int256 p) public {
        collateralAmt = bound(collateralAmt, 1, 1e8 * 1e6);
        p = int256(bound(uint256(p), 1, 1e8 * 1e8));
        vm.warp(CLOSE - 1 hours);
        _replay(p, CLOSE - 1 hours);
        vm.prank(owner);
        stock.mint(alice, collateralAmt);
        vm.startPrank(alice);
        stock.approve(address(frozenVault), collateralAmt);
        frozenVault.deposit(collateralAmt);
        borrowAmt = bound(borrowAmt, 0, 1_000_000e6);
        try frozenVault.borrow(borrowAmt) {
            assertLe(frozenVault.debtOf(alice) * 10_000, frozenVault.valueOf(collateralAmt, p) * LTV);
        } catch {}
        vm.stopPrank();
    }

    function test_liquidationAfterDrop() public {
        vm.warp(CLOSE - 2 hours);
        uint256 loan = _maxBorrow(frozenVault, alice);
        // Weekday drop to 95 (an official round): 7665 / 9500 = 80.7% > 75% → liquidatable.
        vm.warp(CLOSE - 1 hours);
        _replay(95e8, CLOSE - 1 hours);
        vm.startPrank(keeper);
        usdc.approve(address(frozenVault), loan);
        frozenVault.liquidate(alice);
        vm.stopPrank();
        assertEq(frozenVault.debtOf(alice), 0);
        // Seized: 7665 × 1.05 / 95 = 84.718... tMSTR.
        assertApproxEqAbs(stock.balanceOf(keeper), 84_71842105, 1);
    }

    // ----- vault edge cases -----

    function test_repayCapsAtDebtAndUnlocksWithdraw() public {
        vm.warp(CLOSE - 2 hours);
        uint256 loan = _maxBorrow(frozenVault, alice);
        vm.startPrank(alice);
        // Any withdrawal at max LTV would breach it.
        vm.expectPartialRevert(DemoLendingVault.ExceedsLtv.selector);
        frozenVault.withdraw(1);
        // Over-repaying only takes what is owed.
        usdc.approve(address(frozenVault), type(uint256).max);
        frozenVault.repay(loan + 1_000e6);
        assertEq(frozenVault.debtOf(alice), 0);
        assertEq(usdc.balanceOf(alice), 0);
        frozenVault.withdraw(100e8);
        assertEq(stock.balanceOf(alice), 100e8);
        vm.stopPrank();
    }

    function test_withdrawKeepsLtv() public {
        vm.warp(CLOSE - 2 hours);
        vm.startPrank(alice);
        stock.approve(address(frozenVault), 100e8);
        frozenVault.deposit(100e8);
        frozenVault.borrow(3_832_500_000); // half the limit: 3,832.5 USDC
        frozenVault.withdraw(50e8); // leaves exactly max LTV
        vm.expectPartialRevert(DemoLendingVault.ExceedsLtv.selector);
        frozenVault.withdraw(1);
        vm.expectRevert(); // more than deposited: arithmetic underflow
        frozenVault.withdraw(51e8);
        vm.stopPrank();
    }

    function test_healthyLoanCannotBeLiquidated() public {
        vm.warp(CLOSE - 2 hours);
        _maxBorrow(frozenVault, alice);
        vm.prank(keeper);
        vm.expectRevert(DemoLendingVault.Healthy.selector);
        frozenVault.liquidate(alice);
    }

    function test_seizureCappedAtCollateral() public {
        vm.warp(CLOSE - 2 hours);
        uint256 loan = _maxBorrow(frozenVault, alice);
        vm.warp(CLOSE - 1 hours);
        _replay(50e8, CLOSE - 1 hours); // debt 7665 > collateral value 5000
        vm.startPrank(keeper);
        usdc.approve(address(frozenVault), loan);
        frozenVault.liquidate(alice);
        vm.stopPrank();
        assertEq(stock.balanceOf(keeper), 100e8);
        assertEq(frozenVault.collateralOf(alice), 0);
    }

    function test_rejectsNonPositivePrice() public {
        vm.warp(CLOSE - 1 hours);
        _replay(0, CLOSE - 1 hours);
        vm.expectRevert(DemoLendingVault.BadPrice.selector);
        frozenVault.price();
    }

    function test_constructorRejectsBadLtvs() public {
        vm.expectRevert(DemoLendingVault.BadParams.selector);
        new DemoLendingVault(stock, usdc, feed, 0, LIQ, 1 hours);
        vm.expectRevert(DemoLendingVault.BadParams.selector);
        new DemoLendingVault(stock, usdc, feed, LIQ, LIQ, 1 hours);
        vm.expectRevert(DemoLendingVault.BadParams.selector);
        new DemoLendingVault(stock, usdc, feed, LTV, 10_000, 1 hours);
    }

    function test_liquidationThresholdIsLiquidationLtv() public {
        vm.warp(CLOSE - 2 hours);
        uint256 loan = _maxBorrow(frozenVault, alice); // 7665 at 109.50
        vm.warp(CLOSE - 1 hours);
        _replay(104e8, CLOSE - 1 hours); // 7665 / 10400 = 73.7%: above max LTV, below liquidation LTV
        vm.prank(keeper);
        vm.expectRevert(DemoLendingVault.Healthy.selector);
        frozenVault.liquidate(alice);
        _replay(102_20000000, CLOSE - 1 hours); // 7665 / 10220 = exactly 75%: still healthy
        vm.prank(keeper);
        vm.expectRevert(DemoLendingVault.Healthy.selector);
        frozenVault.liquidate(alice);
        _replay(102e8, CLOSE - 1 hours); // 7665 / 10200 = 75.1%
        vm.startPrank(keeper);
        usdc.approve(address(frozenVault), loan);
        frozenVault.liquidate(alice);
        vm.stopPrank();
        assertEq(frozenVault.debtOf(alice), 0);
    }

    /// While the market is open the Prevu vault reads the official feed with a heartbeat-sized bound, so it keeps
    /// working through the feed's normal multi-hour quiet spells.
    function test_prevuVaultWorksOnWeekdays() public {
        _addNextWeekend();
        vm.warp(REOPEN);
        _replay(REOPEN_PRICE, REOPEN);
        vm.warp(REOPEN + 20 hours); // Monday, market open; the round is 20 h old, which would trip any short bound
        assertEq(prevuVault.price(), REOPEN_PRICE);
        assertEq(_maxBorrow(prevuVault, bob), prevuVault.valueOf(100e8, REOPEN_PRICE) * LTV / 10_000);
    }

    /// While closed with no fresh estimate the Prevu vault halts instead of using the frozen price.
    function test_prevuVaultHaltsWithoutFreshEstimate() public {
        vm.warp(CLOSE + 1 hours);
        vm.expectRevert(PrevuAggregator.NoFreshEstimate.selector);
        prevuVault.price();
    }
}
