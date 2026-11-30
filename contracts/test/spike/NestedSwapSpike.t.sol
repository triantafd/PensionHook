// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Spike for the risky part of the design (ROADMAP Phase 2, FR4):
/// can a hook take a contribution in beforeSwap (custom accounting) and, in afterSwap,
/// do nested swaps (1) on the same pool to convert to USDC and (2) on a separate ETF pool,
/// all inside the user's single transaction, settling everything with flash accounting?

import {Test} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {BaseHook} from "@openzeppelin/uniswap-hooks/src/base/BaseHook.sol";

contract SpikeHook is BaseHook {
    PoolKey public etfKey;
    Currency public usdc;
    address public immutable vault;
    uint256 internal pending; // contribution taken in beforeSwap (plain storage is fine for a spike)

    constructor(IPoolManager pm, address _vault) BaseHook(pm) {
        vault = _vault;
    }

    function configure(PoolKey calldata _etfKey, Currency _usdc) external {
        etfKey = _etfKey;
        usdc = _usdc;
    }

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
    }

    function _beforeSwap(address, PoolKey calldata, SwapParams calldata params, bytes calldata hookData)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (hookData.length == 0 || params.amountSpecified >= 0) {
            return (this.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        }
        uint256 contribution = uint256(-params.amountSpecified) * 200 / 10_000; // 2%
        pending = contribution;
        // Positive specified delta = the hook takes this much of the input; the swapper still pays the full amount.
        return (this.beforeSwap.selector, toBeforeSwapDelta(int128(int256(contribution)), 0), 0);
    }

    function _afterSwap(address, PoolKey calldata key, SwapParams calldata params, BalanceDelta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        uint256 amount = pending;
        if (amount == 0) return (this.afterSwap.selector, 0);
        pending = 0;

        Currency input = params.zeroForOne ? key.currency0 : key.currency1;
        uint256 usdcAmount = amount;
        if (!(input == usdc)) {
            // (1) nested swap on the SAME pool: input -> USDC. The hook is not re-entered (noSelfCall).
            bool zf1 = input == key.currency0;
            BalanceDelta d = poolManager.swap(
                key,
                SwapParams({
                    zeroForOne: zf1,
                    amountSpecified: -int256(amount),
                    sqrtPriceLimitX96: zf1 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                ""
            );
            usdcAmount = uint256(int256(zf1 ? d.amount1() : d.amount0()));
        }

        // (2) nested swap on the ETF pool: USDC -> ETF
        bool usdcIs0 = etfKey.currency0 == usdc;
        BalanceDelta e = poolManager.swap(
            etfKey,
            SwapParams({
                zeroForOne: usdcIs0,
                amountSpecified: -int256(usdcAmount),
                sqrtPriceLimitX96: usdcIs0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        uint256 etfOut = uint256(int256(usdcIs0 ? e.amount1() : e.amount0()));
        Currency etf = usdcIs0 ? etfKey.currency1 : etfKey.currency0;
        // (3) send ETF tokens straight from the PoolManager to the vault; the hook's input credit
        //     from beforeSwap is applied after afterSwap returns and nets out the nested swap debt.
        poolManager.take(etf, vault, etfOut);
        return (this.afterSwap.selector, 0);
    }
}

contract NestedSwapSpikeTest is Test, Deployers {
    SpikeHook hook;
    MockERC20 etf;
    PoolKey etfKey;
    address vault = makeAddr("vault");

    ModifyLiquidityParams wide = ModifyLiquidityParams({
        tickLower: -887220, tickUpper: 887220, liquidityDelta: 1e24, salt: 0
    });

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies(); // currency0 = X, currency1 = "USDC"

        address flags = address(
            uint160(Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG)
                ^ (0x5157 << 144)
        );
        deployCodeTo("NestedSwapSpike.t.sol:SpikeHook", abi.encode(manager, vault), flags);
        hook = SpikeHook(flags);

        // ETF token + USDC/ETF pool without a hook
        etf = new MockERC20("Mock SPY", "mSPY", 18);
        etf.mint(address(this), 1e30);
        etf.approve(address(modifyLiquidityRouter), type(uint256).max);
        Currency etfC = Currency.wrap(address(etf));
        (Currency a, Currency b) = currency1 < etfC ? (currency1, etfC) : (etfC, currency1);
        etfKey = PoolKey(a, b, 3000, 60, IHooks(address(0)));
        manager.initialize(etfKey, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(etfKey, wide, "");

        // X/USDC pool with the hook
        key = PoolKey(currency0, currency1, 500, 10, IHooks(address(hook)));
        manager.initialize(key, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(key, ModifyLiquidityParams(-887220, 887220, 1e24, 0), "");

        hook.configure(etfKey, currency1);
    }

    function _swap(bool zeroForOne, uint256 amountIn, bytes memory hookData) internal returns (BalanceDelta) {
        return swapRouter.swap(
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

    /// Input is not USDC: contribution -> USDC on the same pool -> ETF on the ETF pool, one tx.
    function test_spike_nonUsdcInput_buysEtfInSameTx() public {
        uint256 balBefore = currency0.balanceOf(address(this));
        BalanceDelta d = _swap(true, 2_500e18, hex"01");
        assertEq(balBefore - currency0.balanceOf(address(this)), 2_500e18, "user pays the full input");
        assertEq(d.amount0(), -2_500e18);
        assertGt(d.amount1(), 0);
        assertApproxEqRel(etf.balanceOf(vault), 50e18, 0.01e18, "~2% bought as ETF");
        assertEq(currency0.balanceOf(address(hook)), 0);
        assertEq(currency1.balanceOf(address(hook)), 0);
    }

    /// Input is already USDC: straight to the ETF pool.
    function test_spike_usdcInput_buysEtfInSameTx() public {
        _swap(false, 1_000e18, hex"01");
        assertApproxEqRel(etf.balanceOf(vault), 20e18, 0.01e18);
    }

    /// Without hookData the swap is a plain swap and nothing is taken.
    function test_spike_noHookData_plainSwap() public {
        _swap(true, 1_000e18, "");
        assertEq(etf.balanceOf(vault), 0);
    }
}
