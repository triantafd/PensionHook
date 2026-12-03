// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Fixture} from "../utils/Fixture.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PensionVault} from "../../src/PensionVault.sol";
import {FundRouter} from "../../src/FundRouter.sol";
import {IFundRouter} from "../../src/interfaces/IFundRouter.sol";

/// @notice Drives the whole system: signed saves by three members (two vintages), plain swaps by a
/// bot that move prices, withdrawals, oracle moves and the demo clock.
contract Handler is Fixture {
    uint16[2] public vintages = [uint16(2030), uint16(2071)];
    uint256[3] internal pks = [uint256(0xA11CE), uint256(0xB0B0), uint256(0xC4A3)];
    address[3] public users;
    uint256 internal nonce;

    uint256 public saves;
    uint256 public withdrawals;
    uint256 public rebalances;
    FundRouter public router;
    address internal agent = makeAddr("agent");

    constructor() {
        setUpFixture();
        for (uint256 i; i < 3; ++i) {
            users[i] = vm.addr(pks[i]);
            _mintAndApprove(users[i], 1e30);
            vm.deal(users[i], 1e24);
        }
        registry.verify(users[0], 2071);
        registry.verify(users[1], 2030);

        router = new FundRouter(manager, address(vault), USDC, address(this));
        router.setPool(EURC, eurPool);
        router.setPool(ETH, ethPool);
        router.setPool(SPY, spyPool);
        router.setPool(QQQ, qqqPool);
        vault.setFundManagerConfig(glide, IFundRouter(address(router)), USDC, SPY, QQQ);
        vault.setManager(agent);
        vault.setRebalanceParams(0, 100);
    }

    /// The fund manager sells part of the most overweight asset for the most underweight one.
    function rebalance(uint256 v, uint256 frac) external {
        uint16 vintage = vintages[v % 2];
        (Currency sell, Currency buy, uint256 maxValue) = _pick(vintage);
        if (sell == buy || maxValue == 0) return;
        uint256 amount = vault.amountForValue(sell, maxValue * bound(frac, 1, 1000) / 1000);
        if (amount == 0) return;
        vm.prank(agent);
        try vault.rebalance(vintage, sell, buy, amount, "fuzz") {
            rebalances++;
        } catch {}
    }

    function _pick(uint16 vintage) internal view returns (Currency sell, Currency buy, uint256 maxValue) {
        (Currency[] memory cs, uint256[] memory values, uint256[] memory targets, uint256 nav) =
            vault.allocation(vintage);
        if (nav == 0) return (sell, buy, 0);
        (uint256 maxEx, uint256 maxSh) = (0, 0);
        for (uint256 i; i < cs.length; ++i) {
            uint256 t = nav * targets[i] / 10_000;
            if (values[i] > t && values[i] - t > maxEx) (sell, maxEx) = (cs[i], values[i] - t);
            if (t > values[i] && t - values[i] > maxSh) (buy, maxSh) = (cs[i], t - values[i]);
        }
        maxValue = maxEx < maxSh ? maxEx : maxSh;
    }

    function save(uint256 who, uint256 amount, uint256 v, uint8 kind) external {
        who = who % 3;
        uint16 vintage = vintages[v % 2];
        bytes memory data = signedHookData(pks[who], intent(users[who], uint16(bound(kind, 0, 500)), vintage, ++nonce));
        if (kind % 3 == 0) {
            swapIn(users[who], ethPool, ETH, bound(amount, 1e15, 50 ether), data);
        } else {
            Currency tokenIn = kind % 3 == 1 ? EURC : USDC;
            swapIn(users[who], eurPool, tokenIn, bound(amount, 1e6, 500_000e6), data);
        }
        saves++;
    }

    function botSwap(uint256 amount, bool eurIn) external {
        swapIn(bot, eurPool, eurIn ? EURC : USDC, bound(amount, 1e6, 2_000_000e6), "");
    }

    function withdraw(uint256 who, uint256 v, uint256 bps) external {
        who = who % 3;
        uint16 vintage = vintages[v % 2];
        PensionVault.Position memory p = vault.positionOf(users[who], vintage);
        if (p.contributionShares + p.cashbackShares == 0) return;
        vm.prank(users[who]);
        vault.withdraw(vintage, bound(bps, 1, 10_000), users[who]);
        withdrawals++;
    }

    function moveSpyPrice(uint256 price) external {
        spyFeed.setAnswer(int256(bound(price, 400e8, 800e8)));
    }

    function advanceClock(uint256 days_) external {
        clock.advance(bound(days_, 1, 3 * 365) * 1 days);
    }

    // views for the invariant contract
    function vaultAddr() external view returns (PensionVault) {
        return vault;
    }

    function hookAddr() external view returns (address) {
        return address(hook);
    }

    function vintageAt(uint256 i) external view returns (uint16) {
        return vintages[i];
    }
}

