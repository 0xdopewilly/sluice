// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SluicePartnerFactory} from "../../src/sluice/SluicePartnerFactory.sol";
import {FeeSplit} from "../../src/sluice/FeeSplit.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IWETH9, IV2Factory, IFusePolicy} from "../../src/sluice/interfaces/ISluice.sol";
import {
    MockWOKB,
    MockMeme,
    MockV2Factory,
    MockV2Pair,
    MockFusePolicy,
    MockPrecompile,
    grantFor
} from "./SluiceMocks.sol";

/// @dev A partner that refuses native coins and has no code path for tokens. It must not matter.
contract StubbornPartner {
    receive() external payable {
        revert("no");
    }
}

contract SluicePartnerFactoryTest is Test {
    MockWOKB wokb;
    MockMeme meme;
    MockV2Factory dex;
    MockFusePolicy policy;
    SluicePartnerFactory factory;
    address treasury = makeAddr("treasury");
    address app = makeAddr("trading app");
    address trader = makeAddr("trader");
    address key;
    uint256 pk;
    uint64 nonce;

    function setUp() public {
        vm.warp(1_800_000_000);
        wokb = new MockWOKB();
        meme = new MockMeme("Real", "REAL");
        dex = new MockV2Factory();
        policy = new MockFusePolicy();
        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        factory = _factory(25, 5000);
        MockV2Pair p = new MockV2Pair(address(meme), address(wokb));
        dex.setPair(address(meme), address(wokb), address(p));
        meme.mint(address(p), 1_000_000e18);
        wokb.mint(address(p), 1_000e18);
        p.sync();
        (key, pk) = makeAddrAndKey("bot");
    }

    function _factory(uint256 fee, uint256 share) internal returns (SluicePartnerFactory) {
        return
            new SluicePartnerFactory(IWETH9(address(wokb)), IV2Factory(address(dex)), 997, 1000, treasury, fee, share);
    }

    function _vault(address partner) internal returns (QuantumSessionVault) {
        vm.prank(trader);
        return QuantumSessionVault(
            payable(factory.createVault(
                    IFusePolicy(address(policy)),
                    50e18,
                    2000,
                    address(0),
                    keccak256(new bytes(PQVerifier.ML_PK_LEN)),
                    keccak256("slh"),
                    partner
                ))
        );
    }

    /// A real sale through the vault. Returns the WOKB the pool paid.
    function _sell(QuantumSessionVault v, uint256 amount) internal returns (uint256 paid) {
        v.registerSession(
            new bytes(PQVerifier.ML_PK_LEN),
            new bytes(PQVerifier.ML_SIG_LEN),
            grantFor(key, 20e18, 20e18, address(meme), 0, type(uint128).max),
            type(uint64).max
        );
        meme.mint(address(v), amount);
        QuantumSessionVault.SwapOrder memory o =
            QuantumSessionVault.SwapOrder(1, address(meme), uint128(amount), 0, ++nonce, type(uint64).max);
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(pk, v.hashSwapOrder(o));
        address pool = dex.getPair(address(meme), address(wokb));
        uint256 before = wokb.balanceOf(pool);
        v.executeSession(o, abi.encodePacked(r, s, vv));
        paid = before - wokb.balanceOf(pool);
    }

    function test_partnerKeepsHalfOfTheFeeOfARealSale() public {
        QuantumSessionVault v = _vault(app);
        FeeSplit split = factory.splitOf(app);
        assertEq(v.feeRecipient(), address(split));
        uint256 fee = _sell(v, 10_000e18) * 25 / 10_000;
        assertGt(fee, 0);
        assertEq(split.received(), fee);
        assertEq(factory.feesReceived(0, 10), fee);

        vm.prank(makeAddr("anybody")); // nobody needs permission to pay it out
        split.pay();
        assertEq(wokb.balanceOf(app), fee / 2);
        assertEq(wokb.balanceOf(treasury), fee - fee / 2);
        assertEq(split.received(), fee, "the running total survives a payout");
        assertEq(split.totalPaid(), fee);
        vm.expectRevert(FeeSplit.NothingToPay.selector);
        split.pay();
    }

    function test_traderPaysTheSameWithOrWithoutAPartner() public {
        uint256 snap = vm.snapshotState();
        QuantumSessionVault a = _vault(app);
        _sell(a, 10_000e18);
        uint256 withPartner = wokb.balanceOf(address(a));
        vm.revertToState(snap);
        QuantumSessionVault b = _vault(address(0));
        _sell(b, 10_000e18);
        assertEq(wokb.balanceOf(address(b)), withPartner);
        FeeSplit house = factory.splitOf(address(0));
        uint256 fee = house.received();
        house.pay();
        assertEq(wokb.balanceOf(treasury), fee, "with no partner, all of it is ours");
    }

    function test_onePartnerHasOneSplitAndItsOwnList() public {
        QuantumSessionVault a = _vault(app);
        QuantumSessionVault b = _vault(app);
        QuantumSessionVault c = _vault(makeAddr("other app"));
        assertEq(a.feeRecipient(), b.feeRecipient());
        assertTrue(a.feeRecipient() != c.feeRecipient());
        assertEq(factory.splitCount(), 3); // house, app, other app
        assertEq(factory.broughtBy(app).length, 2);
        assertEq(factory.broughtBy(app)[1], address(b));
        assertEq(factory.vaultsOf(trader).length, 3);
        assertEq(factory.vaultCount(), 3);
        assertTrue(factory.isVault(address(c)));
        assertFalse(factory.isVault(app));
        assertEq(factory.broughtBy(address(0)).length, 0);
    }

    /// A partner that cannot or will not take part never stops a sale, and never stops our share.
    function test_partnerCannotBlockASale() public {
        address stub = address(new StubbornPartner());
        QuantumSessionVault v = _vault(stub);
        uint256 fee = _sell(v, 10_000e18) * 25 / 10_000;
        factory.splitOf(stub).pay();
        assertEq(wokb.balanceOf(treasury), fee - fee / 2);
        assertEq(wokb.balanceOf(stub), fee / 2);
    }

    /// A partner holds no key: it can reach neither chamber of a vault it brought.
    function test_partnerHasNoPowerOverTheVault() public {
        QuantumSessionVault v = _vault(app);
        vm.deal(address(this), 1e18);
        v.depositColdNative{value: 1e18}();
        vm.startPrank(app);
        vm.expectRevert();
        v.coldSweep("", "", app, address(wokb), 1e18, false, type(uint64).max);
        vm.expectRevert();
        v.mlDsaWithdrawHot("", "", app, 1, false, type(uint64).max);
        vm.expectRevert();
        v.mlDsaKillSwitch("", "", type(uint64).max);
        vm.stopPrank();
        assertEq(v.coldBalance(), 1e18);
    }

    function test_badSettingsAreRefused() public {
        vm.expectRevert(SluicePartnerFactory.BadFee.selector);
        _factory(101, 5000);
        vm.expectRevert(SluicePartnerFactory.BadFee.selector);
        _factory(0, 5000);
        vm.expectRevert(SluicePartnerFactory.BadFee.selector);
        _factory(25, 10_001);
        vm.expectRevert(SluicePartnerFactory.ZeroAddress.selector);
        new SluicePartnerFactory(IWETH9(address(wokb)), IV2Factory(address(dex)), 997, 1000, address(0), 25, 5000);
        vm.expectRevert(FeeSplit.BadShare.selector);
        new FeeSplit(IERC20(address(wokb)), address(0), treasury, 1);
        vm.expectRevert(QuantumSessionVault.BadPqKey.selector); // an unsweepable vault is still impossible
        factory.createVault(IFusePolicy(address(policy)), 1, 0, address(0), bytes32(0), keccak256("slh"), app);
        vm.expectRevert(QuantumSessionVault.BadSkim.selector);
        factory.createVault(IFusePolicy(address(policy)), 1, 10_001, address(0), keccak256("a"), keccak256("b"), app);
    }

    function testFuzz_splitNeverLosesAWei(uint96 a, uint96 b, uint16 share) public {
        share = uint16(bound(share, 0, 10_000));
        FeeSplit s = new FeeSplit(IERC20(address(wokb)), app, treasury, share);
        uint256 sum;
        for (uint256 i; i < 2; ++i) {
            uint256 amt = i == 0 ? a : b;
            if (amt == 0) continue;
            wokb.mint(address(s), amt);
            sum += amt;
            (uint256 toPartner, uint256 toTreasury) = s.pay();
            assertEq(toPartner + toTreasury, amt);
            assertLe(toPartner, amt * share / 10_000);
        }
        assertEq(wokb.balanceOf(app) + wokb.balanceOf(treasury), sum);
        assertEq(wokb.balanceOf(address(s)), 0);
        assertEq(s.received(), sum);
    }
}
