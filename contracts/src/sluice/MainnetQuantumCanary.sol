// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IQuantumCanary} from "./interfaces/ISluice.sol";

/// @title MainnetQuantumCanary
/// @notice A cryptographically meaningful quantum early-warning tripwire.
///
///         An ordinary unused Ethereum address exposes only keccak256(pubkey); Shor's algorithm has nothing
///         to attack because the public key itself is hidden. To build a real canary we therefore PUBLISH the
///         uncompressed (x, y) secp256k1 public key on chain. The matching private key is unknown to everyone
///         (the point is a nothing-up-my-sleeve hash-to-curve of a fixed domain string, so nobody chose it and
///         nobody knows its discrete log). The ONLY way to produce a signature from it, or to send a tx from
///         its address, is to recover the private key from the public key, which is exactly what a
///         cryptographically relevant quantum computer running Shor's algorithm would do.
///
///         A tiny OKB bounty makes it economically rational for the first party to break secp256k1 to claim it
///         here, publicly and permanently flipping {tripped}. Every QuantumSessionVault watching this canary
///         then freezes its ECDSA (hot/warm) paths, while the post-quantum cold paths stay open to evacuate.
///
/// @dev    The pubkey is a hash-to-curve of "SLUICE_QUANTUM_CANARY_V1": x = keccak256(DOMAIN ++ uint256(i))
///         mod p for the smallest i whose x gives an on-curve point (i = 2), with the even-parity y. The
///         constructor re-proves y^2 == x^3 + 7 (mod p) on chain, and derives canaryAddress = keccak256(x||y)[12:].
contract MainnetQuantumCanary is IQuantumCanary {
    /// @notice secp256k1 field prime p.
    uint256 internal constant P = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F;

    string public constant DOMAIN = "SLUICE_QUANTUM_CANARY_V1";
    uint256 public constant CURVE_COUNTER = 2;

    /// @notice Nothing-up-my-sleeve public key (uncompressed, even y). Discrete log unknown to all.
    uint256 public constant PUBKEY_X = 0x3ad7d8c7072ddca0f83cae2ebf47b5ca769ea7ae6935bdc1ffbc91400900c56e;
    uint256 public constant PUBKEY_Y = 0x09a61a279990f1b60acd1b2356dee4b6735495f611af2057131f97195f332068;

    /// @notice The EOA controlled by (and only by) whoever recovers the canary private key.
    address public immutable canaryAddress;

    bool public tripped;

    event Tripped(address indexed by, uint256 bounty);
    event Funded(address indexed from, uint256 amount);

    error OffCurve();
    error AlreadyTripped();
    error NotCanary();
    error BountySendFailed();

    constructor() payable {
        // Prove the stored pubkey is genuinely on secp256k1: y^2 == x^3 + 7 (mod p).
        uint256 y2 = mulmod(PUBKEY_Y, PUBKEY_Y, P);
        uint256 x3 = mulmod(mulmod(PUBKEY_X, PUBKEY_X, P), PUBKEY_X, P);
        if (y2 != addmod(x3, 7, P)) revert OffCurve();
        // Ethereum address derivation from an uncompressed pubkey: keccak256(x || y)[12:].
        canaryAddress = address(uint160(uint256(keccak256(abi.encodePacked(PUBKEY_X, PUBKEY_Y)))));
    }

    /// @notice The 32-byte message the recovered canary key must sign to claim the bounty via {trip}.
    function tripDigest() public view returns (bytes32) {
        return keccak256(abi.encode("SLUICE_QUANTUM_CANARY_TRIP_V1", block.chainid, address(this)));
    }

    /// @notice Trip by presenting an ECDSA signature over {tripDigest} from the canary key. Producing this
    ///         signature requires the private key, which requires breaking secp256k1. Pays out the bounty.
    function trip(bytes calldata sig) external {
        if (tripped) revert AlreadyTripped();
        if (ECDSA.recover(tripDigest(), sig) != canaryAddress) revert NotCanary();
        _trip();
    }

    /// @notice Trip by sending a transaction directly from the canary EOA (equally proves key recovery).
    function tripByEoa() external {
        if (tripped) revert AlreadyTripped();
        if (msg.sender != canaryAddress) revert NotCanary();
        _trip();
    }

    function _trip() internal {
        tripped = true;
        uint256 bounty = address(this).balance;
        emit Tripped(msg.sender, bounty);
        if (bounty > 0) {
            (bool ok,) = msg.sender.call{value: bounty}("");
            if (!ok) revert BountySendFailed();
        }
    }

    /// @notice Anyone may top up the bounty.
    receive() external payable {
        emit Funded(msg.sender, msg.value);
    }
}
