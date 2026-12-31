// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IQuantumCanary} from "./interfaces/ISluice.sol";

/// @title DemoQuantumCanary
/// @notice DEMO ONLY. A canary the owner can trip and reset at will, to rehearse the quantum-failover UX on
///         a testnet or a live demo without actually breaking secp256k1. It carries NO cryptographic
///         guarantee and must never be used to protect real funds; production vaults use
///         {MainnetQuantumCanary}.
contract DemoQuantumCanary is IQuantumCanary {
    address public immutable owner;
    bool public tripped;

    event Tripped();
    event Reset();

    error NotOwner();

    constructor() {
        owner = msg.sender;
    }

    function trip() external {
        if (msg.sender != owner) revert NotOwner();
        tripped = true;
        emit Tripped();
    }

    function reset() external {
        if (msg.sender != owner) revert NotOwner();
        tripped = false;
        emit Reset();
    }
}
