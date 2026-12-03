// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {V4Quoter} from "@uniswap/v4-periphery/src/lens/V4Quoter.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {HookMiner} from "@uniswap/v4-periphery/src/utils/HookMiner.sol";
import {AddressConstants} from "hookmate/constants/AddressConstants.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {PensionHook} from "../src/PensionHook.sol";
import {PensionVault} from "../src/PensionVault.sol";
import {FundRouter} from "../src/FundRouter.sol";
import {IFundRouter} from "../src/interfaces/IFundRouter.sol";
import {GlidePath} from "../src/GlidePath.sol";
import {DemoClock} from "../src/DemoClock.sol";
import {MemberRegistry} from "../src/MemberRegistry.sol";
import {MockToken} from "../src/mocks/MockToken.sol";
import {MockPriceFeed} from "../src/mocks/MockPriceFeed.sol";

/// @notice Deploys the whole SwapToRetire testnet stack and seeds the pools.
///
///   Testnet:  forge script script/DeploySwapToRetire.s.sol --rpc-url unichain_sepolia --broadcast --slow
///   Local:    anvil  &  forge script script/DeploySwapToRetire.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
///
/// Reads PRIVATE_KEY from the environment (.env, never committed): a NEW testnet-only wallet.
/// On a public chain it uses Uniswap's PoolManager (hookmate addresses); on a local chain (31337) it deploys one.
/// Writes all addresses and pool keys to deployments/<chainId>.json for the indexer and the website.
///
/// Testnet choices: the crypto pool uses a mock "mETH" (same ETH/USD feed) instead of native ETH, so it can
/// be seeded deeply without faucet ETH. Routers: v4-core's PoolSwapTest (passes hookData) and V4Quoter,
/// deployed here so the demo does not depend on third-party addresses.
contract DeploySwapToRetire is Script {
    using PoolIdLibrary for PoolKey;

    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    uint256 constant SEED_USD = 1_000_000e18; // liquidity per side of each pool

    uint160 constant HOOK_FLAGS = uint160(
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
    );

    address deployer;
    IPoolManager manager;
    PoolSwapTest swapRouter;
    PoolModifyLiquidityTest lpRouter;
    V4Quoter quoter;

    MockToken mUSDC;
    MockToken mEURC;
    MockToken mSPY;
    MockToken mQQQ;
    MockToken mETH;
    MockPriceFeed[5] feeds; // USDC, EURC, SPY, QQQ, ETH

    DemoClock clock;
    GlidePath glide;
    PensionVault vault;
    MemberRegistry registry;
    PensionHook hook;
    FundRouter fundRouter;
    address fundManager;

    PoolKey eurPool;
    PoolKey ethPool;
    PoolKey spyPool;
    PoolKey qqqPool;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        deployer = vm.addr(pk);
        console2.log("Deployer", deployer, "chain", block.chainid);

        vm.startBroadcast(pk);
        _core();
        _assets();
        _pension();
        _hook();
        _pools();
        _fundManager();
        vm.stopBroadcast();

        _write();
    }

    function _core() internal {
        manager = block.chainid == 31337
            ? IPoolManager(address(new PoolManager(deployer)))
            : IPoolManager(AddressConstants.getPoolManagerAddress(block.chainid));
        swapRouter = new PoolSwapTest(manager);
        lpRouter = new PoolModifyLiquidityTest(manager);
        quoter = new V4Quoter(manager);
    }

    function _assets() internal {
        mUSDC = new MockToken("Mock USDC", "mUSDC", 6, 10_000e6, deployer);
        mEURC = new MockToken("Mock EURC", "mEURC", 6, 10_000e6, deployer);
        mSPY = new MockToken("Mock S&P 500 ETF", "mSPY", 18, 20e18, deployer);
        mQQQ = new MockToken("Mock Nasdaq-100 ETF", "mQQQ", 18, 20e18, deployer);
        mETH = new MockToken("Mock Ether", "mETH", 18, 5e18, deployer);
        feeds[0] = new MockPriceFeed("USDC / USD", 1e8, deployer);
        feeds[1] = new MockPriceFeed("EURC / USD", 1.08e8, deployer);
        feeds[2] = new MockPriceFeed("mSPY / USD", 600e8, deployer);
        feeds[3] = new MockPriceFeed("mQQQ / USD", 500e8, deployer);
        feeds[4] = new MockPriceFeed("ETH / USD", 3000e8, deployer);
    }

    function _pension() internal {
        clock = new DemoClock(deployer);
        glide = new GlidePath(deployer);
        vault = new PensionVault(clock, deployer);
        registry = new MemberRegistry(clock, deployer);
        vault.listAsset(_c(mUSDC), feeds[0]);
        vault.listAsset(_c(mEURC), feeds[1]);
        vault.listAsset(_c(mSPY), feeds[2]);
        vault.listAsset(_c(mQQQ), feeds[3]);
        vault.listAsset(_c(mETH), feeds[4]);
    }

    function _hook() internal {
        bytes memory args =
            abi.encode(manager, vault, glide, clock, _c(mUSDC), _c(mSPY), _c(mQQQ), deployer);
        (address expected, bytes32 salt) =
            HookMiner.find(CREATE2_DEPLOYER, HOOK_FLAGS, type(PensionHook).creationCode, args);
        hook = new PensionHook{salt: salt}(
            manager, vault, glide, clock, _c(mUSDC), _c(mSPY), _c(mQQQ), deployer
        );
        require(address(hook) == expected, "hook address mismatch");
        vault.setHook(address(hook));
        registry.setHook(address(hook));
        hook.setRegistry(registry);
    }

    function _pools() internal {
        // Mint seed liquidity to the deployer and approve the LP router.
        MockToken[5] memory ts = [mUSDC, mEURC, mSPY, mQQQ, mETH];
        for (uint256 i; i < 5; ++i) {
            ts[i].mint(deployer, vault.amountForValue(_c(ts[i]), 5 * SEED_USD));
            ts[i].approve(address(lpRouter), type(uint256).max);
            ts[i].approve(address(swapRouter), type(uint256).max);
        }

        spyPool = _key(_c(mUSDC), _c(mSPY), 500, 10, address(0));
        qqqPool = _key(_c(mUSDC), _c(mQQQ), 500, 10, address(0));
        _initAndAdd(spyPool);
        _initAndAdd(qqqPool);
        hook.setEtfPools(spyPool, qqqPool);

        eurPool = _key(_c(mEURC), _c(mUSDC), LPFeeLibrary.DYNAMIC_FEE_FLAG, 10, address(hook));
        ethPool = _key(_c(mETH), _c(mUSDC), LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, address(hook));
        hook.setPoolConfig(eurPool, 500, 400, 200); // 0.05% / 0.04%, 2% default (currency)
        hook.setPoolConfig(ethPool, 3000, 2000, 100); // 0.30% / 0.20%, 1% default (crypto)
        _initAndAdd(eurPool);
        _initAndAdd(ethPool);
    }

    /// @dev Fund manager (agent): router through the four pools, 60 s cooldown for the demo.
    /// FUND_MANAGER_ADDRESS is the agent's own testnet wallet (public address only); unset = no manager yet.
    function _fundManager() internal {
        fundRouter = new FundRouter(manager, address(vault), _c(mUSDC), deployer);
        fundRouter.setPool(_c(mEURC), eurPool);
        fundRouter.setPool(_c(mETH), ethPool);
        fundRouter.setPool(_c(mSPY), spyPool);
        fundRouter.setPool(_c(mQQQ), qqqPool);
        vault.setFundManagerConfig(glide, IFundRouter(address(fundRouter)), _c(mUSDC), _c(mSPY), _c(mQQQ));
        vault.setRebalanceParams(60, 100);
        fundManager = vm.envOr("FUND_MANAGER_ADDRESS", address(0));
        if (fundManager != address(0)) vault.setManager(fundManager);
    }

    // ---------------------------------------------------------------- helpers

    function _c(MockToken t) internal pure returns (Currency) {
        return Currency.wrap(address(t));
    }

    function _key(Currency a, Currency b, uint24 fee, int24 spacing, address hooks)
        internal
        pure
        returns (PoolKey memory)
    {
        (Currency c0, Currency c1) = Currency.unwrap(a) < Currency.unwrap(b) ? (a, b) : (b, a);
        return PoolKey(c0, c1, fee, spacing, IHooks(hooks));
    }

    function _initAndAdd(PoolKey memory key) internal {
        uint256 one0 = 10 ** MockToken(Currency.unwrap(key.currency0)).decimals();
        uint256 amt1 = vault.amountForValue(key.currency1, vault.valueOf(key.currency0, one0));
        uint160 sqrtP = uint160(Math.sqrt(FullMath.mulDiv(amt1, 1 << 192, one0)));
        manager.initialize(key, sqrtP);
        int24 lo = TickMath.minUsableTick(key.tickSpacing);
        int24 hi = TickMath.maxUsableTick(key.tickSpacing);
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP,
            TickMath.getSqrtPriceAtTick(lo),
            TickMath.getSqrtPriceAtTick(hi),
            vault.amountForValue(key.currency0, SEED_USD),
            vault.amountForValue(key.currency1, SEED_USD)
        );
        lpRouter.modifyLiquidity(key, ModifyLiquidityParams(lo, hi, int256(uint256(liq)), 0), "");
    }

    function _write() internal {
        string memory o = "deployment";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "deployer", deployer);
        vm.serializeAddress(o, "poolManager", address(manager));
        vm.serializeAddress(o, "swapRouter", address(swapRouter));
        vm.serializeAddress(o, "liquidityRouter", address(lpRouter));
        vm.serializeAddress(o, "quoter", address(quoter));
        vm.serializeAddress(o, "pensionHook", address(hook));
        vm.serializeAddress(o, "pensionVault", address(vault));
        vm.serializeAddress(o, "memberRegistry", address(registry));
        vm.serializeAddress(o, "glidePath", address(glide));
        vm.serializeAddress(o, "demoClock", address(clock));
        vm.serializeAddress(o, "fundRouter", address(fundRouter));
        vm.serializeAddress(o, "fundManager", fundManager);
        vm.serializeAddress(o, "mUSDC", address(mUSDC));
        vm.serializeAddress(o, "mEURC", address(mEURC));
        vm.serializeAddress(o, "mSPY", address(mSPY));
        vm.serializeAddress(o, "mQQQ", address(mQQQ));
        vm.serializeAddress(o, "mETH", address(mETH));
        vm.serializeAddress(o, "feedUSDC", address(feeds[0]));
        vm.serializeAddress(o, "feedEURC", address(feeds[1]));
        vm.serializeAddress(o, "feedSPY", address(feeds[2]));
        vm.serializeAddress(o, "feedQQQ", address(feeds[3]));
        vm.serializeAddress(o, "feedETH", address(feeds[4]));
        vm.serializeString(o, "poolEURC_USDC", _poolJson("eur", eurPool));
        vm.serializeString(o, "poolETH_USDC", _poolJson("eth", ethPool));
        vm.serializeString(o, "poolUSDC_SPY", _poolJson("spy", spyPool));
        string memory json = vm.serializeString(o, "poolUSDC_QQQ", _poolJson("qqq", qqqPool));
        string memory path = string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
        console2.log("Wrote", path);
    }

    function _poolJson(string memory id, PoolKey memory key) internal returns (string memory) {
        vm.serializeAddress(id, "currency0", Currency.unwrap(key.currency0));
        vm.serializeAddress(id, "currency1", Currency.unwrap(key.currency1));
        vm.serializeUint(id, "fee", key.fee);
        vm.serializeInt(id, "tickSpacing", key.tickSpacing);
        vm.serializeAddress(id, "hooks", address(key.hooks));
        return vm.serializeBytes32(id, "poolId", PoolId.unwrap(key.toId()));
    }
}
