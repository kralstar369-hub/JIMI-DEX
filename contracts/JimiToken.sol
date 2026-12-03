
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract JimiToken {
    string public constant name = "Jimi";
    string public constant symbol = "JIMI";
    uint8 public constant decimals = 18;

    uint256 public constant totalSupply = 1_000_000_000 * 10**18;

    uint256 public constant REWARD_SUPPLY = 200_000_000 * 10**18;
    uint256 public constant PUBLIC_SUPPLY = 800_000_000 * 10**18;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(address rewardWallet) {
        require(rewardWallet != address(0), "Invalid reward wallet");
        require(rewardWallet != msg.sender, "Wallets must be different");

        balanceOf[msg.sender] = PUBLIC_SUPPLY;
        balanceOf[rewardWallet] = REWARD_SUPPLY;

        emit Transfer(address(0), msg.sender, PUBLIC_SUPPLY);
        emit Transfer(address(0), rewardWallet, REWARD_SUPPLY);
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        require(spender != address(0), "Invalid spender");

        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(
        address from,
        address to,
        uint256 amount
    ) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];

        if (allowed != type(uint256).max) {
            require(allowed >= amount, "Allowance exceeded");
            allowance[from][msg.sender] = allowed - amount;
            emit Approval(from, msg.sender, allowance[from][msg.sender]);
        }

        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "Invalid recipient");
        require(balanceOf[from] >= amount, "Insufficient balance");

        balanceOf[from] -= amount;
        balanceOf[to] += amount;

        emit Transfer(from, to, amount);
    }
}
