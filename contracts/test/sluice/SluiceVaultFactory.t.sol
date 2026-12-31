// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SluiceVaultFactory} from "../../src/sluice/SluiceVaultFactory.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {IWETH9, IV2Factory, IFusePolicy} from "../../src/sluice/interfaces/ISluice.sol";
import {MockWOKB, MockV2Factory, MockFusePolicy} from "./SluiceMocks.sol";

contract SluiceVaultFactoryTest is Test {
    MockWOKB wokb;
    MockV2Factory dex;
    MockFusePolicy policy;
    SluiceVaultFactory factory;

    event VaultCreated(
        address indexed vault,
        address indexed creator,
        bytes32 indexed slhRootPk,
        bytes32 mldsaPkHash,
        address canary,
        address policy
    );

    function setUp() public {
        wokb = new MockWOKB();
        dex = new MockV2Factory();
        policy = new MockFusePolicy();
        factory = new SluiceVaultFactory(IWETH9(address(wokb)), IV2Factory(address(dex)), 997, 1000, address(0xFEE), 25);
    }

    function test_CreateVault_wiresConfigAndTelemetry() public {
        bytes32 ml = keccak256("ml-key");
        bytes32 slh = keccak256("slh-key");
        address canary = address(0xCA11);

        address vaultAddr = factory.createVault(IFusePolicy(address(policy)), 50e18, 500, canary, ml, slh);

        // Telemetry a dashboard reads straight from storage.
        assertEq(factory.vaultCount(), 1);
        assertEq(factory.allVaults(0), vaultAddr);
        assertEq(factory.vaultsOfCount(address(this)), 1);
        assertEq(factory.vaultsOf(address(this))[0], vaultAddr);

        // Vault carries the shared DEX config + the caller's PQ params.
        QuantumSessionVault v = QuantumSessionVault(payable(vaultAddr));
        assertEq(address(v.quoteToken()), address(wokb));
        assertEq(address(v.factory()), address(dex));
        assertEq(v.feeNum(), 997);
        assertEq(v.feeDen(), 1000);
        assertEq(address(v.fusePolicy()), address(policy));
        assertEq(v.hotCap(), 50e18);
        assertEq(v.canary(), canary);
        assertEq(v.mldsaPkHash(), ml);
        assertEq(v.slhRootPk(), slh);
        assertEq(v.skimBps(), 500); // riffle skim flows from the factory into every vault
        assertEq(v.feeRecipient(), address(0xFEE));
        assertEq(v.protocolFeeBps(), 25);
        assertTrue(factory.isVault(vaultAddr)); // registered so the Fusebox session policy accepts it
    }

    function test_CreateVault_emitsEvent() public {
        bytes32 ml = keccak256("ml2");
        bytes32 slh = keccak256("slh2");
        address canary = address(0xBEEF);
        // vault address unknown ahead of time: don't check topic1.
        vm.expectEmit(false, true, true, true);
        emit VaultCreated(address(0), address(this), slh, ml, canary, address(policy));
        factory.createVault(IFusePolicy(address(policy)), 1e18, 500, canary, ml, slh);
    }

    function test_CreateVault_multipleAndPerCreator() public {
        factory.createVault(IFusePolicy(address(policy)), 1e18, 0, address(0), keccak256("a"), keccak256("b"));
        factory.createVault(IFusePolicy(address(policy)), 2e18, 0, address(0), keccak256("c"), keccak256("d"));
        assertEq(factory.vaultCount(), 2);

        vm.prank(address(0xA11CE));
        factory.createVault(IFusePolicy(address(policy)), 3e18, 0, address(0), keccak256("e"), keccak256("f"));
        assertEq(factory.vaultCount(), 3);
        assertEq(factory.vaultsOfCount(address(this)), 2);
        assertEq(factory.vaultsOfCount(address(0xA11CE)), 1);
    }

    function test_BadFeeReverts() public {
        vm.expectRevert(SluiceVaultFactory.BadFee.selector);
        new SluiceVaultFactory(IWETH9(address(wokb)), IV2Factory(address(dex)), 1001, 1000, address(0xFEE), 25);
        vm.expectRevert(SluiceVaultFactory.BadFee.selector);
        new SluiceVaultFactory(IWETH9(address(wokb)), IV2Factory(address(dex)), 997, 1000, address(0xFEE), 101);
        vm.expectRevert(SluiceVaultFactory.BadFee.selector);
        new SluiceVaultFactory(IWETH9(address(wokb)), IV2Factory(address(dex)), 997, 1000, address(0), 25);
    }

    function test_BadSkimReverts() public {
        // Skim is now a per-vault argument, validated on each createVault.
        vm.expectRevert(SluiceVaultFactory.BadSkim.selector);
        factory.createVault(IFusePolicy(address(policy)), 1e18, 10_001, address(0), keccak256("x"), keccak256("y"));
    }

    function test_EmptyKeysRevert() public {
        // A vault whose cold key is empty could never be opened again.
        vm.expectRevert(SluiceVaultFactory.BadPqKey.selector);
        factory.createVault(IFusePolicy(address(policy)), 1e18, 0, address(0), keccak256("a"), bytes32(0));
        vm.expectRevert(SluiceVaultFactory.BadPqKey.selector);
        factory.createVault(IFusePolicy(address(policy)), 1e18, 0, address(0), bytes32(0), keccak256("b"));
    }

    function test_PerVaultSkim_isEnforced() public {
        // Screen 1's profit-ratchet control: each vault carries its own on-chain skim.
        address a =
            factory.createVault(IFusePolicy(address(policy)), 1e18, 250, address(0), keccak256("a"), keccak256("b"));
        address b =
            factory.createVault(IFusePolicy(address(policy)), 1e18, 900, address(0), keccak256("c"), keccak256("d"));
        assertEq(QuantumSessionVault(payable(a)).skimBps(), 250);
        assertEq(QuantumSessionVault(payable(b)).skimBps(), 900);
    }
}