contract InvariantsTest is Test {
    Handler h;
    PensionVault vault;

    function setUp() public {
        h = new Handler();
        vault = h.vaultAddr();
        bytes4[] memory selectors = new bytes4[](6);
        selectors[0] = Handler.save.selector;
        selectors[1] = Handler.botSwap.selector;
        selectors[2] = Handler.withdraw.selector;
        selectors[3] = Handler.moveSpyPrice.selector;
        selectors[4] = Handler.advanceClock.selector;
        selectors[5] = Handler.rebalance.selector;
        targetSelector(FuzzSelector({addr: address(h), selectors: selectors}));
        targetContract(address(h));
    }

    /// Sum of members' shares = total shares of each vintage, so members' values add up to the vintage value.
    function invariant_sumOfSharesEqualsTotal() public view {
        for (uint256 v; v < 2; ++v) {
            uint16 vintage = h.vintageAt(v);
            uint256 sum;
            for (uint256 i; i < 3; ++i) {
                PensionVault.Position memory p = vault.positionOf(h.users(i), vintage);
                sum += p.contributionShares + p.cashbackShares;
            }
            assertEq(sum, vault.totalShares(vintage));
        }
    }

    /// Sum of members' values = vintage value (when it has members): nothing is unaccounted for.
    function invariant_sumOfValuesEqualsVaultValue() public view {
        for (uint256 v; v < 2; ++v) {
            uint16 vintage = h.vintageAt(v);
            if (vault.totalShares(vintage) == 0) continue;
            uint256 sum;
            for (uint256 i; i < 3; ++i) {
                (uint256 value,,,,,) = vault.breakdown(h.users(i), vintage);
                sum += value;
            }
            uint256 nav = vault.vintageValue(vintage);
            assertLe(sum, nav);
            assertApproxEqAbs(sum, nav, 3); // rounding of 3 positions
        }
    }

    /// Every vintage's holdings are backed by tokens actually held by the vault.
    function invariant_holdingsBackedByBalances() public view {
        Currency[] memory assets = vault.assets();
        for (uint256 a; a < assets.length; ++a) {
            uint256 sum = vault.holdings(h.vintageAt(0), assets[a]) + vault.holdings(h.vintageAt(1), assets[a]);
            assertEq(assets[a].balanceOf(address(vault)), sum);
        }
    }

    /// The fund router never keeps funds between calls.
    function invariant_routerHoldsNothing() public view {
        Currency[] memory assets = vault.assets();
        for (uint256 a; a < assets.length; ++a) {
            assertEq(assets[a].balanceOf(address(h.router())), 0);
        }
    }

    /// The hook never keeps funds.
    function invariant_hookHoldsNothing() public view {
        Currency[] memory assets = vault.assets();
        for (uint256 a; a < assets.length; ++a) {
            assertEq(assets[a].balanceOf(h.hookAddr()), 0);
        }
    }
}
