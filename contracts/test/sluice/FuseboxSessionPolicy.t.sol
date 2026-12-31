// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FuseboxSessionPolicy, IFuseRegistry, IVaultRegistry} from "../../src/sluice/FuseboxSessionPolicy.sol";
import {ITapeoutProcessor} from "../../src/interfaces/ITapeout.sol";

contract MockVaultRegistry is IVaultRegistry {
    mapping(address => bool) public override isVault;

    function set(address a, bool v) external {
        isVault[a] = v;
    }
}

contract FuseboxSessionPolicyTest is Test {
    MockVaultRegistry reg;
    FuseboxSessionPolicy policy;

    function setUp() public {
        reg = new MockVaultRegistry();
        // unit 1e16 (0.01 OKB/bucket), maxDailyCap 2e18 -> ceilingQuant 200 (< 255). processor/registry are
        // never reached in these tests (the gate / constructor revert first), so dummy addresses are fine.
        policy = new FuseboxSessionPolicy(
            ITapeoutProcessor(address(0xDEAD)),
            IFuseRegistry(address(0xBEEF)),
            IVaultRegistry(address(reg)),
            1,
            15,
            1e16,
            2e18,
            1000,
            2e18
        );
    }

    function test_Constructor_derivesCeilingUnder255() public view {
        assertEq(policy.ceilingQuant(), 200);
        assertEq(policy.maxDailyCap(), 2e18);
        assertEq(policy.unit(), 1e16);
    }

    function test_checkSessionGrant_revertsForNonVault() public {
        // Audit #2: a stranger the factory never minted cannot loop checkSessionGrant to drain the sponsored
        // USDT0 pool. The gate reverts before any processor.eval or registry.charge.
        assertFalse(reg.isVault(address(this)));
        vm.expectRevert(FuseboxSessionPolicy.NotVault.selector);
        policy.checkSessionGrant(address(this), address(1), 1e17, 1e17);
    }

    function test_Constructor_rejectsSaturatingCeiling() public {
        // Audit #2: a unit so small the ceiling saturates the 255-bucket field is refused at construction, so a
        // saturated request-side value can never silently equal the ceiling.
        vm.expectRevert(FuseboxSessionPolicy.BadCeiling.selector);
        new FuseboxSessionPolicy(
            ITapeoutProcessor(address(0xDEAD)),
            IFuseRegistry(address(0xBEEF)),
            IVaultRegistry(address(reg)),
            1,
            15,
            1, // unit = 1 wei -> maxDailyCap/unit saturates past 255 buckets
            1000,
            1000,
            2e18
        );
    }
}
