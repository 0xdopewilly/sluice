// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SluicePartnerFactory} from "../../src/sluice/SluicePartnerFactory.sol";
import {NativeFusePolicy} from "../../src/sluice/policy/NativeFusePolicy.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
import {IWETH9, IV2Factory} from "../../src/sluice/interfaces/ISluice.sol";
import {MockWOKB, MockMeme, MockV2Factory, MockV2Pair, MockPrecompile, grantFor} from "./SluiceMocks.sol";

/// @notice The policy that checks the limits by itself: no outside contract, no fee, no shared balance to run dry.
contract NativeFusePolicyTest is Test {
    uint128 constant MOST = 2e18;
    MockWOKB wokb;
    MockMeme meme;
    MockV2Factory dex;
    NativeFusePolicy policy;
    QuantumSessionVault v;
    address key;
    uint256 pk;
    uint64 nonce;

    function setUp() public {
        vm.warp(1_800_000_000);
        wokb = new MockWOKB();
        meme = new MockMeme("Real", "REAL");
        dex = new MockV2Factory();
        policy = new NativeFusePolicy(MOST, MOST);
        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        SluicePartnerFactory f = new SluicePartnerFactory(
            IWETH9(address(wokb)), IV2Factory(address(dex)), 997, 1000, makeAddr("treasury"), 25, 5000
        );
        MockV2Pair p = new MockV2Pair(address(meme), address(wokb));
        dex.setPair(address(meme), address(wokb), address(p));
        meme.mint(address(p), 1_000_000e18);
        wokb.mint(address(p), 1_000e18);
        p.sync();
        (key, pk) = makeAddrAndKey("bot");
        v = QuantumSessionVault(
            payable(f.createVault(
                    policy, 50e18, 2000, address(0), keccak256(new bytes(PQVerifier.ML_PK_LEN)), keccak256("slh"), address(0)
                ))
        );
        wokb.mint(address(v), 10e18);
    }

    function _start(QuantumSessionVault.Grant memory g) internal {
        v.registerSession(new bytes(PQVerifier.ML_PK_LEN), new bytes(PQVerifier.ML_SIG_LEN), g, type(uint64).max);
    }

    function _grant(uint128 daily, uint128 perTx) internal view returns (QuantumSessionVault.Grant memory) {
        return grantFor(key, daily, perTx, address(meme), 0, type(uint128).max);
    }

    function _order(uint8 side, uint128 amount)
        internal
        returns (QuantumSessionVault.SwapOrder memory o, bytes memory sig)
    {
        o = QuantumSessionVault.SwapOrder(side, address(meme), amount, 0, ++nonce, type(uint64).max);
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(pk, v.hashSwapOrder(o));
        sig = abi.encodePacked(r, s, vv);
    }

    function _trade(uint8 side, uint128 amount) internal {
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _order(side, amount);
        v.executeSession(o, sig);
    }

    function test_aVaultBuysAndSellsWithNothingPrepaid() public {
        _start(_grant(MOST, MOST));
        _trade(0, 1e18);
        uint256 held = meme.balanceOf(address(v));
        assertGt(held, 0);
        _trade(1, uint128(held));
        assertGt(v.coldBalance(), 0, "part of the sale is in the savings");
    }

    function test_theVaultStillStopsTheBotAtItsDailyLimit() public {
        _start(_grant(1e18, 1e18));
        _trade(0, 1e18);
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _order(0, 1);
        vm.expectRevert(QuantumSessionVault.OverDailyCap.selector);
        v.executeSession(o, sig);
    }

    function testFuzz_onlyLimitsInsideTheCeilingAreAllowed(uint128 daily, uint128 perTx) public {
        bool fine = daily <= MOST && perTx <= MOST && perTx <= daily;
        if (!fine) vm.expectRevert(abi.encodeWithSelector(NativeFusePolicy.GrantExceedsCeiling.selector, daily, perTx));
        policy.checkSessionGrant(address(v), key, daily, perTx);
    }

    function test_oneWeiOverTheCeilingCannotStart() public {
        QuantumSessionVault.Grant memory g = _grant(MOST + 1, MOST);
        vm.expectRevert(abi.encodeWithSelector(NativeFusePolicy.GrantExceedsCeiling.selector, MOST + 1, MOST));
        _start(g);
    }

    /// Pause: the warm key signs the same bot again with an end time that has passed. Nothing else changes,
    /// and the Recovery Card is not needed to go on. The kill switch stays the stronger stop.
    function test_aBotCanBePausedAndStartedAgainWithoutTheRecoveryCard() public {
        _start(_grant(MOST, MOST));
        _trade(0, 1e17);
        uint64 epoch = v.sessionEpoch();

        QuantumSessionVault.Grant memory pause = _grant(MOST, MOST);
        pause.expiry = uint64(block.timestamp - 1);
        _start(pause);
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _order(0, 1e17);
        vm.expectRevert(QuantumSessionVault.SessionExpiredOrStale.selector);
        v.executeSession(o, sig);
        assertFalse(v.killed());
        assertEq(v.sessionEpoch(), epoch);

        _start(_grant(MOST, MOST));
        v.executeSession(o, sig); // the order refused during the pause was never used up
        assertGt(meme.balanceOf(address(v)), 0);
    }

    /// Starting a session again also starts the day's count again. Only the warm key can do that, never the bot.
    function test_aNewStartResetsTheDaysCount() public {
        _start(_grant(1e18, 1e18));
        _trade(0, 1e18);
        _start(_grant(1e18, 1e18));
        _trade(0, 1e18);
    }
}
