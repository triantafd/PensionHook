// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {AggregatorV3Interface} from "./interfaces/AggregatorV3Interface.sol";
import {IClock} from "./interfaces/IClock.sol";
import {YearLib} from "./libraries/YearLib.sol";
import {GlidePath} from "./GlidePath.sol";
import {IFundRouter} from "./interfaces/IFundRouter.sol";

/// @title PensionVault
/// @notice Target-date pension fund. Each vintage (retirement year, chosen freely by the member) is a
/// separate sub-fund with its own holdings and shares. A member's shares are split into
/// "contribution" shares (always 100% theirs) and "cashback" shares (vest over `vestingYears`).
/// Withdrawals are allowed at any time, paid in kind (ETF tokens + USDC); before the target year a
/// penalty applies. The penalty and any unvested cashback stay in the vintage, so they raise the
/// value of the remaining members' shares (US11, US12, FR8, FR9).
contract PensionVault is Ownable, ReentrancyGuardTransient {
    using Math for uint256;

    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_PENALTY_BPS = 2_000; // bound for the admin setting
    uint256 public constant YEAR = 365 days;

    struct Position {
        uint256 contributionShares;
        uint256 cashbackShares;
        uint256 contributedValue; // USD (1e18) at deposit time, reduced pro rata on withdrawal
        uint256 cashbackValue; // USD (1e18) at deposit time, reduced pro rata on withdrawal
    }

    struct Asset {
        AggregatorV3Interface feed; // USD price, Chainlink-style
        uint8 decimals;
        bool listed;
    }

    struct WithdrawPreview {
        uint256 contributionSharesBurned;
        uint256 cashbackSharesBurned;
        uint256 vestedBps;
        uint256 grossValue; // value of contribution + vested cashback being withdrawn
        uint256 penaltyValue; // stays in the vintage
        uint256 forfeitedValue; // unvested cashback, stays in the vintage
        uint256 payoutValue; // grossValue - penaltyValue
        uint256 payoutShares;
    }

    IClock public immutable clock;
    address public hook;

    uint256 public penaltyBps = 1_000; // 10% before the target year
    uint256 public vestingYears = 5; // cashback vests 20% per year of membership

    Currency[] internal _assets;
    mapping(Currency => Asset) public assetInfo;

    mapping(uint16 vintage => uint256) public totalShares;
    mapping(uint16 vintage => mapping(Currency => uint256)) public holdings;
    mapping(address user => mapping(uint16 vintage => Position)) internal _positions;
    mapping(address user => uint256) public memberSince; // clock time of the first deposit
    mapping(address user => uint16[]) internal _vintagesOf;

    // Fund manager (agent): rebalances a vintage toward its glide-path target, within on-chain bounds.
    uint32 public constant MAX_COOLDOWN = 30 days;
    uint16 public constant MAX_REBALANCE_SLIPPAGE_BPS = 500; // bound for the admin setting
    GlidePath public glidePath;
    IFundRouter public router;
    Currency public usdc;
    Currency public spy;
    Currency public qqq;
    address public manager; // zero = no fund manager
    bool public managerPaused;
    uint32 public rebalanceCooldown = 1 days; // per vintage, real time (not the demo clock)
    uint16 public rebalanceSlippageBps = 100; // 1% vs the oracle, same guard as the hook
    mapping(uint16 vintage => uint256) public lastRebalance;

    event HookSet(address hook);
    event AssetListed(Currency indexed currency, address feed, uint8 decimals);
    event ParamsUpdated(uint256 penaltyBps, uint256 vestingYears);
    event Deposited(
        address indexed user,
        uint16 indexed vintage,
        uint256 value,
        uint256 contributionShares,
        uint256 cashbackShares,
        uint256 contributionValue,
        uint256 cashbackValue
    );
    event Withdrawn(address indexed user, uint256 gross, uint256 penalty, uint256 forfeited);
    event WithdrawnDetail(
        address indexed user, uint16 indexed vintage, uint256 sharesBurned, uint256 payoutShares, uint256 vestedBps
    );

    event FundManagerConfigured(address glidePath, address router, Currency usdc, Currency spy, Currency qqq);
    event ManagerSet(address manager);
    event ManagerPaused(bool paused);
    event RebalanceParamsSet(uint32 cooldown, uint16 slippageBps);
    event Rebalanced(
        uint16 indexed vintage,
        Currency indexed sell,
        Currency indexed buy,
        uint256 amountIn,
        uint256 amountOut,
        uint256 equityBpsBefore,
        uint256 equityBpsAfter,
        string reason
    );

    error OnlyHook();
    error HookAlreadySet();
    error AssetNotListed();
    error InvalidParams();
    error InvalidPrice();
    error NothingToWithdraw();
    error OnlyManager();
    error ManagerIsPaused();
    error CooldownActive(uint256 nextAllowed);
    error NotOverweight();
    error NotUnderweight();
    error ExceedsDrift(uint256 value, uint256 maxValue);
    error SlippageExceeded(uint256 out, uint256 minOut);

    modifier onlyHook() {
        if (msg.sender != hook) revert OnlyHook();
        _;
    }

    constructor(IClock clock_, address owner_) Ownable(owner_) {
        clock = clock_;
    }

    receive() external payable {}

    // ---------------------------------------------------------------- admin (bounded)

    /// @notice One-time wiring: the hook address depends on the vault, so it is set after deployment.
    function setHook(address hook_) external onlyOwner {
        if (hook != address(0)) revert HookAlreadySet();
        hook = hook_;
        emit HookSet(hook_);
    }

    function listAsset(Currency currency, AggregatorV3Interface feed) external onlyOwner {
        if (address(feed) == address(0)) revert InvalidParams();
        Asset storage a = assetInfo[currency];
        if (!a.listed) _assets.push(currency);
        a.feed = feed;
        a.decimals = currency.isAddressZero() ? 18 : IERC20Metadata(Currency.unwrap(currency)).decimals();
        a.listed = true;
        emit AssetListed(currency, address(feed), a.decimals);
    }

    function setParams(uint256 penaltyBps_, uint256 vestingYears_) external onlyOwner {
        if (penaltyBps_ > MAX_PENALTY_BPS || vestingYears_ == 0 || vestingYears_ > 10) revert InvalidParams();
        (penaltyBps, vestingYears) = (penaltyBps_, vestingYears_);
        emit ParamsUpdated(penaltyBps_, vestingYears_);
    }

    /// @notice Wiring for the fund manager: where target weights come from and how swaps are routed.
    function setFundManagerConfig(
        GlidePath glidePath_,
        IFundRouter router_,
        Currency usdc_,
        Currency spy_,
        Currency qqq_
    ) external onlyOwner {
        if (!assetInfo[usdc_].listed || !assetInfo[spy_].listed || !assetInfo[qqq_].listed) {
            revert AssetNotListed();
        }
        if (address(glidePath_) == address(0) || address(router_) == address(0)) revert InvalidParams();
        (glidePath, router, usdc, spy, qqq) = (glidePath_, router_, usdc_, spy_, qqq_);
        emit FundManagerConfigured(address(glidePath_), address(router_), usdc_, spy_, qqq_);
    }

    /// @notice The agent allowed to call `rebalance` (zero = none).
    function setManager(address manager_) external onlyOwner {
        manager = manager_;
        emit ManagerSet(manager_);
    }

    function setManagerPaused(bool paused) external onlyOwner {
        managerPaused = paused;
        emit ManagerPaused(paused);
    }

    function setRebalanceParams(uint32 cooldown, uint16 slippageBps) external onlyOwner {
        if (cooldown > MAX_COOLDOWN || slippageBps > MAX_REBALANCE_SLIPPAGE_BPS) revert InvalidParams();
        (rebalanceCooldown, rebalanceSlippageBps) = (cooldown, slippageBps);
        emit RebalanceParamsSet(cooldown, slippageBps);
    }

    // ---------------------------------------------------------------- prices

    function isAsset(Currency currency) external view returns (bool) {
        return assetInfo[currency].listed;
    }

    function assets() external view returns (Currency[] memory) {
        return _assets;
    }

    /// @notice USD value (1e18) of `amount` of `currency`.
    function valueOf(Currency currency, uint256 amount) public view returns (uint256) {
        Asset memory a = assetInfo[currency];
        if (!a.listed) revert AssetNotListed();
        return amount.mulDiv(_price(a.feed) * 1e10, 10 ** a.decimals);
    }

    /// @notice Amount of `currency` worth `value` USD (1e18).
    function amountForValue(Currency currency, uint256 value) public view returns (uint256) {
        Asset memory a = assetInfo[currency];
        if (!a.listed) revert AssetNotListed();
        return value.mulDiv(10 ** a.decimals, _price(a.feed) * 1e10);
    }

    function _price(AggregatorV3Interface feed) internal view returns (uint256) {
        (, int256 answer,,,) = feed.latestRoundData();
        if (answer <= 0) revert InvalidPrice();
        // Normalise to 8 decimals (all Chainlink USD feeds and our mocks use 8).
        uint8 d = feed.decimals();
        if (d == 8) return uint256(answer);
        return d > 8 ? uint256(answer) / 10 ** (d - 8) : uint256(answer) * 10 ** (8 - d);
    }

    /// @notice Total USD value (1e18) of a vintage.
    function vintageValue(uint16 vintage) public view returns (uint256 value) {
        uint256 n = _assets.length;
        for (uint256 i; i < n; ++i) {
            uint256 bal = holdings[vintage][_assets[i]];
            if (bal != 0) value += valueOf(_assets[i], bal);
        }
    }

    // ---------------------------------------------------------------- deposits (hook only)

    /// @notice Records assets the hook has already sent to this contract (via PoolManager.take).
    /// The deposit's value is split between contribution and cashback shares in proportion to the
    /// raw amounts taken from the swap (`contributionWeight`, `cashbackWeight`).
    function deposit(
        address user,
        uint16 vintage,
        Currency[] memory currencies,
        uint256[] memory amounts,
        uint256 contributionWeight,
        uint256 cashbackWeight
    ) external onlyHook returns (uint256 value) {
        uint256 navBefore = vintageValue(vintage);
        value = _addHoldings(vintage, currencies, amounts);
        if (value == 0) return 0;

        uint256 supply = totalShares[vintage];
        // First deposit (or a vintage emptied by withdrawals) mints 1 share per USD (1e18).
        uint256 shares = (supply == 0 || navBefore == 0) ? value : value.mulDiv(supply, navBefore);
        totalShares[vintage] = supply + shares;

        if (!_hasVintage(user, vintage)) _vintagesOf[user].push(vintage);
        if (memberSince[user] == 0) memberSince[user] = clock.time();
        _credit(user, vintage, value, shares, cashbackWeight, contributionWeight + cashbackWeight);
    }

    /// @dev Splits a deposit between contribution and cashback shares by the raw weights.
    function _credit(address user, uint16 vintage, uint256 value, uint256 shares, uint256 cbWeight, uint256 weight)
        internal
    {
        uint256 cbShares = weight == 0 ? 0 : shares.mulDiv(cbWeight, weight);
        uint256 cbValue = weight == 0 ? 0 : value.mulDiv(cbWeight, weight);
        Position storage p = _positions[user][vintage];
        p.contributionShares += shares - cbShares;
        p.cashbackShares += cbShares;
        p.contributedValue += value - cbValue;
        p.cashbackValue += cbValue;
        emit Deposited(user, vintage, value, shares - cbShares, cbShares, value - cbValue, cbValue);
    }

    function _addHoldings(uint16 vintage, Currency[] memory currencies, uint256[] memory amounts)
        internal
        returns (uint256 value)
    {
        for (uint256 i; i < currencies.length; ++i) {
            if (amounts[i] == 0) continue;
            if (!assetInfo[currencies[i]].listed) revert AssetNotListed();
            holdings[vintage][currencies[i]] += amounts[i];
            value += valueOf(currencies[i], amounts[i]);
        }
    }

    // ---------------------------------------------------------------- withdrawals

    /// @notice Share of cashback that has vested for `user` (bps). 100% at/after the target year.
    function vestedBps(address user, uint16 vintage) public view returns (uint256) {
        uint256 nowTs = clock.time();
        if (nowTs >= YearLib.yearStart(vintage)) return BPS;
        uint256 since = memberSince[user];
        if (since == 0 || nowTs <= since) return 0;
        uint256 yearsIn = (nowTs - since) / YEAR;
        return Math.min(BPS, yearsIn * BPS / vestingYears);
    }

    function isBeforeTarget(uint16 vintage) public view returns (bool) {
        return clock.time() < YearLib.yearStart(vintage);
    }

    /// @notice What withdrawing `bps` of a position would give (penalty preview, US11 / FR12).
    function previewWithdraw(address user, uint16 vintage, uint256 bps) public view returns (WithdrawPreview memory w) {
        if (bps == 0 || bps > BPS) revert InvalidParams();
        Position memory p = _positions[user][vintage];
        uint256 supply = totalShares[vintage];
        if (supply == 0) return w;
        uint256 nav = vintageValue(vintage);

        w.contributionSharesBurned = p.contributionShares * bps / BPS;
        w.cashbackSharesBurned = p.cashbackShares * bps / BPS;
        w.vestedBps = vestedBps(user, vintage);
        uint256 vestedCb = w.cashbackSharesBurned * w.vestedBps / BPS;
        uint256 grossShares = w.contributionSharesBurned + vestedCb;
        uint256 penaltyShares = isBeforeTarget(vintage) ? grossShares * penaltyBps / BPS : 0;
        w.payoutShares = grossShares - penaltyShares;

        w.grossValue = nav.mulDiv(grossShares, supply);
        w.penaltyValue = nav.mulDiv(penaltyShares, supply);
        w.forfeitedValue = nav.mulDiv(w.cashbackSharesBurned - vestedCb, supply);
        w.payoutValue = w.grossValue - w.penaltyValue;
    }

    /// @notice Withdraw `bps` (1..10,000) of your position in `vintage`, paid in kind to `to`.
    /// Contribution shares are always yours; of the cashback shares only the vested part is paid and
    /// the rest is forfeited. Before the target year `penaltyBps` of the payout stays in the vintage.
    function withdraw(uint16 vintage, uint256 bps, address to)
        external
        nonReentrant
        returns (Currency[] memory currencies, uint256[] memory amounts)
    {
        WithdrawPreview memory w = previewWithdraw(msg.sender, vintage, bps);
        uint256 burned = w.contributionSharesBurned + w.cashbackSharesBurned;
        if (burned == 0) revert NothingToWithdraw();

        uint256 supply = totalShares[vintage];
        _reducePosition(_positions[msg.sender][vintage], w);
        totalShares[vintage] = supply - burned;
        (currencies, amounts) = _takeHoldings(vintage, w.payoutShares, supply);

        emit Withdrawn(msg.sender, w.grossValue, w.penaltyValue, w.forfeitedValue);
        emit WithdrawnDetail(msg.sender, vintage, burned, w.payoutShares, w.vestedBps);

        for (uint256 i; i < currencies.length; ++i) {
            if (amounts[i] != 0) currencies[i].transfer(to, amounts[i]);
        }
    }

    /// @dev Burns shares and reduces the cost basis in the same proportion.
    function _reducePosition(Position storage p, WithdrawPreview memory w) internal {
        if (w.contributionSharesBurned != 0) {
            p.contributedValue -= p.contributedValue.mulDiv(w.contributionSharesBurned, p.contributionShares);
            p.contributionShares -= w.contributionSharesBurned;
        }
        if (w.cashbackSharesBurned != 0) {
            p.cashbackValue -= p.cashbackValue.mulDiv(w.cashbackSharesBurned, p.cashbackShares);
            p.cashbackShares -= w.cashbackSharesBurned;
        }
    }

    /// @dev Removes `shares / supply` of every holding of the vintage (rounded down, in favour of the fund).
    function _takeHoldings(uint16 vintage, uint256 shares, uint256 supply)
        internal
        returns (Currency[] memory currencies, uint256[] memory amounts)
    {
        uint256 n = _assets.length;
        currencies = new Currency[](n);
        amounts = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            Currency c = _assets[i];
            uint256 out = holdings[vintage][c].mulDiv(shares, supply);
            currencies[i] = c;
            amounts[i] = out;
            if (out != 0) holdings[vintage][c] -= out;
        }
    }

    // ---------------------------------------------------------------- fund manager

    /// @notice Target weight (bps) of `currency` in `vintage` now: mSPY / mQQQ / USDC from the glide path,
    /// every other asset (EURC, ETH kept as cash by the hook) 0.
    function targetBps(uint16 vintage, Currency currency) public view returns (uint256) {
        (uint256 spyBps, uint256 qqqBps, uint256 cashBps) = glidePath.targetMix(vintage, clock.time());
        if (currency == spy) return spyBps;
        if (currency == qqq) return qqqBps;
        if (currency == usdc) return cashBps;
        return 0;
    }

    /// @notice Every asset of a vintage with its USD value (1e18) and target weight, for the agent and the site.
    function allocation(uint16 vintage)
        external
        view
        returns (Currency[] memory currencies, uint256[] memory values, uint256[] memory targets, uint256 nav)
    {
        uint256 n = _assets.length;
        currencies = _assets;
        values = new uint256[](n);
        targets = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            uint256 bal = holdings[vintage][_assets[i]];
            values[i] = bal == 0 ? 0 : valueOf(_assets[i], bal);
            targets[i] = targetBps(vintage, _assets[i]);
            nav += values[i];
        }
    }

    /// @notice Equity share (mSPY + mQQQ) of a vintage in bps; 0 for an empty vintage.
    function equityBps(uint16 vintage) public view returns (uint256) {
        uint256 nav = vintageValue(vintage);
        if (nav == 0) return 0;
        return (valueOf(spy, holdings[vintage][spy]) + valueOf(qqq, holdings[vintage][qqq])) * BPS / nav;
    }

    /// @notice Sells `amountIn` of an overweight asset and buys an underweight one for `vintage`.
    /// Bounds enforced here, whatever the agent does: only the manager, not paused, one rebalance per
    /// vintage per cooldown; only overweight → underweight and at most the smaller of the seller's excess
    /// and the buyer's shortfall (so a rebalance can never move a fund away from its target); output at
    /// least the oracle value minus `rebalanceSlippageBps`. Members' shares are untouched: only the mix
    /// of the vintage's holdings changes (NAV moves by the swap cost only).
    function rebalance(uint16 vintage, Currency sell, Currency buy, uint256 amountIn, string calldata reason)
        external
        nonReentrant
        returns (uint256 amountOut)
    {
        if (msg.sender != manager) revert OnlyManager();
        if (managerPaused) revert ManagerIsPaused();
        if (lastRebalance[vintage] != 0 && block.timestamp < lastRebalance[vintage] + rebalanceCooldown) {
            revert CooldownActive(lastRebalance[vintage] + rebalanceCooldown);
        }
        if (sell == buy || !assetInfo[sell].listed || !assetInfo[buy].listed) revert InvalidParams();
        if (amountIn == 0 || amountIn > holdings[vintage][sell]) revert InvalidParams();

        uint256 equityBefore = equityBps(vintage);
        uint256 minOut =
            amountForValue(buy, _checkDrift(vintage, sell, buy, amountIn)) * (BPS - rebalanceSlippageBps) / BPS;

        holdings[vintage][sell] -= amountIn;
        lastRebalance[vintage] = block.timestamp;
        amountOut = _routerSwap(sell, buy, amountIn);
        if (amountOut < minOut) revert SlippageExceeded(amountOut, minOut);
        holdings[vintage][buy] += amountOut;

        _emitRebalanced(vintage, sell, buy, amountIn, amountOut, equityBefore, reason);
    }

    function _emitRebalanced(
        uint16 vintage,
        Currency sell,
        Currency buy,
        uint256 amountIn,
        uint256 amountOut,
        uint256 equityBefore,
        string memory reason
    ) internal {
        emit Rebalanced(vintage, sell, buy, amountIn, amountOut, equityBefore, equityBps(vintage), reason);
    }

    /// @dev Sends `sell` to the router, which swaps and sends `buy` back in the same call. The output is
    /// measured from the vault's own balance, not taken from the router's return value.
    function _routerSwap(Currency sell, Currency buy, uint256 amountIn) internal returns (uint256) {
        uint256 balBefore = buy.balanceOfSelf();
        if (sell.isAddressZero()) {
            router.swap{value: amountIn}(sell, buy, amountIn);
        } else {
            sell.transfer(address(router), amountIn);
            router.swap(sell, buy, amountIn);
        }
        return buy.balanceOfSelf() - balBefore;
    }

    /// @dev Overweight → underweight only, and no further than the smaller gap. Returns the oracle value sold.
    function _checkDrift(uint16 vintage, Currency sell, Currency buy, uint256 amountIn)
        internal
        view
        returns (uint256 valueIn)
    {
        uint256 nav = vintageValue(vintage);
        uint256 sellValue = valueOf(sell, holdings[vintage][sell]);
        uint256 buyValue = valueOf(buy, holdings[vintage][buy]);
        uint256 sellTarget = nav * targetBps(vintage, sell) / BPS;
        uint256 buyTarget = nav * targetBps(vintage, buy) / BPS;
        if (sellValue <= sellTarget) revert NotOverweight();
        if (buyValue >= buyTarget) revert NotUnderweight();
        uint256 maxValue = Math.min(sellValue - sellTarget, buyTarget - buyValue);
        valueIn = valueOf(sell, amountIn);
        if (valueIn > maxValue) revert ExceedsDrift(valueIn, maxValue);
    }

    // ---------------------------------------------------------------- views for the dashboard

    function positionOf(address user, uint16 vintage) external view returns (Position memory) {
        return _positions[user][vintage];
    }

    function vintagesOf(address user) external view returns (uint16[] memory) {
        return _vintagesOf[user];
    }

    /// @notice Current value split for the dashboard (FR12): from contributions, from cashback,
    /// returns (current value - cost basis, may be negative), and how much cashback has vested.
    function breakdown(address user, uint16 vintage)
        external
        view
        returns (
            uint256 value,
            uint256 contributed,
            uint256 cashback,
            int256 returns_,
            uint256 cashbackVestedValue,
            uint256 vested
        )
    {
        Position memory p = _positions[user][vintage];
        uint256 supply = totalShares[vintage];
        uint256 nav = vintageValue(vintage);
        uint256 cbValueNow;
        if (supply != 0) {
            value = nav.mulDiv(p.contributionShares + p.cashbackShares, supply);
            cbValueNow = nav.mulDiv(p.cashbackShares, supply);
        }
        contributed = p.contributedValue;
        cashback = p.cashbackValue;
        returns_ = int256(value) - int256(contributed + cashback);
        vested = vestedBps(user, vintage);
        cashbackVestedValue = cbValueNow * vested / BPS;
    }

    function _hasVintage(address user, uint16 vintage) internal view returns (bool) {
        uint16[] storage v = _vintagesOf[user];
        for (uint256 i; i < v.length; ++i) {
            if (v[i] == vintage) return true;
        }
        return false;
    }
}
