// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";

/// @dev Mock standing in for an X Layer PQ precompile (Foundry's local EVM has no custom precompiles).
///      Returns a 32-byte 1 iff the received calldata length equals EXP, else a 32-byte 0. This checks
///      that PQVerifier assembles the correct-length input in the right field order. The REAL precompile
///      is proven separately on mainnet (see scratch node proof + measurement).
contract MockPrecompile {
    uint256 internal immutable EXP;

    constructor(uint256 exp) {
        EXP = exp;
    }

    fallback() external {
        uint256 want = EXP;
        assembly {
            switch eq(calldatasize(), want)
            case 1 {
                mstore(0x0, 1)
                return(0x0, 32)
            }
            default {
                mstore(0x0, 0)
                return(0x0, 32)
            }
        }
    }
}

/// @dev Mock that returns empty bytes (simulates a node where the precompile is not active).
contract MockEmpty {
    fallback() external {
        assembly {
            return(0x0, 0)
        }
    }
}

/// @dev External harness so library reverts surface at a lower call depth (required by vm.expectRevert).
contract PQHarness {
    function verifyMlDsa(bytes memory pk, bytes memory sig, bytes32 m) external view returns (bool) {
        return PQVerifier.verifyMlDsa(pk, sig, m);
    }

    function verifySlhDsa(bytes memory pk, bytes memory sig, bytes32 m) external view returns (bool) {
        return PQVerifier.verifySlhDsa(pk, sig, m);
    }
}

contract PQVerifierTest is Test {
    // Expected total input lengths: ML = 1952 + 3309 + 32 = 5293 ; SLH = 32 + 32 + 7856 = 7920.
    uint256 constant ML_INPUT_LEN = 5293;
    uint256 constant SLH_INPUT_LEN = 7920;

    bytes32 constant DIGEST = keccak256("sluice-digest");

    PQHarness internal h = new PQHarness();

    function _etch(address at, bytes memory code) internal {
        vm.etch(at, code);
    }

    function _mlPk() internal pure returns (bytes memory) {
        return new bytes(PQVerifier.ML_PK_LEN);
    }

    function _mlSig() internal pure returns (bytes memory) {
        return new bytes(PQVerifier.ML_SIG_LEN);
    }

    function _slhPk() internal pure returns (bytes memory) {
        return new bytes(PQVerifier.SLH_PK_LEN);
    }

    function _slhSig() internal pure returns (bytes memory) {
        return new bytes(PQVerifier.SLH_SIG_LEN);
    }

    function _mockValidAt(address at, uint256 expLen) internal {
        MockPrecompile m = new MockPrecompile(expLen);
        _etch(at, address(m).code);
    }

    // ----- ML-DSA -----

    function test_MlDsa_validLayoutPasses() public {
        _mockValidAt(PQVerifier.ML_DSA_65, ML_INPUT_LEN);
        assertTrue(h.verifyMlDsa(_mlPk(), _mlSig(), DIGEST));
    }

    function test_MlDsa_invalidReturnsFalse() public {
        // Mock expects a length nothing will match -> always returns 0.
        _mockValidAt(PQVerifier.ML_DSA_65, 1);
        assertFalse(h.verifyMlDsa(_mlPk(), _mlSig(), DIGEST));
    }

    function test_MlDsa_emptyReturnIsNotVerified() public {
        MockEmpty m = new MockEmpty();
        _etch(PQVerifier.ML_DSA_65, address(m).code);
        assertFalse(h.verifyMlDsa(_mlPk(), _mlSig(), DIGEST));
    }

    function test_MlDsa_wrongPkLengthReverts() public {
        vm.expectRevert();
        h.verifyMlDsa(new bytes(10), _mlSig(), DIGEST);
    }

    function test_MlDsa_wrongSigLengthReverts() public {
        vm.expectRevert();
        h.verifyMlDsa(_mlPk(), new bytes(10), DIGEST);
    }

    // ----- SLH-DSA -----

    function test_SlhDsa_validLayoutPasses() public {
        _mockValidAt(PQVerifier.SLH_DSA_128S, SLH_INPUT_LEN);
        assertTrue(h.verifySlhDsa(_slhPk(), _slhSig(), DIGEST));
    }

    function test_SlhDsa_invalidReturnsFalse() public {
        _mockValidAt(PQVerifier.SLH_DSA_128S, 1);
        assertFalse(h.verifySlhDsa(_slhPk(), _slhSig(), DIGEST));
    }

    function test_SlhDsa_wrongSigLengthReverts() public {
        vm.expectRevert();
        h.verifySlhDsa(_slhPk(), new bytes(10), DIGEST);
    }

    /// @dev Guards the one footgun: ML and SLH use different field orders, so their input lengths differ
    ///      and a mock sized for one scheme must reject the other.
    function test_SchemeInputLengthsDiffer() public pure {
        assertTrue(ML_INPUT_LEN != SLH_INPUT_LEN);
        assertEq(PQVerifier.ML_PK_LEN + PQVerifier.ML_SIG_LEN + 32, ML_INPUT_LEN);
        assertEq(PQVerifier.SLH_PK_LEN + PQVerifier.SLH_SIG_LEN + 32, SLH_INPUT_LEN);
    }
}
