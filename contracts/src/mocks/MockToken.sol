// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title MockToken
/// @notice Testnet stand-in for tokenized assets (mSPY, mQQQ) and stablecoins (mUSDC, mEURC).
/// The owner mints freely; anyone can use the faucet, limited per call, so demo wallets can be funded.
/// TESTNET ONLY. Real tokenized ETFs (e.g. SPYon, QQQon) require KYC and live on mainnet.
contract MockToken is ERC20, Ownable {
    uint8 private immutable _decimals;
    uint256 public immutable faucetAmount;

    error FaucetTooMuch();

    constructor(string memory name_, string memory symbol_, uint8 decimals_, uint256 faucetAmount_, address owner_)
        ERC20(name_, symbol_)
        Ownable(owner_)
    {
        _decimals = decimals_;
        faucetAmount = faucetAmount_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    /// @notice Testnet faucet: up to `faucetAmount` per call.
    function faucet(address to, uint256 amount) external {
        if (amount > faucetAmount) revert FaucetTooMuch();
        _mint(to, amount);
    }
}
