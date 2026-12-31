// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IFusePolicy} from "../interfaces/ISluice.sol";

/// @title NativeFusePolicy
/// @notice The fuse-free fallback session-grant validator (guardrail #3 / "Option 2"). Enforces fixed
///         vault ceilings with no external call and no USDT0 fee. Deploy the vault pointed here if the live
///         Fusebox adapter is unavailable, without touching the vault.
contract NativeFusePolicy is IFusePolicy {
    uint128 public immutable maxDailyCap;
    uint128 public immutable maxPerTxCap;

    error GrantExceedsCeiling(uint128 dailyCap, uint128 perTxCap);

    constructor(uint128 _maxDailyCap, uint128 _maxPerTxCap) {
        maxDailyCap = _maxDailyCap;
        maxPerTxCap = _maxPerTxCap;
    }

    function checkSessionGrant(address, address, uint128 dailyCap, uint128 perTxCap) external view {
        if (dailyCap > maxDailyCap || perTxCap > maxPerTxCap || perTxCap > dailyCap) {
            revert GrantExceedsCeiling(dailyCap, perTxCap);
        }
    }
}
