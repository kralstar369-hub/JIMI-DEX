// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {JIMI} from "../contracts/JIMI.sol";

contract JIMITest {
    uint256 private constant SUPPLY = 1_000_000_000 * 10 ** 18;

    function testFixedSupplyAssignedToDeployer() public {
        JIMI token = new JIMI();
        require(token.totalSupply() == SUPPLY, "wrong fixed supply");
        require(token.balanceOf(address(this)) == SUPPLY, "deployer did not receive supply");
    }

    function testTransferMovesTokens() public {
        JIMI token = new JIMI();
        address recipient = address(0xBEEF);
        token.transfer(recipient, 123 ether);
        require(token.balanceOf(recipient) == 123 ether, "recipient balance mismatch");
        require(token.balanceOf(address(this)) == SUPPLY - 123 ether, "sender balance mismatch");
    }

    function testApproveAndTransferFrom() public {
        JIMI token = new JIMI();
        address recipient = address(0xBEEF);
        SpenderHarness harness = new SpenderHarness();
        token.approve(address(harness), 50 ether);
        require(token.allowance(address(this), address(harness)) == 50 ether, "allowance mismatch");
        harness.pull(token, address(this), recipient, 50 ether);
        require(token.balanceOf(recipient) == 50 ether, "transferFrom failed");
        require(token.allowance(address(this), address(harness)) == 0, "allowance not spent");
    }

    function testTransferFromWithoutAllowanceReverts() public {
        JIMI token = new JIMI();
        SpenderHarness harness = new SpenderHarness();
        bool reverted = false;
        try harness.pull(token, address(this), address(0xBEEF), 1) {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "expected allowance revert");
    }

    function testTransferBeyondBalanceReverts() public {
        JIMI token = new JIMI();
        bool reverted = false;
        try token.transfer(address(0xBEEF), SUPPLY + 1) {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "expected insufficient balance revert");
    }
}

contract SpenderHarness {
    function pull(JIMI token, address from, address to, uint256 amount) external {
        token.transferFrom(from, to, amount);
    }
}
