// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
import {IWETH9, IV2Factory, IFusePolicy} from "../../src/sluice/interfaces/ISluice.sol";
import {
    MockWOKB,
    MockMeme,
    MockTaxMeme,
    MockV2Factory,
    MockV2Pair,
    MockFusePolicy,
    MockCanary,
    MockPrecompile,
    grantFor
} from "./SluiceMocks.sol";

contract QuantumSessionVaultTest is Test {
    MockWOKB wokb;
    MockMeme meme;
    MockV2Factory factory;
    MockV2Pair pair;
    MockFusePolicy policy;
    QuantumSessionVault vault;

    MockCanary canaryC;
    uint256 constant HOT_CAP = 100e18;

    // PQ credentials (content is irrelevant to the length-aware mock precompiles).
    bytes ML_PK = new bytes(PQVerifier.ML_PK_LEN);
    bytes ML_SIG = new bytes(PQVerifier.ML_SIG_LEN);
    bytes SLH_PK = abi.encodePacked(keccak256("slh-pk"));
    bytes SLH_SIG = new bytes(PQVerifier.SLH_SIG_LEN);

    address sessionKey;
    uint256 sessionPk;
    uint64 constant FOREVER = type(uint64).max;

    function setUp() public {
        wokb = new MockWOKB();
        meme = new MockMeme("Pepe", "PEPE");
        factory = new MockV2Factory();
        pair = new MockV2Pair(address(meme), address(wokb));
        factory.setPair(address(meme), address(wokb), address(pair));
        policy = new MockFusePolicy();
        canaryC = new MockCanary();

        // Stand-in precompiles at the real X Layer addresses.
        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        vm.etch(PQVerifier.SLH_DSA_128S, address(new MockPrecompile(7920)).code);

        vault = new QuantumSessionVault(
            IWETH9(address(wokb)),
            IV2Factory(address(factory)),
            997,
            1000,
            IFusePolicy(address(policy)),
            HOT_CAP,
            address(canaryC),
            keccak256(ML_PK),
            bytes32(SLH_PK),
            0, // skimBps: disabled in the base suite; the riffle-skim test uses its own vault
            address(0),
            0 // no protocol fee in the base suite; the fee tests use their own vault
        );

        _seedPool(1_000_000e18, 1_000e18);
        (sessionKey, sessionPk) = makeAddrAndKey("session");
    }

    // ---- helpers ----

    function _seedPool(uint256 memeAmt, uint256 wokbAmt) internal {
        meme.mint(address(pair), memeAmt);
        wokb.mint(address(pair), wokbAmt);
        pair.sync();
    }

    function _fundHot(uint256 amount) internal {
        wokb.mint(address(vault), amount); // direct mint: does not trigger the ratchet
    }

    function _register(uint128 dailyCap, uint128 perTxCap) internal {
        _registerTok(address(meme), dailyCap, perTxCap, 0, type(uint128).max);
    }

    function _registerTok(address token, uint128 dailyCap, uint128 perTxCap, uint128 minPrice, uint128 maxPrice)
        internal
    {
        vault.registerSession(
            ML_PK, ML_SIG, grantFor(sessionKey, dailyCap, perTxCap, token, minPrice, maxPrice), FOREVER
        );
    }

    function _order(uint8 side, uint128 amountIn, uint128 minOut, uint64 nonce)
        internal
        view
        returns (QuantumSessionVault.SwapOrder memory o)
    {
        o = QuantumSessionVault.SwapOrder({
            side: side,
            token: address(meme),
            amountIn: amountIn,
            amountOutMin: minOut,
            orderNonce: nonce,
            deadline: FOREVER
        });
    }

    function _orderTok(uint8 side, address token, uint128 amountIn, uint128 minOut, uint64 nonce)
        internal
        pure
        returns (QuantumSessionVault.SwapOrder memory o)
    {
        o = QuantumSessionVault.SwapOrder({
            side: side, token: token, amountIn: amountIn, amountOutMin: minOut, orderNonce: nonce, deadline: FOREVER
        });
    }

    function _sign(QuantumSessionVault.SwapOrder memory o) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(sessionPk, vault.hashSwapOrder(o));
        return abi.encodePacked(r, s, v);
    }

    function _exec(QuantumSessionVault.SwapOrder memory o) internal {
        vault.executeSession(o, _sign(o));
    }

    // ---- registration ----

    function test_Register_storesSessionAndCallsPolicy() public {
        _register(10e18, 5e18);
        (address sk,, uint64 expiry, uint128 perTx, uint128 daily,,, uint64 id) = vault.sessions(sessionKey);
        assertEq(id, 1);
        assertEq(sk, sessionKey);
        assertEq(expiry, block.timestamp + 7 days);
        assertEq(perTx, 5e18);
        assertEq(daily, 10e18);
        assertEq(policy.calls(), 1);
    }

    function test_Register_policyRejectReverts() public {
        policy.setReject(true);
        vm.expectRevert(MockFusePolicy.Rejected.selector);
        _register(10e18, 5e18);
    }

    function test_Register_canaryTrippedReverts() public {
        canaryC.setTripped(true);
        vm.expectRevert(QuantumSessionVault.CanaryTripped.selector);
        _register(10e18, 5e18);
    }

    function test_Register_wrongPkReverts() public {
        bytes memory badPk = new bytes(PQVerifier.ML_PK_LEN);
        badPk[0] = 0x01;
        QuantumSessionVault.Grant memory g = grantFor(sessionKey, 10e18, 5e18, address(meme), 0, type(uint128).max);
        vm.expectRevert(QuantumSessionVault.BadPqKey.selector);
        vault.registerSession(badPk, ML_SIG, g, FOREVER);
    }

    // ---- trading / caps ----

    function test_Buy_withinCapMovesFunds() public {
        _fundHot(100e18);
        _register(50e18, 20e18);
        _exec(_order(0, 10e18, 0, 1));
        assertEq(wokb.balanceOf(address(vault)), 90e18); // spent exactly 10 WOKB
        assertGt(meme.balanceOf(address(vault)), 0); // received meme at the AMM price
    }

    function test_Buy_overPerTxCapReverts() public {
        _fundHot(100e18);
        _register(50e18, 20e18);
        QuantumSessionVault.SwapOrder memory o = _order(0, 21e18, 0, 1);
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.OverPerTxCap.selector);
        vault.executeSession(o, sig);
    }

    function test_Buy_overDailyCapReverts() public {
        _fundHot(100e18);
        _register(30e18, 20e18);
        _exec(_order(0, 20e18, 0, 1));
        QuantumSessionVault.SwapOrder memory o = _order(0, 20e18, 0, 2);
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.OverDailyCap.selector);
        vault.executeSession(o, sig);
    }

    function test_Buy_cannotTouchCold() public {
        // All WOKB is cold; a BUY must not be able to spend it.
        vm.deal(address(this), 100e18);
        vault.depositColdNative{value: 100e18}();
        assertEq(vault.coldBalance(), 100e18);
        _register(50e18, 50e18);
        QuantumSessionVault.SwapOrder memory o = _order(0, 10e18, 0, 1);
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.WouldTouchCold.selector);
        vault.executeSession(o, sig);
    }

    function test_Sell_profitRatchetsToCold() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        // Buy 10 WOKB worth of meme at the AMM price.
        _exec(_order(0, 10e18, 0, 1));
        uint256 memeHeld = meme.balanceOf(address(vault));
        assertGt(memeHeld, 0);
        // Simulate a price pump: flood the pool with WOKB so the held meme is now worth far more.
        wokb.mint(address(pair), 100_000e18);
        pair.sync();
        // Sell all the meme back for a large WOKB profit; excess above hotCap ratchets one-way into cold.
        _exec(_order(1, uint128(memeHeld), 0, 2));
        assertGt(vault.coldBalance(), 0);
        assertGe(wokb.balanceOf(address(vault)), vault.coldBalance());
    }

    function test_Sell_riffleSkimRatchetsCold() public {
        // Audit #3: with a 10% riffle skim and a hot cap so high the weir never fires, a flat sell still banks
        // a cut of the proceeds into cold. Proves profit accrues on round-trips that never top the overflow weir.
        QuantumSessionVault skimVault = new QuantumSessionVault(
            IWETH9(address(wokb)),
            IV2Factory(address(factory)),
            997,
            1000,
            IFusePolicy(address(policy)),
            1_000_000e18, // hotCap far above any balance here: the weir cannot fire
            address(0),
            keccak256(ML_PK),
            bytes32(SLH_PK),
            1000, // 10% skim
            address(0),
            0
        );
        wokb.mint(address(skimVault), 100e18);
        skimVault.registerSession(
            ML_PK, ML_SIG, grantFor(sessionKey, 50e18, 50e18, address(meme), 0, type(uint128).max), FOREVER
        );

        QuantumSessionVault.SwapOrder memory buy = _order(0, 10e18, 0, 1);
        (uint8 bv, bytes32 br, bytes32 bs) = vm.sign(sessionPk, skimVault.hashSwapOrder(buy));
        skimVault.executeSession(buy, abi.encodePacked(br, bs, bv));
        uint256 memeHeld = meme.balanceOf(address(skimVault));

        QuantumSessionVault.SwapOrder memory sell = _order(1, uint128(memeHeld), 0, 2);
        (uint8 sv, bytes32 sr, bytes32 ss) = vm.sign(sessionPk, skimVault.hashSwapOrder(sell));
        skimVault.executeSession(sell, abi.encodePacked(sr, ss, sv));

        // Cold grew purely from the skim (hotCap too high for the weir), and the cold floor stays covered.
        assertGt(skimVault.coldBalance(), 0);
        assertGe(wokb.balanceOf(address(skimVault)), skimVault.coldBalance());
    }

    function test_Replay_sameNonceReverts() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        QuantumSessionVault.SwapOrder memory o = _order(0, 10e18, 0, 1);
        bytes memory sig = _sign(o);
        vault.executeSession(o, sig);
        vm.expectRevert(QuantumSessionVault.OrderNonceUsed.selector);
        vault.executeSession(o, sig);
    }

    // ---- cold paths ----

    function test_ColdSweep_movesWokbSaturatesBumpsEpoch() public {
        vm.deal(address(this), 40e18);
        vault.depositColdNative{value: 40e18}();
        uint64 epochBefore = vault.sessionEpoch();
        address to = makeAddr("coldOut");

        // Sweep MORE than booked cold: saturates to 0, transfers the requested amount. Cold SLH-DSA only.
        vault.coldSweep(SLH_PK, SLH_SIG, to, address(wokb), 40e18, false, FOREVER);
        assertEq(vault.coldBalance(), 0);
        assertEq(wokb.balanceOf(to), 40e18);
        assertEq(vault.sessionEpoch(), epochBefore + 1);
    }

    function test_ColdSweep_invalidatesSessions() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        vault.coldSweep(SLH_PK, SLH_SIG, makeAddr("x"), address(meme), 0, false, FOREVER); // cold SLH-DSA; bumps epoch
        QuantumSessionVault.SwapOrder memory o = _order(0, 10e18, 0, 1);
        bytes memory sig = _sign(o); // signed under the new epoch, recovers to sessionKey but session is stale
        vm.expectRevert(QuantumSessionVault.SessionExpiredOrStale.selector);
        vault.executeSession(o, sig);
    }

    function test_ColdSweep_memeTokenPreservesColdBalance() public {
        // Audit #1: rescuing a stranded meme token must NOT disturb the WOKB cold accounting.
        vm.deal(address(this), 30e18);
        vault.depositColdNative{value: 30e18}();
        assertEq(vault.coldBalance(), 30e18);

        meme.mint(address(vault), 1e24); // a big pile of stranded meme
        address to = makeAddr("memeOut");
        vault.coldSweep(SLH_PK, SLH_SIG, to, address(meme), 1e24, false, FOREVER);

        assertEq(meme.balanceOf(to), 1e24);
        assertEq(vault.coldBalance(), 30e18); // WOKB cold untouched by the meme sweep
    }

    function test_Rotate_unsealsKilledVault() public {
        // Audit #4: the cold SLH-DSA root is the recovery path. After a warm-key kill switch, rotating the
        // warm key must clear `killed` so the vault can trade again.
        _fundHot(100e18);
        vault.mlDsaKillSwitch(ML_PK, ML_SIG, FOREVER);
        assertTrue(vault.killed());
        vault.rotateMlDsaKey(SLH_PK, SLH_SIG, keccak256("fresh-warm-key"), FOREVER);
        assertFalse(vault.killed());
    }

    function test_Execute_rejectsQuoteOrZeroToken() public {
        // Audit #4: the traded token is always the meme leg, never WOKB itself and never address(0).
        _fundHot(100e18);
        _register(50e18, 50e18);
        QuantumSessionVault.SwapOrder memory o1 = _orderTok(0, address(wokb), 10e18, 0, 1);
        bytes memory sig1 = _sign(o1);
        vm.expectRevert(QuantumSessionVault.BadToken.selector);
        vault.executeSession(o1, sig1);

        QuantumSessionVault.SwapOrder memory o2 = _orderTok(0, address(0), 10e18, 0, 2);
        bytes memory sig2 = _sign(o2);
        vm.expectRevert(QuantumSessionVault.BadToken.selector);
        vault.executeSession(o2, sig2);
    }

    function test_ColdSweep_warmMlDsaKeyRejected() public {
        // 3-tier guard: the warm ML-DSA key (1952-byte pk) can NEVER move cold funds. Only cold SLH-DSA may.
        vm.deal(address(this), 10e18);
        vault.depositColdNative{value: 10e18}();
        vm.expectRevert(QuantumSessionVault.BadPqKey.selector);
        vault.coldSweep(ML_PK, ML_SIG, makeAddr("x"), address(wokb), 1e18, false, FOREVER);
    }

    // ---- warm hot withdrawal (ML-DSA) ----

    function test_MlDsaWithdrawHot_recoversHot() public {
        _fundHot(100e18);
        address to = makeAddr("hotOut");
        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, to, 40e18, false, FOREVER);
        assertEq(wokb.balanceOf(to), 40e18);
        assertEq(wokb.balanceOf(address(vault)), 60e18);
        assertEq(vault.coldBalance(), 0);
    }

    function test_MlDsaWithdrawHot_cannotTouchCold() public {
        // 30 cold + 20 hot = 50 WOKB in the vault. The warm key may pull the 20 hot but not a wei more.
        vm.deal(address(this), 30e18);
        vault.depositColdNative{value: 30e18}();
        _fundHot(20e18);
        assertEq(vault.coldBalance(), 30e18);

        address to = makeAddr("hotOut");
        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, to, 20e18, false, FOREVER); // exactly the hot slice
        assertEq(wokb.balanceOf(to), 20e18);
        assertEq(vault.coldBalance(), 30e18); // cold intact

        // One wei past the hot balance now reaches into cold: rejected.
        vm.expectRevert(QuantumSessionVault.OverHotBalance.selector);
        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, to, 1, false, FOREVER);
    }

    function test_MlDsaWithdrawHot_overHotReverts() public {
        _fundHot(10e18);
        vm.expectRevert(QuantumSessionVault.OverHotBalance.selector);
        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, makeAddr("x"), 11e18, false, FOREVER);
    }

    function test_MlDsaWithdrawHot_worksAfterKill() public {
        // The core fix: a kill switch no longer strands the hot working balance. The warm key recovers it.
        _fundHot(100e18);
        vault.mlDsaKillSwitch(ML_PK, ML_SIG, FOREVER);
        assertTrue(vault.killed());
        address to = makeAddr("rescue");
        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, to, 100e18, false, FOREVER);
        assertEq(wokb.balanceOf(to), 100e18);
        assertEq(wokb.balanceOf(address(vault)), 0);
    }

    function test_MlDsaWithdrawHot_coldKeyRejected() public {
        // The cold SLH-DSA key (32-byte pk) must NOT satisfy the warm ML-DSA check.
        _fundHot(10e18);
        vm.expectRevert(QuantumSessionVault.BadPqKey.selector);
        vault.mlDsaWithdrawHot(SLH_PK, SLH_SIG, makeAddr("x"), 1e18, false, FOREVER);
    }

    function test_MlDsaWithdrawHot_unwrapsToNative() public {
        _fundHot(100e18);
        address to = makeAddr("hotNative");
        vm.deal(address(wokb), 40e18); // back the unwrap with native OKB
        uint256 beforeNative = to.balance;
        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, to, 40e18, true, FOREVER);
        assertEq(to.balance, beforeNative + 40e18);
        assertEq(wokb.balanceOf(address(vault)), 60e18);
        assertEq(vault.coldBalance(), 0);
    }

    function test_ColdSweep_unwrapsToNative() public {
        vm.deal(address(this), 30e18);
        vault.depositColdNative{value: 30e18}(); // backs the WOKB with 30 native inside MockWOKB
        address to = makeAddr("coldNative");
        uint256 beforeNative = to.balance;
        vault.coldSweep(SLH_PK, SLH_SIG, to, address(wokb), 30e18, true, FOREVER);
        assertEq(to.balance, beforeNative + 30e18);
        assertEq(vault.coldBalance(), 0);
    }

    function test_KillSwitch_freezesEcdsaPaths() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        vault.mlDsaKillSwitch(ML_PK, ML_SIG, FOREVER);
        assertTrue(vault.killed());
        QuantumSessionVault.SwapOrder memory o = _order(0, 10e18, 0, 1);
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.Killed_.selector);
        vault.executeSession(o, sig);
        // Register is frozen too.
        vm.expectRevert(QuantumSessionVault.Killed_.selector);
        _register(10e18, 5e18);
    }

    function test_Rotate_viaSlhChangesKeyAndEpoch() public {
        bytes32 newHash = keccak256("new-ml-dsa-key");
        uint64 epochBefore = vault.sessionEpoch();
        vault.rotateMlDsaKey(SLH_PK, SLH_SIG, newHash, FOREVER);
        assertEq(vault.mldsaPkHash(), newHash);
        assertEq(vault.sessionEpoch(), epochBefore + 1);
        // Old ML-DSA pk no longer authorizes anything.
        vm.expectRevert(QuantumSessionVault.BadPqKey.selector);
        vault.mlDsaKillSwitch(ML_PK, ML_SIG, FOREVER);
    }

    // ---- deposits ----

    function test_DepositHotNative_overflowRatchetsToCold() public {
        // hotCap is 100; depositing 150 OKB leaves 100 hot and ratchets 50 to cold.
        vm.deal(address(this), 150e18);
        vault.depositHotNative{value: 150e18}();
        assertEq(vault.coldBalance(), 50e18);
        assertEq(wokb.balanceOf(address(vault)), 150e18);
        assertEq(vault.hotAvailable(), 100e18);
    }

    function test_Swap_slippageReverts() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        QuantumSessionVault.SwapOrder memory o = _order(0, 10e18, type(uint128).max, 1); // impossible min out
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.SlippageExceeded.selector);
        vault.executeSession(o, sig);
    }

    function test_Swap_noPairReverts() public {
        _fundHot(100e18);
        _registerTok(address(0xDEAD), 50e18, 50e18, 0, type(uint128).max);
        QuantumSessionVault.SwapOrder memory o = _orderTok(0, address(0xDEAD), 10e18, 0, 1); // token has no pair
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.NoPair.selector);
        vault.executeSession(o, sig);
    }

    function test_Swap_feeOnTransferSell() public {
        // A 10%-tax meme: the pair receives less than amountIn; getAmountOut must use the real delta.
        MockTaxMeme tax = new MockTaxMeme();
        MockV2Pair tpair = new MockV2Pair(address(tax), address(wokb));
        factory.setPair(address(tax), address(wokb), address(tpair));
        tax.mint(address(tpair), 1_000_000e18);
        wokb.mint(address(tpair), 1_000e18);
        tpair.sync();

        tax.mint(address(vault), 100e18); // vault holds the taxed meme (as if from a prior buy)
        _registerTok(address(tax), 50e18, 50e18, 0, type(uint128).max);
        uint256 before = wokb.balanceOf(address(vault));

        QuantumSessionVault.SwapOrder memory o = _orderTok(1, address(tax), 50e18, 0, 1);
        vault.executeSession(o, _sign(o));

        assertGt(wokb.balanceOf(address(vault)), before); // got WOKB despite the transfer tax
        assertGe(wokb.balanceOf(address(vault)), vault.coldBalance());
    }

    function test_SigExpiredReverts() public {
        vm.warp(1000);
        QuantumSessionVault.Grant memory g = grantFor(sessionKey, 10e18, 5e18, address(meme), 0, type(uint128).max);
        vm.expectRevert(QuantumSessionVault.SigExpired.selector);
        vault.registerSession(ML_PK, ML_SIG, g, 999);
    }

    // ---- token list, price bands, session length ----

    /// @dev Pool price of the meme right now, in the vault's units.
    function _spot() internal view returns (uint256) {
        return (wokb.balanceOf(address(pair)) * vault.PRICE_ONE()) / meme.balanceOf(address(pair));
    }

    /// @dev The app hashes a grant with viem and the vault hashes it with abi.encode. This vector was made by the
    ///      app's own definition of a grant, so the two can never drift apart unnoticed.
    function test_Grant_hashMatchesTheApp() public pure {
        QuantumSessionVault.Grant memory g;
        g.sessionKey = 0x1111111111111111111111111111111111111111;
        g.dailyCap = 0.02e18;
        g.perTxCap = 0.005e18;
        g.expiry = 1_800_086_400;
        g.markets = new QuantumSessionVault.Market[](2);
        g.markets[0] = QuantumSessionVault.Market(0x2222222222222222222222222222222222222222, 7, 13);
        g.markets[1] = QuantumSessionVault.Market(0x3333333333333333333333333333333333333333, 0, type(uint128).max);
        assertEq(keccak256(abi.encode(g)), 0x8a26f054d316ce39f63bb487aa6494ac6b8847fa6761fee5d537d5c015eadbab);
    }

    function test_Grant_tokenOffTheListReverts() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        MockMeme other = new MockMeme("Other", "OTHER");
        QuantumSessionVault.SwapOrder memory o = _orderTok(0, address(other), 1e18, 0, 1);
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.TokenNotAllowed.selector);
        vault.executeSession(o, sig);
    }

    function test_Grant_newListReplacesOldList() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        MockMeme other = new MockMeme("Other", "OTHER");
        _registerTok(address(other), 50e18, 50e18, 0, type(uint128).max); // same key, new list without the meme
        (, uint128 max) = vault.bandOf(sessionKey, address(meme));
        assertEq(max, 0);
        QuantumSessionVault.SwapOrder memory o = _order(0, 1e18, 0, 1);
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.TokenNotAllowed.selector);
        vault.executeSession(o, sig);
    }

    function test_Grant_longerThanSevenDaysReverts() public {
        QuantumSessionVault.Grant memory g = grantFor(sessionKey, 10e18, 5e18, address(meme), 0, type(uint128).max);
        g.expiry += 1;
        vm.expectRevert(QuantumSessionVault.SessionTooLong.selector);
        vault.registerSession(ML_PK, ML_SIG, g, FOREVER);
    }

    function test_Grant_diesWhenItExpires() public {
        _fundHot(100e18);
        _register(50e18, 50e18);
        vm.warp(block.timestamp + 7 days + 1);
        QuantumSessionVault.SwapOrder memory o = _order(0, 1e18, 0, 1);
        bytes memory sig = _sign(o);
        vm.expectRevert(QuantumSessionVault.SessionExpiredOrStale.selector);
        vault.executeSession(o, sig);
    }

    function test_Grant_badMarketListsRevert() public {
        QuantumSessionVault.Grant memory g = grantFor(sessionKey, 10e18, 5e18, address(meme), 0, type(uint128).max);

        g.markets = new QuantumSessionVault.Market[](0); // empty
        _expectBadMarkets(g);
        g.markets = new QuantumSessionVault.Market[](17); // too many
        _expectBadMarkets(g);

        g.markets = new QuantumSessionVault.Market[](1);
        g.markets[0] = QuantumSessionVault.Market(address(wokb), 0, 1); // the quote token itself
        _expectBadMarkets(g);
        g.markets[0] = QuantumSessionVault.Market(address(0), 0, 1);
        _expectBadMarkets(g);
        g.markets[0] = QuantumSessionVault.Market(address(meme), 0, 0); // no ceiling given
        _expectBadMarkets(g);
        g.markets[0] = QuantumSessionVault.Market(address(meme), 2, 1); // floor above ceiling
        _expectBadMarkets(g);

        g.markets = new QuantumSessionVault.Market[](2); // the same token twice
        g.markets[0] = QuantumSessionVault.Market(address(meme), 0, 1);
        g.markets[1] = QuantumSessionVault.Market(address(meme), 0, 2);
        _expectBadMarkets(g);
    }

    function _expectBadMarkets(QuantumSessionVault.Grant memory g) internal {
        vm.expectRevert(QuantumSessionVault.BadMarkets.selector);
        vault.registerSession(ML_PK, ML_SIG, g, FOREVER);
    }

    function test_Band_normalTradesPass() public {
        _fundHot(100e18);
        uint256 spot = _spot();
        _registerTok(address(meme), 50e18, 50e18, uint128(spot * 70 / 100), uint128(spot * 130 / 100));
        _exec(_order(0, 10e18, 0, 1));
        _exec(_order(1, uint128(meme.balanceOf(address(vault))), 0, 2));
        assertEq(meme.balanceOf(address(vault)), 0);
    }

    /// @dev Whatever a thief dumps into the pool first, a sell pays the floor or does not happen.
    function testFuzz_Band_sellNeverPaysBelowFloor(uint256 dump, uint128 amount) public {
        dump = bound(dump, 0, 100_000_000e18);
        amount = uint128(bound(amount, 1e18, 500_000e18));
        meme.mint(address(vault), amount);
        uint256 floor = _spot() * 70 / 100;
        _registerTok(address(meme), 50e18, 50e18, uint128(floor), type(uint128).max);
        _movePool(address(meme), dump);

        uint256 before = wokb.balanceOf(address(vault));
        QuantumSessionVault.SwapOrder memory o = _order(1, amount, 0, 1);
        try vault.executeSession(o, _sign(o)) {
            assertGe((wokb.balanceOf(address(vault)) - before) * vault.PRICE_ONE(), uint256(amount) * floor);
        } catch (bytes memory err) {
            assertEq(bytes4(err), QuantumSessionVault.PriceOutOfBand.selector);
            assertEq(meme.balanceOf(address(vault)), amount);
        }
    }

    /// @dev Whatever a thief buys first, a buy costs the ceiling or less, or does not happen.
    function testFuzz_Band_buyNeverCostsAboveCeiling(uint256 pump, uint128 amount) public {
        pump = bound(pump, 0, 1_000_000e18);
        amount = uint128(bound(amount, 1e15, 50e18));
        _fundHot(100e18);
        uint256 ceiling = _spot() * 130 / 100;
        _registerTok(address(meme), 50e18, 50e18, 0, uint128(ceiling));
        _movePool(address(wokb), pump);

        QuantumSessionVault.SwapOrder memory o = _order(0, amount, 0, 1);
        try vault.executeSession(o, _sign(o)) {
            assertLe(uint256(amount) * vault.PRICE_ONE(), meme.balanceOf(address(vault)) * ceiling);
        } catch (bytes memory err) {
            assertEq(bytes4(err), QuantumSessionVault.PriceOutOfBand.selector);
            assertEq(wokb.balanceOf(address(vault)), 100e18);
        }
    }

    /// @dev An outsider swaps `amount` of `tokenIn` through the pool.
    function _movePool(address tokenIn, uint256 amount) internal {
        if (amount == 0) return;
        (uint112 r0, uint112 r1,) = pair.getReserves(); // token0 = meme, token1 = WOKB
        bool memeIn = tokenIn == address(meme);
        (uint256 rIn, uint256 rOut) = memeIn ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 out = (amount * 997 * rOut) / (rIn * 1000 + amount * 997);
        if (out == 0) return;
        MockMeme(tokenIn).mint(address(pair), amount);
        pair.swap(memeIn ? 0 : out, memeIn ? out : 0, address(0xBAD), "");
    }

    // ---- protocol fee, empty keys ----

    function _newVault(bytes32 ml, bytes32 slh, uint256 skim, address feeTo, uint256 feeBps)
        internal
        returns (QuantumSessionVault)
    {
        return new QuantumSessionVault(
            IWETH9(address(wokb)),
            IV2Factory(address(factory)),
            997,
            1000,
            IFusePolicy(address(policy)),
            1_000_000e18,
            address(0),
            ml,
            slh,
            skim,
            feeTo,
            feeBps
        );
    }

    function test_Fee_takenFromSalesOnly() public {
        address treasury = makeAddr("treasury");
        vault = _newVault(keccak256(ML_PK), bytes32(SLH_PK), 2000, treasury, 25);
        vm.deal(address(this), 40e18);
        vault.depositColdNative{value: 40e18}();
        _fundHot(100e18);
        _register(50e18, 50e18);

        _exec(_order(0, 10e18, 0, 1));
        assertEq(wokb.balanceOf(treasury), 0, "a buy is free");

        uint256 before = wokb.balanceOf(address(vault));
        _exec(_order(1, uint128(meme.balanceOf(address(vault))), 0, 2));
        uint256 fee = wokb.balanceOf(treasury);
        uint256 gross = wokb.balanceOf(address(vault)) - before + fee;
        assertEq(fee, gross * 25 / 10_000);
        assertEq(vault.coldBalance(), 40e18 + (gross - fee) * 2000 / 10_000, "the skim comes after the fee");

        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, makeAddr("a"), 1e18, false, FOREVER);
        vault.coldSweep(SLH_PK, SLH_SIG, makeAddr("b"), address(wokb), 40e18, false, FOREVER);
        assertEq(wokb.balanceOf(treasury), fee, "taking money out is free");
    }

    /// @dev Even with every wei of a sale skimmed, the fee never comes out of the cold chamber.
    function test_Fee_fullSkimStillCoversCold() public {
        vault = _newVault(keccak256(ML_PK), bytes32(SLH_PK), 10_000, makeAddr("treasury"), 100);
        meme.mint(address(vault), 1_000e18);
        _register(50e18, 50e18);
        _exec(_order(1, 1_000e18, 0, 1));
        assertEq(wokb.balanceOf(address(vault)), vault.coldBalance());
    }

    function test_Constructor_rejectsBadFeeAndEmptyKeys() public {
        bytes32 k = keccak256("k");
        vm.expectRevert(QuantumSessionVault.BadFee.selector);
        _newVault(k, k, 0, address(1), 101);
        vm.expectRevert(QuantumSessionVault.BadFee.selector);
        _newVault(k, k, 0, address(0), 1);
        vm.expectRevert(QuantumSessionVault.BadPqKey.selector);
        _newVault(bytes32(0), k, 0, address(0), 0);
        vm.expectRevert(QuantumSessionVault.BadPqKey.selector);
        _newVault(k, bytes32(0), 0, address(0), 0);
    }
}
