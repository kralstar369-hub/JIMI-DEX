// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "https://github.com/OpenZeppelin/openzeppelin-contracts/blob/v5.0.2/contracts/token/ERC20/ERC20.sol";

contract JimiToken is ERC20 {
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 * 10**18;
    uint256 public constant REWARD_SUPPLY = 200_000_000 * 10**18;
    uint256 public constant PUBLIC_SUPPLY = 800_000_000 * 10**18;

    constructor(address publicWallet, address rewardWallet)
        ERC20("Jimi", "JIMI")
    {
        require(publicWallet != address(0), "Invalid public wallet");
        require(rewardWallet != address(0), "Invalid reward wallet");
        require(publicWallet != rewardWallet, "Wallets must be different");

        _mint(publicWallet, PUBLIC_SUPPLY);
        _mint(rewardWallet, REWARD_SUPPLY);
    }
}
