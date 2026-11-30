// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Fixture} from "./utils/Fixture.sol";
import {V4Quoter} from "@uniswap/v4-periphery/src/lens/V4Quoter.sol";
import {IV4Quoter} from "@uniswap/v4-periphery/src/interfaces/IV4Quoter.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PensionVault} from "../src/PensionVault.sol";

/// @notice "The hook never changes the swap price": the V4 Quoter, run with the same hookData,
/// returns exactly what the swap then pays out (our answer to the debate about malicious hooks).
contract QuoteEqualsExecutionTest is Fixture {
    V4Quoter quoter;

    function setUp() public {
        setUpFixture();
        quoter = new V4Quoter(manager);
        registry.verify(maria, VINTAGE);
    }

    function _quote(PoolKey memory key, Currency tokenIn, uint256 amountIn, bytes memory hookData)
        internal
        returns (uint256 out)
    {
        (out,) = quoter.quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams({
                poolKey: key,
                zeroForOne: tokenIn == key.currency0,
                exactAmount: uint128(amountIn),
                hookData: hookData
            })
        );
    }

    function testFuzz_quoteEqualsExecution_member(uint256 amount, bool eurIn) public {
        amount = bound(amount, 1e6, 200_000e6);
        Currency tokenIn = eurIn ? EURC : USDC;
        bytes memory data = mariaData(1);
        uint256 quoted = _quote(eurPool, tokenIn, amount, data);
        uint256 executed = amountOut(swapIn(maria, eurPool, tokenIn, amount, data), eurPool, tokenIn);
        assertEq(quoted, executed);
        assertGt(vault.totalShares(VINTAGE), 0);
    }

    function testFuzz_quoteEqualsExecution_noHookData(uint256 amount) public {
        amount = bound(amount, 1e6, 200_000e6);
        uint256 quoted = _quote(eurPool, EURC, amount, "");
        assertEq(quoted, amountOut(swapIn(bot, eurPool, EURC, amount, ""), eurPool, EURC));
    }

    function testFuzz_quoteEqualsExecution_eth(uint256 amount) public {
        amount = bound(amount, 1e15, 100 ether);
        bytes memory data = mariaData(1);
        uint256 quoted = _quote(ethPool, ETH, amount, data);
        assertEq(quoted, amountOut(swapIn(maria, ethPool, ETH, amount, data), ethPool, ETH));
    }

    /// Withdrawn event (FR10) with gross, penalty, forfeited.
    function test_withdrawnEvent() public {
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
        clock.advance(2 * 365 days);
        PensionVault.WithdrawPreview memory w = vault.previewWithdraw(maria, VINTAGE, 10_000);
        vm.expectEmit(true, false, false, true, address(vault));
        emit PensionVault.Withdrawn(maria, w.grossValue, w.penaltyValue, w.forfeitedValue);
        vm.prank(maria);
        vault.withdraw(VINTAGE, 10_000, maria);
        assertGt(w.forfeitedValue, 0);
        assertGt(w.penaltyValue, 0);
    }
}

/// @notice Gas: the same swap without saving, with saving, and with saving + cashback.
/// Run `forge snapshot --match-contract GasTest` to refresh .gas-snapshot.
contract GasTest is Fixture {
    function setUp() public {
        setUpFixture();
        // warm up the pools so the numbers compare like for like
        swapIn(bot, eurPool, EURC, 1_000e6, "");
        swapIn(maria, eurPool, EURC, 1_000e6, mariaData(100));
    }

    function test_gas_swap_plain() public {
        swapIn(bot, eurPool, EURC, 2_500e6, "");
    }

    function test_gas_swap_withSaving() public {
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
    }

    function test_gas_swap_withSavingAndCashback() public {
        vm.pauseGasMetering();
        registry.verify(maria, VINTAGE);
        vm.resumeGasMetering();
        swapIn(maria, eurPool, EURC, 2_500e6, mariaData(1));
    }

    function test_gas_swap_usdcIn_withSaving() public {
        swapIn(maria, eurPool, USDC, 2_500e6, mariaData(1));
    }
}
