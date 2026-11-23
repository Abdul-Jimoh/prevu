// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {AggregatorV3Interface} from "../interfaces/AggregatorV3Interface.sol";

/// @title DemoLendingVault
/// @notice A minimal over-collateralised loan market for the demo: deposit a stock token, borrow a stablecoin up to
///         `maxLtvBps` of the collateral's value, get liquidated above `liquidationLtvBps`. The price source is any
///         Chainlink-style feed, so the same vault can run on the official feed or on a PrevuAggregator.
/// @dev Demo only (testnet): no interest, one collateral, one debt asset, a fixed liquidation bonus.
contract DemoLendingVault {
    using SafeERC20 for IERC20;

    IERC20 public immutable collateral;
    IERC20 public immutable debt;
    AggregatorV3Interface public immutable priceFeed;
    uint256 public immutable maxLtvBps;
    uint256 public immutable liquidationLtvBps;
    uint256 public immutable maxPriceAge;
    uint256 public constant LIQUIDATION_BONUS_BPS = 500;

    uint8 internal immutable _colDecimals;
    uint8 internal immutable _debtDecimals;
    uint8 internal immutable _priceDecimals;

    mapping(address => uint256) public collateralOf;
    mapping(address => uint256) public debtOf;

    event Deposited(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);
    event Borrowed(address indexed user, uint256 amount, int256 price);
    event Repaid(address indexed user, uint256 amount);
    event Liquidated(address indexed user, address indexed liquidator, uint256 repaid, uint256 seized, int256 price);

    error StalePrice(uint256 updatedAt);
    error BadPrice();
    error ExceedsLtv(uint256 debtAfter, uint256 limit);
    error Healthy();
    error BadParams();

    constructor(
        IERC20 collateral_,
        IERC20 debt_,
        AggregatorV3Interface priceFeed_,
        uint256 maxLtvBps_,
        uint256 liquidationLtvBps_,
        uint256 maxPriceAge_
    ) {
        if (maxLtvBps_ == 0 || maxLtvBps_ >= liquidationLtvBps_ || liquidationLtvBps_ >= 10_000) {
            revert BadParams();
        }
        collateral = collateral_;
        debt = debt_;
        priceFeed = priceFeed_;
        maxLtvBps = maxLtvBps_;
        liquidationLtvBps = liquidationLtvBps_;
        maxPriceAge = maxPriceAge_;
        _colDecimals = IERC20Metadata(address(collateral_)).decimals();
        _debtDecimals = IERC20Metadata(address(debt_)).decimals();
        _priceDecimals = priceFeed_.decimals();
    }

    /// @notice The feed price, rejecting non-positive or stale answers.
    function price() public view returns (int256 p) {
        (, int256 answer,, uint256 updatedAt,) = priceFeed.latestRoundData();
        if (answer <= 0) revert BadPrice();
        if (block.timestamp - updatedAt > maxPriceAge) revert StalePrice(updatedAt);
        return answer;
    }

    /// @notice Value of `amount` collateral in debt-token units at price `p`.
    function valueOf(uint256 amount, int256 p) public view returns (uint256) {
        return Math.mulDiv(amount * uint256(p), 10 ** _debtDecimals, 10 ** (uint256(_colDecimals) + _priceDecimals));
    }

    /// @notice The most `user` may owe at the current price.
    function borrowLimit(address user) public view returns (uint256) {
        return valueOf(collateralOf[user], price()) * maxLtvBps / 10_000;
    }

    function deposit(uint256 amount) external {
        collateralOf[msg.sender] += amount;
        collateral.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(msg.sender, amount);
    }

    function borrow(uint256 amount) external {
        int256 p = price();
        uint256 limit = valueOf(collateralOf[msg.sender], p) * maxLtvBps / 10_000;
        uint256 after_ = debtOf[msg.sender] + amount;
        if (after_ > limit) revert ExceedsLtv(after_, limit);
        debtOf[msg.sender] = after_;
        debt.safeTransfer(msg.sender, amount);
        emit Borrowed(msg.sender, amount, p);
    }

    function repay(uint256 amount) external {
        uint256 owed = debtOf[msg.sender];
        if (amount > owed) amount = owed;
        debtOf[msg.sender] = owed - amount;
        debt.safeTransferFrom(msg.sender, address(this), amount);
        emit Repaid(msg.sender, amount);
    }

    function withdraw(uint256 amount) external {
        uint256 left = collateralOf[msg.sender] - amount; // reverts on underflow
        if (debtOf[msg.sender] > 0) {
            uint256 limit = valueOf(left, price()) * maxLtvBps / 10_000;
            if (debtOf[msg.sender] > limit) revert ExceedsLtv(debtOf[msg.sender], limit);
        }
        collateralOf[msg.sender] = left;
        collateral.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    /// @notice Repays all of `user`'s debt and seizes collateral worth the debt plus the bonus, when the loan is
    ///         above the liquidation LTV.
    function liquidate(address user) external {
        int256 p = price();
        uint256 owed = debtOf[user];
        uint256 colValue = valueOf(collateralOf[user], p);
        if (owed * 10_000 <= colValue * liquidationLtvBps) revert Healthy();
        uint256 seize = Math.mulDiv(
            owed * (10_000 + LIQUIDATION_BONUS_BPS) / 10_000,
            10 ** (uint256(_colDecimals) + _priceDecimals),
            uint256(p) * 10 ** _debtDecimals
        );
        if (seize > collateralOf[user]) seize = collateralOf[user];
        debtOf[user] = 0;
        collateralOf[user] -= seize;
        debt.safeTransferFrom(msg.sender, address(this), owed);
        collateral.safeTransfer(msg.sender, seize);
        emit Liquidated(user, msg.sender, owed, seize, p);
    }
}
