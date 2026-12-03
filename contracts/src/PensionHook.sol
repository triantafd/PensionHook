// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BaseHook} from "@openzeppelin/uniswap-hooks/src/base/BaseHook.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {
    BeforeSwapDelta,
    BeforeSwapDeltaLibrary,
    toBeforeSwapDelta
} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

import {PensionVault} from "./PensionVault.sol";
import {GlidePath} from "./GlidePath.sol";
import {IClock} from "./interfaces/IClock.sol";
import {IMemberRegistry} from "./interfaces/IMemberRegistry.sol";

/// @title PensionHook (SwapToRetire)
/// @notice Uniswap v4 hook that turns every signed swap into retirement saving.
///
/// beforeSwap  — verifies the user's EIP-712 "Save" signature carried in hookData (FR1). If valid, it
///               takes the contribution (default 2% on currency pools, 1% on crypto pools, max 5%)
///               from the input with custom accounting (FR2, FR3). Verified members with a
///               contribution also get cashback: a lower LP fee, the difference kept for the vault,
///               so the total charge is unchanged (FR5, FR6).
/// afterSwap   — converts what was taken to USDC on the same pool (if needed) and buys mSPY / mQQQ on
///               the ETF pools per the GlidePath, inside the same transaction (flash accounting), with
///               an oracle-based slippage limit. A failed purchase leaves that part in USDC (FR4).
///               Everything is sent from the PoolManager straight to the PensionVault.
///
/// No hookData, a bad signature, an expired deadline or a used nonce ⇒ a normal swap with the normal
/// fee and nothing taken (FR7). The hook never changes the swap price: the swapper's input is reduced by
/// exactly the signed amount and the rest swaps against the pool as usual.
contract PensionHook is BaseHook, EIP712, Ownable2Step {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using LPFeeLibrary for uint24;
    using Math for uint256;

    // ---------------------------------------------------------------- constants

    uint256 public constant BPS = 10_000;
    uint256 public constant FEE_DENOMINATOR = 1_000_000; // LP fees are in pips
    uint16 public constant MAX_CONTRIBUTION_BPS = 500; // 5% (FR2)
    uint16 public constant USE_DEFAULT = type(uint16).max; // "use the pool's default contribution"
    uint24 public constant MAX_BASE_FEE = 10_000; // 1%
    uint16 public constant MAX_SLIPPAGE_BPS = 1_000; // 10%
    uint16 public constant MIN_VINTAGE = 2000;
    uint16 public constant MAX_VINTAGE = 2150;

    bytes32 public constant SAVE_TYPEHASH =
        keccak256("Save(address user,uint16 contributionBps,uint16 vintage,uint256 deadline,uint256 nonce)");

    // Transient slots: state handed from beforeSwap to afterSwap of the same swap.
    bytes32 private constant T_USER = keccak256("swaptoretire.t.user");
    bytes32 private constant T_VINTAGE = keccak256("swaptoretire.t.vintage");
    bytes32 private constant T_CONTRIBUTION = keccak256("swaptoretire.t.contribution");
    bytes32 private constant T_CASHBACK = keccak256("swaptoretire.t.cashback");

    // ---------------------------------------------------------------- types

    /// @notice What the user signs (EIP-712). `contributionBps == USE_DEFAULT` keeps the pool default.
    struct SaveIntent {
        address user;
        uint16 contributionBps;
        uint16 vintage;
        uint256 deadline;
        uint256 nonce;
    }

    struct PoolConfig {
        bool enabled;
        uint24 baseFee; // LP fee for everyone (pips), e.g. 500 = 0.05%
        uint24 memberFee; // LP fee for members with a contribution, e.g. 400 = 0.04%
        uint16 defaultContributionBps; // e.g. 200 currency pools, 100 crypto pools
    }

    // ---------------------------------------------------------------- state

    PensionVault public immutable vault;
    GlidePath public immutable glidePath;
    IClock public immutable clock;
    Currency public immutable usdc;
    Currency public immutable spy;
    Currency public immutable qqq;

    IMemberRegistry public registry; // zero = no cashback
    PoolKey public spyPool; // USDC/mSPY, no hook
    PoolKey public qqqPool; // USDC/mQQQ, no hook
    uint16 public maxSlippageBps = 100; // 1% vs the oracle price

    mapping(PoolId => PoolConfig) public poolConfig;
    mapping(address user => mapping(uint256 nonce => bool)) public nonceUsed;

    /// @notice A standing order: `agent` may sign save intents for the owner, within these limits.
    struct Mandate {
        uint16 maxBps; // highest contribution the agent may sign
        uint16 vintage; // the owner's fund; the agent cannot change it
        uint64 expiry;
        uint128 dailyVolumeUsd; // swap volume (USD, 1e18) per demo-clock day that may save
        uint32 day; // day of `usedUsd` (clock time / 1 day)
        uint128 usedUsd;
    }

    mapping(address owner => mapping(address agent => Mandate)) public mandates;

    // ---------------------------------------------------------------- events (FR10)

    event Contributed(
        address indexed user, uint16 indexed vintage, PoolId indexed poolId, Currency currency, uint256 amount
    );
    event Cashback(address indexed user, PoolId indexed poolId, Currency currency, uint256 amount, uint24 lpFee);
    event EtfBought(address indexed user, Currency indexed token, uint256 usdcIn, uint256 amountOut);
    event EtfPurchaseFailed(address indexed user, Currency indexed token, uint256 usdcKept);
    event ConversionFailed(address indexed user, Currency indexed currency, uint256 amountKept);
    event SaveSkipped(address indexed user, uint8 reason);
    event PoolConfigured(PoolId indexed poolId, uint24 baseFee, uint24 memberFee, uint16 defaultContributionBps);
    event EtfPoolsSet(PoolId spyPool, PoolId qqqPool);
    event RegistrySet(address registry);
    event MaxSlippageSet(uint16 bps);
    event MandateSet(
        address indexed owner,
        address indexed agent,
        uint16 maxBps,
        uint16 vintage,
        uint128 dailyVolumeUsd,
        uint64 expiry
    );
    event MandateRevoked(address indexed owner, address indexed agent);
    event AgentSaved(address indexed owner, address indexed agent, uint256 swapVolumeUsd);

    // Reasons for SaveSkipped (the swap still goes through as a normal swap)
    uint8 internal constant SKIP_EXPIRED = 1;
    uint8 internal constant SKIP_NONCE = 2;
    uint8 internal constant SKIP_BAD_PARAMS = 3;
    uint8 internal constant SKIP_BAD_SIGNATURE = 4;
    uint8 internal constant SKIP_UNSUPPORTED_ASSET = 5;
    uint8 internal constant SKIP_NO_MANDATE = 6; // signed by someone without a live mandate from the user
    uint8 internal constant SKIP_MANDATE_LIMIT = 7; // over maxBps, wrong fund or over the daily volume

    // ---------------------------------------------------------------- errors

    error PoolNotConfigured();
    error NotDynamicFee();
    error InvalidConfig();
    error SlippageExceeded(uint256 out, uint256 minOut);

    constructor(
        IPoolManager poolManager_,
        PensionVault vault_,
        GlidePath glidePath_,
        IClock clock_,
        Currency usdc_,
        Currency spy_,
        Currency qqq_,
        address owner_
    ) BaseHook(poolManager_) EIP712("SwapToRetire", "1") Ownable(owner_) {
        vault = vault_;
        glidePath = glidePath_;
        clock = clock_;
        usdc = usdc_;
        spy = spy_;
        qqq = qqq_;
    }

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.afterInitialize = true;
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
    }

    // ---------------------------------------------------------------- admin (bounded)

    /// @notice Configure a pool that uses this hook: fees and default contribution. Required once before the
    /// pool is initialized; can be changed later (the LP fee is updated at once if the pool exists).
    function setPoolConfig(PoolKey calldata key, uint24 baseFee, uint24 memberFee, uint16 defaultContributionBps)
        external
        onlyOwner
    {
        if (address(key.hooks) != address(this)) revert InvalidConfig();
        if (!key.fee.isDynamicFee()) revert NotDynamicFee();
        if (baseFee == 0 || baseFee > MAX_BASE_FEE || memberFee > baseFee) revert InvalidConfig();
        if (defaultContributionBps > MAX_CONTRIBUTION_BPS) revert InvalidConfig();
        PoolId id = key.toId();
        poolConfig[id] = PoolConfig(true, baseFee, memberFee, defaultContributionBps);
        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(id);
        if (sqrtPriceX96 != 0) poolManager.updateDynamicLPFee(key, baseFee);
        emit PoolConfigured(id, baseFee, memberFee, defaultContributionBps);
    }

    /// @notice The USDC/mSPY and USDC/mQQQ pools the hook buys from (plain pools, no hook).
    function setEtfPools(PoolKey calldata spyKey, PoolKey calldata qqqKey) external onlyOwner {
        if (!_pairs(spyKey, usdc, spy) || !_pairs(qqqKey, usdc, qqq)) revert InvalidConfig();
        if (address(spyKey.hooks) != address(0) || address(qqqKey.hooks) != address(0)) revert InvalidConfig();
        spyPool = spyKey;
        qqqPool = qqqKey;
        emit EtfPoolsSet(spyKey.toId(), qqqKey.toId());
    }

    function setRegistry(IMemberRegistry registry_) external onlyOwner {
        registry = registry_;
        emit RegistrySet(address(registry_));
    }

    function setMaxSlippageBps(uint16 bps) external onlyOwner {
        if (bps > MAX_SLIPPAGE_BPS) revert InvalidConfig();
        maxSlippageBps = bps;
        emit MaxSlippageSet(bps);
    }

    // ---------------------------------------------------------------- mandates (agents saving for an owner)

    /// @notice Allow `agent` to sign save intents for you. The agent swaps its own tokens; what it saves
    /// (and any cashback) goes to your pension, in `vintage` only, at most `maxBps` of each swap and
    /// `dailyVolumeUsd` of swap volume per day, until `expiry`. Replaces an existing mandate for the agent.
    function setMandate(address agent, uint16 maxBps, uint16 vintage, uint128 dailyVolumeUsd, uint64 expiry) external {
        if (agent == address(0) || agent == msg.sender || maxBps == 0 || maxBps > MAX_CONTRIBUTION_BPS) {
            revert InvalidConfig();
        }
        if (vintage < MIN_VINTAGE || vintage > MAX_VINTAGE || expiry <= block.timestamp) revert InvalidConfig();
        mandates[msg.sender][agent] = Mandate(maxBps, vintage, expiry, dailyVolumeUsd, 0, 0);
        emit MandateSet(msg.sender, agent, maxBps, vintage, dailyVolumeUsd, expiry);
    }

    function revokeMandate(address agent) external {
        delete mandates[msg.sender][agent];
        emit MandateRevoked(msg.sender, agent);
    }

    /// @dev Checks an agent-signed save against the owner's mandate and records the volume. Never reverts.
    function _useMandate(SaveIntent memory s, address agent, uint256 bps, uint256 volumeUsd) internal returns (bool) {
        Mandate storage m = mandates[s.user][agent];
        uint32 today = uint32(clock.time() / 1 days);
        uint256 used = m.day == today ? m.usedUsd : 0;
        if (bps > m.maxBps || s.vintage != m.vintage || used + volumeUsd > m.dailyVolumeUsd) {
            emit SaveSkipped(s.user, SKIP_MANDATE_LIMIT);
            return false;
        }
        (m.day, m.usedUsd) = (today, uint128(used + volumeUsd));
        emit AgentSaved(s.user, agent, volumeUsd);
        return true;
    }

    // ---------------------------------------------------------------- EIP-712 helpers

    function hashSaveIntent(SaveIntent memory s) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(SAVE_TYPEHASH, s.user, s.contributionBps, s.vintage, s.deadline, s.nonce))
        );
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// @notice hookData layout: abi.encode(SaveIntent, bytes signature).
    function encodeHookData(SaveIntent calldata s, bytes calldata signature) external pure returns (bytes memory) {
        return abi.encode(s, signature);
    }

    /// @dev External so malformed hookData can be caught with try/catch (FR7: never revert the swap).
    function decodeHookData(bytes calldata hookData) external pure returns (SaveIntent memory, bytes memory) {
        return abi.decode(hookData, (SaveIntent, bytes));
    }

    // ---------------------------------------------------------------- pool lifecycle

    function _beforeInitialize(address, PoolKey calldata key, uint160) internal view override returns (bytes4) {
        if (!key.fee.isDynamicFee()) revert NotDynamicFee();
        if (!poolConfig[key.toId()].enabled) revert PoolNotConfigured();
        return this.beforeInitialize.selector;
    }

    /// @dev Store the base fee so swaps without an override (incl. the hook's own conversion swap) pay it.
    function _afterInitialize(address, PoolKey calldata key, uint160, int24) internal override returns (bytes4) {
        poolManager.updateDynamicLPFee(key, poolConfig[key.toId()].baseFee);
        return this.afterInitialize.selector;
    }

    // ---------------------------------------------------------------- beforeSwap

    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata hookData)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolConfig memory cfg = poolConfig[key.toId()];
        uint24 normalFee = cfg.baseFee | LPFeeLibrary.OVERRIDE_FEE_FLAG;

        // Exact-input only in the MVP; no hookData ⇒ plain swap (FR7).
        if (params.amountSpecified >= 0 || hookData.length == 0) {
            return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, normalFee);
        }

        (bool ok, SaveIntent memory s, address agent) = _validIntent(hookData);
        if (!ok) return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, normalFee);

        (uint256 taken, uint24 lpFee) = _save(key, params, s, cfg, agent);
        if (taken == 0) return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, normalFee);

        // Positive specified delta: the hook takes `taken` of the input; the swapper still pays the full
        // amountIn and the pool swaps amountIn - taken at the normal price.
        return
            (
                this.beforeSwap.selector,
                toBeforeSwapDelta(int128(int256(taken)), 0),
                lpFee | LPFeeLibrary.OVERRIDE_FEE_FLAG
            );
    }

    /// @dev Computes contribution + cashback for a valid intent and hands them to afterSwap.
    function _save(
        PoolKey calldata key,
        SwapParams calldata params,
        SaveIntent memory s,
        PoolConfig memory cfg,
        address agent
    ) internal returns (uint256 taken, uint24 lpFee) {
        lpFee = cfg.baseFee;
        Currency input = params.zeroForOne ? key.currency0 : key.currency1;
        if (!vault.isAsset(input)) {
            emit SaveSkipped(s.user, SKIP_UNSUPPORTED_ASSET);
            return (0, lpFee);
        }
        uint256 amountIn = uint256(-params.amountSpecified);
        uint256 bps = s.contributionBps == USE_DEFAULT ? cfg.defaultContributionBps : s.contributionBps;
        if (agent != address(0) && !_useMandate(s, agent, bps, vault.valueOf(input, amountIn))) return (0, lpFee);
        nonceUsed[s.user][s.nonce] = true;

        uint256 contribution = amountIn * bps / BPS;
        uint256 cashback;
        (cashback, lpFee) = _cashback(s.user, input, amountIn, contribution, cfg);
        if (cashback != 0) emit Cashback(s.user, key.toId(), input, cashback, lpFee);

        taken = contribution + cashback;
        if (taken == 0) return (0, cfg.baseFee);
        _tstore(T_USER, uint256(uint160(s.user)));
        _tstore(T_VINTAGE, s.vintage);
        _tstore(T_CONTRIBUTION, contribution);
        _tstore(T_CASHBACK, cashback);
    }

    /// @dev Decodes and checks hookData without ever reverting. Valid if signed by the user (EOA or
    /// ERC-1271), or by an agent holding a live mandate from the user (`agent` returned, limits checked
    /// in `_save` once the swap size is known).
    function _validIntent(bytes calldata hookData) internal returns (bool, SaveIntent memory s, address agent) {
        bytes memory sig;
        try this.decodeHookData(hookData) returns (SaveIntent memory s_, bytes memory sig_) {
            (s, sig) = (s_, sig_);
        } catch {
            emit SaveSkipped(address(0), SKIP_BAD_PARAMS);
            return (false, s, agent);
        }
        uint8 reason;
        if (s.deadline < block.timestamp) {
            reason = SKIP_EXPIRED;
        } else if (nonceUsed[s.user][s.nonce]) {
            reason = SKIP_NONCE;
        } else if (
            (s.contributionBps > MAX_CONTRIBUTION_BPS && s.contributionBps != USE_DEFAULT) || s.vintage < MIN_VINTAGE
                || s.vintage > MAX_VINTAGE || s.user == address(0)
        ) {
            reason = SKIP_BAD_PARAMS;
        } else if (!SignatureChecker.isValidSignatureNow(s.user, hashSaveIntent(s), sig)) {
            (agent, reason) = _mandateSigner(s, sig);
        }

        if (reason != 0) {
            emit SaveSkipped(s.user, reason);
            return (false, s, address(0));
        }
        return (true, s, agent);
    }

    /// @dev The signer of a save the user did not sign, if it holds a live mandate from the user.
    function _mandateSigner(SaveIntent memory s, bytes memory sig) internal view returns (address, uint8) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hashSaveIntent(s), sig);
        if (err != ECDSA.RecoverError.NoError || signer == address(0)) return (address(0), SKIP_BAD_SIGNATURE);
        uint64 expiry = mandates[s.user][signer].expiry;
        if (expiry == 0) return (address(0), SKIP_BAD_SIGNATURE);
        if (expiry < block.timestamp) return (address(0), SKIP_NO_MANDATE);
        return (signer, 0);
    }

    /// @dev Cashback (FR5, FR6): for verified members with a contribution, the LP fee drops from
    /// baseFee to memberFee on the volume still under the member's yearly cap, and the hook takes the
    /// difference for the member's pension. The total charge stays the same. Never reverts.
    function _cashback(address user, Currency input, uint256 amountIn, uint256 contribution, PoolConfig memory cfg)
        internal
        returns (uint256 cashback, uint24 lpFee)
    {
        lpFee = cfg.baseFee;
        if (contribution == 0 || address(registry) == address(0) || cfg.memberFee >= cfg.baseFee) return (0, lpFee);

        uint256 volumeUsd = vault.valueOf(input, amountIn); // input is a listed vault asset
        if (volumeUsd == 0) return (0, lpFee);
        uint256 eligibleUsd;
        try registry.consumeCashbackVolume(user, volumeUsd) returns (uint256 e) {
            eligibleUsd = Math.min(e, volumeUsd);
        } catch {
            return (0, lpFee);
        }
        if (eligibleUsd == 0) return (0, lpFee);

        uint256 eligibleIn = amountIn.mulDiv(eligibleUsd, volumeUsd);
        uint256 diff = cfg.baseFee - cfg.memberFee;
        cashback = eligibleIn * diff / FEE_DENOMINATOR;
        // Discount only on the eligible part; rounding favours the LPs.
        lpFee = cfg.baseFee - uint24(diff * eligibleIn / amountIn);
    }

    // ---------------------------------------------------------------- afterSwap

    function _afterSwap(address, PoolKey calldata key, SwapParams calldata params, BalanceDelta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        uint256 contribution = _tload(T_CONTRIBUTION);
        uint256 cashback = _tload(T_CASHBACK);
        if (contribution + cashback == 0) return (this.afterSwap.selector, 0);

        address user = address(uint160(_tload(T_USER)));
        uint16 vintage = uint16(_tload(T_VINTAGE));
        _tstore(T_CONTRIBUTION, 0);
        _tstore(T_CASHBACK, 0);
        _tstore(T_USER, 0);
        _tstore(T_VINTAGE, 0);

        Currency input = params.zeroForOne ? key.currency0 : key.currency1;
        PoolId id = key.toId();
        emit Contributed(user, vintage, id, input, contribution);

        _invest(key, input, user, vintage, contribution, cashback);
        return (this.afterSwap.selector, 0);
    }

    /// @dev Converts to USDC (if needed), buys ETFs per the glide path, sends everything to the vault.
    /// Note: the hook's credit for what it took in beforeSwap is applied by the PoolManager right after
    /// afterSwap returns, so the nested swaps and takes below net to zero within the same unlock.
    function _invest(
        PoolKey calldata key,
        Currency input,
        address user,
        uint16 vintage,
        uint256 contribution,
        uint256 cashback
    ) internal {
        uint256 total = contribution + cashback;
        (bool ok, uint256 usdcAmount) = _toUsdc(key, input, total);
        if (!ok) {
            // Fallback: keep the contribution in the input asset (it is listed in the vault).
            emit ConversionFailed(user, input, total);
            _depositOne(input, total, user, vintage, contribution, cashback);
            return;
        }

        Currency[] memory cs = new Currency[](3);
        uint256[] memory amts = new uint256[](3);
        (cs[0], cs[1], cs[2]) = (usdc, spy, qqq);
        amts[0] = usdcAmount;
        (uint256 spyBps, uint256 qqqBps,) = glidePath.targetMix(vintage, clock.time());
        _buyEtf(spyPool, user, usdcAmount * spyBps / BPS, cs, amts, 1);
        _buyEtf(qqqPool, user, usdcAmount * qqqBps / BPS, cs, amts, 2);

        for (uint256 i; i < 3; ++i) {
            if (amts[i] != 0) poolManager.take(cs[i], address(vault), amts[i]);
        }
        vault.deposit(user, vintage, cs, amts, contribution, cashback);
    }

    /// @dev Same-pool conversion to USDC; ok = false if the pool has no USDC side or the swap failed.
    function _toUsdc(PoolKey calldata key, Currency input, uint256 amount) internal returns (bool, uint256) {
        if (input == usdc) return (true, amount);
        Currency other = input == key.currency0 ? key.currency1 : key.currency0;
        if (!(other == usdc)) return (false, 0);
        try this.swapExactIn(key, input, amount) returns (uint256 out) {
            return (true, out);
        } catch {
            return (false, 0);
        }
    }

    /// @dev Buys `cs[idx]` with `usdcIn` and moves the amounts from amts[0] (USDC) to amts[idx].
    /// If the purchase fails the USDC simply stays in amts[0] (FR4).
    function _buyEtf(
        PoolKey memory etfKey,
        address user,
        uint256 usdcIn,
        Currency[] memory cs,
        uint256[] memory amts,
        uint256 idx
    ) internal {
        if (usdcIn == 0) return;
        try this.swapExactIn(etfKey, usdc, usdcIn) returns (uint256 out) {
            amts[0] -= usdcIn;
            amts[idx] = out;
            emit EtfBought(user, cs[idx], usdcIn, out);
        } catch {
            emit EtfPurchaseFailed(user, cs[idx], usdcIn);
        }
    }

    function _depositOne(
        Currency c,
        uint256 amount,
        address user,
        uint16 vintage,
        uint256 contribution,
        uint256 cashback
    ) internal {
        poolManager.take(c, address(vault), amount);
        Currency[] memory cs = new Currency[](1);
        uint256[] memory amts = new uint256[](1);
        (cs[0], amts[0]) = (c, amount);
        vault.deposit(user, vintage, cs, amts, contribution, cashback);
    }

    /// @notice Exact-input swap by the hook inside the current unlock, reverting if the output is more than
    /// `maxSlippageBps` below the oracle value (or if the oracle call fails).
    /// @dev External + onlySelf so a failure can be caught with try/catch and rolled back atomically
    /// (including the PoolManager's transient deltas). The hook is not re-entered: v4 skips hook
    /// callbacks when the hook itself is the swapper.
    function swapExactIn(PoolKey calldata key, Currency tokenIn, uint256 amountIn)
        external
        onlySelf
        returns (uint256 out)
    {
        bool zeroForOne = tokenIn == key.currency0;
        uint256 minOut = _minOut(tokenIn, zeroForOne ? key.currency1 : key.currency0, amountIn);
        BalanceDelta d = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        int128 o = zeroForOne ? d.amount1() : d.amount0();
        out = o > 0 ? uint256(int256(o)) : 0;
        if (out < minOut) revert SlippageExceeded(out, minOut);
    }

    /// @dev Oracle-based minimum output: value of amountIn at feed prices, minus maxSlippageBps.
    function _minOut(Currency tokenIn, Currency tokenOut, uint256 amountIn) internal view returns (uint256) {
        uint256 expected = vault.amountForValue(tokenOut, vault.valueOf(tokenIn, amountIn));
        return expected * (BPS - maxSlippageBps) / BPS;
    }

    // ---------------------------------------------------------------- utils

    function _pairs(PoolKey calldata key, Currency a, Currency b) internal pure returns (bool) {
        return (key.currency0 == a && key.currency1 == b) || (key.currency0 == b && key.currency1 == a);
    }

    function _tstore(bytes32 slot, uint256 value) private {
        assembly ("memory-safe") {
            tstore(slot, value)
        }
    }

    function _tload(bytes32 slot) private view returns (uint256 value) {
        assembly ("memory-safe") {
            value := tload(slot)
        }
    }
}
