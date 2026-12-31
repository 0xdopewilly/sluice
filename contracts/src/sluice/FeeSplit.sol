// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title FeeSplit
/// @notice Holds the protocol fee of every vault one partner brought, and shares it. A vault only ever does a
///         plain WOKB transfer to this address, so nothing here can make a vault's sale fail. Paying out is a
///         separate call that anyone may send, and the shares cannot be changed by anyone.
contract FeeSplit {
    using SafeERC20 for IERC20;

    IERC20 public immutable token; // WOKB
    address public immutable partner; // address(0) for vaults nobody referred
    address public immutable treasury;
    uint256 public immutable partnerBps; // the partner's share of what arrives here

    uint256 public totalPaid; // everything paid out so far, both shares

    event Paid(address indexed partner, uint256 toPartner, uint256 toTreasury);

    error NothingToPay();
    error BadShare();

    constructor(IERC20 _token, address _partner, address _treasury, uint256 _partnerBps) {
        if (_partnerBps > 10_000 || (_partner == address(0) && _partnerBps != 0)) revert BadShare();
        token = _token;
        partner = _partner;
        treasury = _treasury;
        partnerBps = _partnerBps;
    }

    /// @notice Send each side its share of what is here now. The odd wei goes to the treasury.
    function pay() external returns (uint256 toPartner, uint256 toTreasury) {
        uint256 all = token.balanceOf(address(this));
        if (all == 0) revert NothingToPay();
        toPartner = all * partnerBps / 10_000;
        toTreasury = all - toPartner;
        totalPaid += all;
        emit Paid(partner, toPartner, toTreasury);
        if (toPartner != 0) token.safeTransfer(partner, toPartner);
        if (toTreasury != 0) token.safeTransfer(treasury, toTreasury);
    }

    /// @notice Everything that ever arrived: paid out plus still waiting.
    function received() external view returns (uint256) {
        return totalPaid + token.balanceOf(address(this));
    }
}
