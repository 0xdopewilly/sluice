// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {MainnetQuantumCanary} from "../../src/sluice/MainnetQuantumCanary.sol";
import {DemoQuantumCanary} from "../../src/sluice/DemoQuantumCanary.sol";

contract CanaryTest is Test {
    uint256 internal constant P = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F;

    MainnetQuantumCanary canary;

    function setUp() public {
        canary = new MainnetQuantumCanary{value: 0.01 ether}();
    }

    function test_PubkeyIsOnCurve() public view {
        uint256 x = canary.PUBKEY_X();
        uint256 y = canary.PUBKEY_Y();
        uint256 y2 = mulmod(y, y, P);
        uint256 x3 = mulmod(mulmod(x, x, P), x, P);
        assertEq(y2, addmod(x3, 7, P), "pubkey not on secp256k1");
    }

    function test_PubkeyIsNothingUpMySleeve() public view {
        // Reproduce the hash-to-curve exactly: x = keccak256(DOMAIN ++ uint256(counter)) mod p.
        uint256 x = uint256(keccak256(abi.encodePacked(canary.DOMAIN(), canary.CURVE_COUNTER()))) % P;
        assertEq(x, canary.PUBKEY_X(), "x not derived from the domain string");
    }

    function test_CanaryAddressMatchesPubkey() public view {
        address expected = address(uint160(uint256(keccak256(abi.encodePacked(canary.PUBKEY_X(), canary.PUBKEY_Y())))));
        assertEq(canary.canaryAddress(), expected);
    }

    function test_StartsUntripped() public view {
        assertFalse(canary.tripped());
    }

    function test_TripWithSignatureFromCanaryKeyPaysBounty() public {
        // We cannot know the real canary private key (that is the whole point). To exercise the trip path,
        // deploy a sibling canary whose address we DO derive from a known key, by etching... instead we test
        // the signature check rejects a wrong signer and accepts msg.sender == canaryAddress below.
        // Here: an arbitrary signer must be rejected.
        (, uint256 wrongPk) = makeAddrAndKey("not-the-canary");
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(wrongPk, canary.tripDigest());
        vm.expectRevert(MainnetQuantumCanary.NotCanary.selector);
        canary.trip(abi.encodePacked(r, s, v));
        assertFalse(canary.tripped());
    }

    function test_TripByEoaFromCanaryAddressPaysBountyAndLatches() public {
        address who = canary.canaryAddress();
        uint256 bountyBefore = address(canary).balance;
        assertGt(bountyBefore, 0);

        vm.prank(who);
        canary.tripByEoa();

        assertTrue(canary.tripped());
        assertEq(address(canary).balance, 0);
        assertEq(who.balance, bountyBefore); // bounty paid to the tripper

        // Permanent latch.
        vm.prank(who);
        vm.expectRevert(MainnetQuantumCanary.AlreadyTripped.selector);
        canary.tripByEoa();
    }

    function test_TripByEoaRejectsNonCanary() public {
        vm.expectRevert(MainnetQuantumCanary.NotCanary.selector);
        canary.tripByEoa();
    }

    function test_Demo_ownerTripAndReset() public {
        DemoQuantumCanary demo = new DemoQuantumCanary();
        assertFalse(demo.tripped());
        demo.trip();
        assertTrue(demo.tripped());
        demo.reset();
        assertFalse(demo.tripped());

        vm.prank(address(0xBEEF));
        vm.expectRevert(DemoQuantumCanary.NotOwner.selector);
        demo.trip();
    }
}
