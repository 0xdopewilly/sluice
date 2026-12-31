// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title PQVerifier
/// @notice Thin wrapper over X Layer's native post-quantum signature-verification precompiles, live on
///         X Layer mainnet (chain 196). Two NIST schemes are supported:
///           - ML-DSA-65        (FIPS 204) at 0x786c...0100: input pk(1952) ++ sig(3309) ++ msg
///           - SLH-DSA-SHA2-128s (FIPS 205) at 0x786c...0101: input pk(32)   ++ msg(32)   ++ sig(7856)
///         Note the field order differs between the two schemes. `message` is the 32-byte digest signed.
///         Each precompile returns a 32-byte word: 0x..01 valid, 0x..00 invalid. An empty return means the
///         precompile is not active on the node, which we treat as "not verified".
/// @dev    Verified Dec 30 2026 by live eth_call: valid @noble/post-quantum signatures return 0x..01 and
///         any tampered sig/msg returns 0x..00. Exec gas: ML-DSA 9000 + 6*ceil(msg/32); SLH-DSA flat 30000.
library PQVerifier {
    // Precompile addresses (EIP-55 checksummed; the bytes spell "xlayer" + 0x0100 / 0x0101).
    address internal constant ML_DSA_65 = 0x786C617965720000000000000000000000000100;
    address internal constant SLH_DSA_128S = 0x786C617965720000000000000000000000000101;

    uint256 internal constant ML_PK_LEN = 1952;
    uint256 internal constant ML_SIG_LEN = 3309;
    uint256 internal constant SLH_PK_LEN = 32;
    uint256 internal constant SLH_SIG_LEN = 7856;

    error BadMlDsaLengths(uint256 pkLen, uint256 sigLen);
    error BadSlhDsaLengths(uint256 pkLen, uint256 sigLen);

    /// @notice Verify an ML-DSA-65 signature over `message` (a 32-byte digest).
    function verifyMlDsa(bytes memory pk, bytes memory sig, bytes32 message) internal view returns (bool) {
        if (pk.length != ML_PK_LEN || sig.length != ML_SIG_LEN) revert BadMlDsaLengths(pk.length, sig.length);
        // Layout: pk ++ sig ++ msg
        return _staticVerify(ML_DSA_65, abi.encodePacked(pk, sig, message));
    }

    /// @notice Verify an SLH-DSA-SHA2-128s signature over `message` (a 32-byte digest).
    function verifySlhDsa(bytes memory pk, bytes memory sig, bytes32 message) internal view returns (bool) {
        if (pk.length != SLH_PK_LEN || sig.length != SLH_SIG_LEN) revert BadSlhDsaLengths(pk.length, sig.length);
        // Layout: pk ++ msg ++ sig  (field order differs from ML-DSA)
        return _staticVerify(SLH_DSA_128S, abi.encodePacked(pk, message, sig));
    }

    function _staticVerify(address precompile, bytes memory input) private view returns (bool ok) {
        (bool success, bytes memory ret) = precompile.staticcall(input);
        ok = success && ret.length == 32 && uint256(bytes32(ret)) == 1;
    }
}
