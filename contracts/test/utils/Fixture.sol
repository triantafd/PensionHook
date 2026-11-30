// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {PensionHook} from "../../src/PensionHook.sol";
import {PensionVault} from "../../src/PensionVault.sol";
import {GlidePath} from "../../src/GlidePath.sol";
import {DemoClock} from "../../src/DemoClock.sol";
import {MemberRegistry} from "../../src/MemberRegistry.sol";
import {MockToken} from "../../src/mocks/MockToken.sol";
import {MockPriceFeed} from "../../src/mocks/MockPriceFeed.sol";

/// @notice Full local deployment: v4 PoolManager + routers, mock assets and feeds, clock, glide path,
/// vault, hook, two hooked pools (EURC/USDC 0.05%, ETH/USDC 0.30%) and two ETF pools (USDC/mSPY, USDC/mQQQ).
abstract contract Fixture is Test, Deployers {
    uint256 internal constant NOW = 1_796_040_000; // 30 Nov 2026 12:00 UTC
    uint16 internal constant VINTAGE = 2071; // Maria, 20 in 2026, turns 65 in 2071

    MockToken internal mUSDC;
    MockToken internal mEURC;
    MockToken internal mSPY;
    MockToken internal mQQQ;
    MockPriceFeed internal usdcFeed;
    MockPriceFeed internal eurcFeed;
    MockPriceFeed internal spyFeed;
    MockPriceFeed internal qqqFeed;
    MockPriceFeed internal ethFeed;

    Currency internal USDC;
    Currency internal EURC;
    Currency internal SPY;
    Currency internal QQQ;
    Currency internal constant ETH = CurrencyLibrary.ADDRESS_ZERO;

    DemoClock internal clock;
    GlidePath internal glide;
    PensionVault internal vault;
    PensionHook internal hook;
    MemberRegistry internal registry;

    PoolKey internal eurPool; // EURC/USDC, hooked, dynamic fee (base 0.05%)
    PoolKey internal ethPool; // ETH/USDC, hooked, dynamic fee (base 0.30%)
    PoolKey internal spyPool; // USDC/mSPY, no hook
    PoolKey internal qqqPool; // USDC/mQQQ, no hook

    uint256 internal mariaPk = 0xA11CE;
    address internal maria;
    address internal bot = makeAddr("bot");

    uint160 internal constant HOOK_FLAGS = uint160(
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
    );

    function setUpFixture() internal {
        vm.warp(NOW);
        maria = vm.addr(mariaPk);
        deployFreshManagerAndRouters();

        mUSDC = new MockToken("Mock USDC", "mUSDC", 6, 1e12, address(this));
        mEURC = new MockToken("Mock EURC", "mEURC", 6, 1e12, address(this));
        mSPY = new MockToken("Mock S&P 500", "mSPY", 18, 1e21, address(this));
        mQQQ = new MockToken("Mock Nasdaq 100", "mQQQ", 18, 1e21, address(this));
        (USDC, EURC, SPY, QQQ) = (_c(mUSDC), _c(mEURC), _c(mSPY), _c(mQQQ));

        usdcFeed = new MockPriceFeed("USDC / USD", 1e8, address(this));
        eurcFeed = new MockPriceFeed("EURC / USD", 1.08e8, address(this));
        spyFeed = new MockPriceFeed("mSPY / USD", 600e8, address(this));
        qqqFeed = new MockPriceFeed("mQQQ / USD", 500e8, address(this));
        ethFeed = new MockPriceFeed("ETH / USD", 3000e8, address(this));

        clock = new DemoClock(address(this));
        glide = new GlidePath(address(this));
        vault = new PensionVault(clock, address(this));
        vault.listAsset(USDC, usdcFeed);
        vault.listAsset(SPY, spyFeed);
        vault.listAsset(QQQ, qqqFeed);
        vault.listAsset(EURC, eurcFeed);
        vault.listAsset(ETH, ethFeed);

        address hookAddr = address(HOOK_FLAGS ^ (uint160(0x5A7E) << 144));
        deployCodeTo(
            "PensionHook.sol:PensionHook",
            abi.encode(manager, vault, glide, clock, USDC, SPY, QQQ, address(this)),
            hookAddr
        );
        hook = PensionHook(hookAddr);
        vault.setHook(hookAddr);
        registry = new MemberRegistry(clock, address(this));
        registry.setHook(hookAddr);
        hook.setRegistry(registry); // nobody is verified by default

        // Liquidity provider = this contract
        _mintAndApprove(address(this), 1e40);
        vm.deal(address(this), 1e30);

        // ETF pools (plain, 0.05%)
        spyPool = _key(USDC, SPY, 500, 10, address(0));
        qqqPool = _key(USDC, QQQ, 500, 10, address(0));
        _initAndAdd(spyPool); // $50M each side, at the oracle price
        _initAndAdd(qqqPool);
        hook.setEtfPools(spyPool, qqqPool);

        // Hooked pools (dynamic fee): configure first, then initialize
        eurPool = _key(EURC, USDC, LPFeeLibrary.DYNAMIC_FEE_FLAG, 10, hookAddr);
        ethPool = _key(ETH, USDC, LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, hookAddr);
        hook.setPoolConfig(eurPool, 500, 400, 200); // 0.05% base, 0.04% members, 2% default contribution
        hook.setPoolConfig(ethPool, 3000, 2000, 100); // 0.30% base, 0.20% members, 1% default contribution
        _initAndAdd(eurPool);
        _initAndAdd(ethPool);

        _mintAndApprove(maria, 1e30);
        _mintAndApprove(bot, 1e30);
        vm.deal(maria, 1e24);
        vm.deal(bot, 1e24);
    }

    // ---------------------------------------------------------------- signing & swapping

    function intent(address user, uint16 bps, uint16 vintage, uint256 nonce)
        internal
        view
        returns (PensionHook.SaveIntent memory)
    {
        return PensionHook.SaveIntent(user, bps, vintage, block.timestamp + 1 hours, nonce);
    }

    function signedHookData(uint256 pk, PensionHook.SaveIntent memory s) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(pk, hook.hashSaveIntent(s));
        return abi.encode(s, abi.encodePacked(r, ss, v));
    }

    /// @notice Maria's default save: pool default contribution, vintage 2071.
    function mariaData(uint256 nonce) internal view returns (bytes memory) {
        return signedHookData(mariaPk, intent(maria, hook.USE_DEFAULT(), VINTAGE, nonce));
    }

    /// @notice Exact-input swap from `who` through PoolSwapTest.
    function swapIn(address who, PoolKey memory key, Currency tokenIn, uint256 amountIn, bytes memory hookData)
        internal
        returns (BalanceDelta d)
    {
        bool zeroForOne = tokenIn == key.currency0;
        vm.prank(who);
        d = swapRouter.swap{value: tokenIn.isAddressZero() ? amountIn : 0}(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            hookData
        );
    }

    function amountOut(BalanceDelta d, PoolKey memory key, Currency tokenIn) internal pure returns (uint256) {
        int128 o = tokenIn == key.currency0 ? d.amount1() : d.amount0();
        return uint256(int256(o));
    }

    // ---------------------------------------------------------------- setup helpers

    function _c(MockToken t) internal pure returns (Currency) {
        return Currency.wrap(address(t));
    }

    function _key(Currency a, Currency b, uint24 fee, int24 spacing, address hooks)
        internal
        pure
        returns (PoolKey memory)
    {
        (Currency c0, Currency c1) = a < b ? (a, b) : (b, a);
        return PoolKey(c0, c1, fee, spacing, IHooks(hooks));
    }

    function _mintAndApprove(address who, uint256 amount) internal {
        MockToken[4] memory ts = [mUSDC, mEURC, mSPY, mQQQ];
        for (uint256 i; i < 4; ++i) {
            ts[i].mint(who, amount);
            vm.startPrank(who);
            ts[i].approve(address(swapRouter), type(uint256).max);
            ts[i].approve(address(modifyLiquidityRouter), type(uint256).max);
            vm.stopPrank();
        }
    }

    /// @notice sqrtPriceX96 for the oracle price of currency0 in currency1 (raw units).
    function oracleSqrtPrice(PoolKey memory key) internal view returns (uint160) {
        uint256 one0 = 10 ** _decimals(key.currency0);
        uint256 amt1 = vault.amountForValue(key.currency1, vault.valueOf(key.currency0, one0));
        return uint160(Math.sqrt(FullMath.mulDiv(amt1, 1 << 192, one0)));
    }

    function _decimals(Currency c) internal view returns (uint8) {
        return c.isAddressZero() ? 18 : MockToken(Currency.unwrap(c)).decimals();
    }

    /// @dev Initializes at the oracle price and adds $50M per side of full-range liquidity.
    function _initAndAdd(PoolKey memory key) internal {
        uint256 amount0 = vault.amountForValue(key.currency0, 50_000_000e18);
        uint256 amount1 = vault.amountForValue(key.currency1, 50_000_000e18);
        uint160 sqrtP = oracleSqrtPrice(key);
        manager.initialize(key, sqrtP);
        int24 lo = TickMath.minUsableTick(key.tickSpacing);
        int24 hi = TickMath.maxUsableTick(key.tickSpacing);
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), amount0, amount1
        );
        uint256 value = key.currency0.isAddressZero() ? amount0 * 2 : 0;
        modifyLiquidityRouter.modifyLiquidity{value: value}(
            key, ModifyLiquidityParams(lo, hi, int256(uint256(liq)), 0), ""
        );
    }
}
