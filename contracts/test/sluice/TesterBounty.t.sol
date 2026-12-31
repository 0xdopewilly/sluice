// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TesterBounty, IVaultsOf} from "../../src/sluice/TesterBounty.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
import {MockMeme} from "./SluiceMocks.sol";

contract Makers {
    mapping(address => address[]) list;

    function add(address who) external {
        list[who].push(address(this));
    }

    function vaultsOf(address who) external view returns (address[] memory) {
        return list[who];
    }
}

/// @dev Says yes only to the exact message it was told about, so a changed digest is refused like on the real chain.
contract OneMessage {
    mapping(bytes32 => bool) good;

    function allow(bytes32 m) external {
        good[m] = true;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        return abi.encode(uint256(good[bytes32(input[input.length - 32:])] ? 1 : 0));
    }
}

contract TesterBountyTest is Test {
    MockMeme usd = new MockMeme("USDT0", "USDT0");
    Makers factory = new Makers();
    TesterBounty b;
    address treasury = makeAddr("treasury");
    address ada = makeAddr("ada");
    address bola = makeAddr("bola");
    bytes pk = new bytes(PQVerifier.ML_PK_LEN);
    bytes sig = new bytes(PQVerifier.ML_SIG_LEN);
    uint64 reportsEnd = uint64(block.timestamp + 3 days);
    uint64 claimsEnd = uint64(block.timestamp + 20 days);

    function setUp() public {
        vm.etch(PQVerifier.ML_DSA_65, address(new OneMessage()).code);
        b = _new(5e6, 5);
        usd.mint(address(b), 25e6);
        factory.add(ada);
        factory.add(bola);
    }

    function _new(uint256 prize, uint256 places) internal returns (TesterBounty) {
        return new TesterBounty(
            IERC20(address(usd)), IVaultsOf(address(factory)), treasury, keccak256(pk), prize, places, reportsEnd, claimsEnd
        );
    }

    function _approve(TesterBounty x, address who) internal {
        OneMessage(payable(PQVerifier.ML_DSA_65)).allow(x.approvalDigest(who));
    }

    function _report(address who) internal {
        vm.prank(who);
        b.report("sealed");
    }

    function test_reportThenClaim() public {
        assertTrue(b.funded());
        _report(ada);
        assertEq(b.testerCount(), 1);
        assertEq(b.reportBlock(ada), block.number);
        _approve(b, ada);
        vm.prank(bola); // somebody else pays the gas, and ada still gets the money
        b.claim(ada, pk, sig);
        assertEq(usd.balanceOf(ada), 5e6);
        assertEq(usd.balanceOf(bola), 0);
        assertTrue(b.funded());
    }

    function test_onlyOnce() public {
        _report(ada);
        _approve(b, ada);
        b.claim(ada, pk, sig);
        vm.expectRevert(TesterBounty.AlreadyClaimed.selector);
        b.claim(ada, pk, sig);
    }

    function test_noVaultNoReport() public {
        vm.prank(makeAddr("farmer"));
        vm.expectRevert(TesterBounty.NoVault.selector);
        b.report("sealed");
    }

    function test_noReportNoClaim() public {
        _approve(b, ada);
        vm.expectRevert(TesterBounty.NoReport.selector);
        b.claim(ada, pk, sig);
    }

    function test_approvalIsForOneWallet() public {
        _report(ada);
        _report(bola);
        _approve(b, ada);
        vm.expectRevert(TesterBounty.NotApproved.selector);
        b.claim(bola, pk, sig);
    }

    function test_approvalIsForOneContract() public {
        TesterBounty other = _new(5e6, 5);
        usd.mint(address(other), 25e6);
        vm.prank(ada);
        other.report("sealed");
        _approve(b, ada);
        vm.expectRevert(TesterBounty.NotApproved.selector);
        other.claim(ada, pk, sig);
    }

    function test_anotherKeyCannotApprove() public {
        _report(ada);
        _approve(b, ada);
        bytes memory wrong = new bytes(PQVerifier.ML_PK_LEN);
        wrong[0] = 0x01;
        vm.expectRevert(TesterBounty.NotApproved.selector);
        b.claim(ada, wrong, sig);
    }

    function test_neverMoreThanThePlaces() public {
        b = _new(5e6, 1);
        usd.mint(address(b), 25e6);
        _report(ada);
        _report(bola);
        _approve(b, ada);
        _approve(b, bola);
        b.claim(ada, pk, sig);
        vm.expectRevert(TesterBounty.AllPaid.selector);
        b.claim(bola, pk, sig);
    }

    function test_reportCanBeReplacedAndCountsOnce() public {
        _report(ada);
        vm.roll(block.number + 9);
        _report(ada);
        assertEq(b.testerCount(), 1);
        assertEq(b.reportBlock(ada), block.number);
    }

    function test_reportLimits() public {
        vm.startPrank(ada);
        vm.expectRevert(TesterBounty.BadReport.selector);
        b.report("");
        vm.expectRevert(TesterBounty.BadReport.selector);
        b.report(new bytes(12_001));
        b.report(new bytes(12_000));
        vm.warp(reportsEnd + 1);
        vm.expectRevert(TesterBounty.Closed.selector);
        b.report("late");
    }

    function test_moneyIsLockedUntilClaimsEnd() public {
        vm.warp(claimsEnd);
        vm.prank(treasury);
        vm.expectRevert(TesterBounty.StillOpen.selector);
        b.returnLeftover();
        _setTime(claimsEnd + 1);
        b.returnLeftover();
        assertEq(usd.balanceOf(treasury), 25e6);
    }

    function test_noClaimAfterTheEnd() public {
        _report(ada);
        _approve(b, ada);
        _setTime(claimsEnd + 1);
        vm.expectRevert(TesterBounty.Closed.selector);
        b.claim(ada, pk, sig);
    }

    function test_badSetup() public {
        vm.expectRevert(TesterBounty.BadSetup.selector);
        _new(0, 5);
        vm.expectRevert(TesterBounty.BadSetup.selector);
        _new(5e6, 0);
    }

    function _setTime(uint256 t) internal {
        vm.warp(t);
    }
}
