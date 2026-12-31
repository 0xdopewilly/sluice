// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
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

/// @dev Drives the vault through random deposit/buy/sell/sweep sequences. Every state-changing action
///      asserts the cold chamber is never shrunk except by a sweep (one-way ratchet), and the suite-level
///      invariant checks the vault always holds at least as much WOKB as it owes the cold chamber.
contract SluiceHandler is Test {
    QuantumSessionVault public vault;
    MockWOKB public wokb;
    MockMeme public meme;

    bytes ML_PK = new bytes(PQVerifier.ML_PK_LEN);
    bytes ML_SIG = new bytes(PQVerifier.ML_SIG_LEN);
    bytes SLH_PK = abi.encodePacked(keccak256("slh-pk"));
    bytes SLH_SIG = new bytes(PQVerifier.SLH_SIG_LEN);

    address sessionKey;
    uint256 sessionPk;
    uint64 orderNonce = 1;
    uint64 constant FOREVER = type(uint64).max;

    uint256 public ghostColdFloor; // highest cold balance seen; cold must never drop below except via sweep

    constructor(QuantumSessionVault _vault, MockWOKB _wokb, MockMeme _meme) {
        vault = _vault;
        wokb = _wokb;
        meme = _meme;
        (sessionKey, sessionPk) = makeAddrAndKey("inv-session");
        _ensureSession();
    }

    function _ensureSession() internal {
        if (vault.killed()) return;
        (address sk,, uint64 exp,,,,,) = vault.sessions(sessionKey);
        bool stale;
        {
            (, uint64 epoch,,,,,,) = vault.sessions(sessionKey);
            stale = epoch != vault.sessionEpoch();
        }
        if (sk != sessionKey || stale || block.timestamp > exp) {
            vault.registerSession(
                ML_PK,
                ML_SIG,
                grantFor(sessionKey, type(uint128).max, type(uint128).max, address(meme), 0, type(uint128).max),
                FOREVER
            );
        }
    }

    function _monotonic(uint256 before) internal {
        assertGe(vault.coldBalance(), before, "cold shrank without a sweep");
        if (vault.coldBalance() > ghostColdFloor) ghostColdFloor = vault.coldBalance();
    }

    function depositHot(uint256 amount) external {
        amount = bound(amount, 0, 1e24);
        uint256 before = vault.coldBalance();
        vm.deal(address(this), amount);
        vault.depositHotNative{value: amount}();
        _monotonic(before);
    }

    function depositCold(uint256 amount) external {
        amount = bound(amount, 0, 1e24);
        uint256 before = vault.coldBalance();
        vm.deal(address(this), amount);
        vault.depositColdNative{value: amount}();
        _monotonic(before);
    }

    function buy(uint256 amount) external {
        _ensureSession();
        if (vault.killed()) return;
        uint256 hot = vault.hotAvailable();
        if (hot == 0) return;
        amount = bound(amount, 1, hot);
        uint256 before = vault.coldBalance();
        QuantumSessionVault.SwapOrder memory o = _order(0, uint128(amount));
        try vault.executeSession(o, _sign(o)) {
            _monotonic(before);
        } catch {}
    }

    function sell(uint256 amount) external {
        _ensureSession();
        if (vault.killed()) return;
        uint256 bal = meme.balanceOf(address(vault));
        if (bal == 0) return;
        amount = bound(amount, 1, bal);
        uint256 before = vault.coldBalance();
        QuantumSessionVault.SwapOrder memory o = _order(1, uint128(amount));
        try vault.executeSession(o, _sign(o)) {
            _monotonic(before);
        } catch {}
    }

    function sweep(uint256 amount) external {
        uint256 cold = vault.coldBalance();
        if (cold == 0) return;
        amount = bound(amount, 1, cold); // sweep only what is booked cold (always <= WOKB balance)
        vault.coldSweep(SLH_PK, SLH_SIG, address(0xBEEF), address(wokb), amount, false, FOREVER);
    }

    // Warm ML-DSA hot recovery: drains WOKB to a non-sweep sink (0xCAFE), bounded to the hot balance. The
    // suite invariant then proves this can never cross below the cold floor, however the fuzzer sequences it.
    function withdrawHot(uint256 amount) external {
        uint256 bal = wokb.balanceOf(address(vault));
        uint256 cold = vault.coldBalance();
        uint256 hot = bal > cold ? bal - cold : 0;
        if (hot == 0) return;
        amount = bound(amount, 1, hot);
        vault.mlDsaWithdrawHot(ML_PK, ML_SIG, address(0xCAFE), amount, false, FOREVER);
    }

    function _order(uint8 side, uint128 amountIn) internal returns (QuantumSessionVault.SwapOrder memory o) {
        o = QuantumSessionVault.SwapOrder({
            side: side,
            token: address(meme),
            amountIn: amountIn,
            amountOutMin: 0,
            orderNonce: orderNonce++,
            deadline: FOREVER
        });
    }

    function _sign(QuantumSessionVault.SwapOrder memory o) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(sessionPk, vault.hashSwapOrder(o));
        return abi.encodePacked(r, s, v);
    }
}

contract QuantumSessionVaultInvariant is Test {
    MockWOKB wokb;
    MockMeme meme;
    MockV2Factory factory;
    MockV2Pair pair;
    MockFusePolicy policy;
    QuantumSessionVault vault;
    SluiceHandler handler;

    function setUp() public {
        wokb = new MockWOKB();
        meme = new MockMeme("Pepe", "PEPE");
        factory = new MockV2Factory();
        pair = new MockV2Pair(address(meme), address(wokb));
        factory.setPair(address(meme), address(wokb), address(pair));
        policy = new MockFusePolicy();

        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        vm.etch(PQVerifier.SLH_DSA_128S, address(new MockPrecompile(7920)).code);

        vault = new QuantumSessionVault(
            IWETH9(address(wokb)),
            IV2Factory(address(factory)),
            997,
            1000,
            IFusePolicy(address(policy)),
            100e18, // hotCap
            address(0), // no canary for the invariant run
            keccak256(new bytes(PQVerifier.ML_PK_LEN)),
            keccak256("slh-pk"),
            500, // 5% skim: exercises the riffle path under the fuzz campaign too
            address(0xFEE), // and the protocol fee, so the cold floor is proven with money leaving on every sale
            25
        );

        // Deep liquidity so fuzzed buys/sells always price and the K-check never blocks the campaign.
        meme.mint(address(pair), 1_000_000_000e18);
        wokb.mint(address(pair), 1_000_000e18);
        pair.sync();

        handler = new SluiceHandler(vault, wokb, meme);
        targetContract(address(handler));
    }

    /// @notice The vault's WOKB balance always covers its cold-chamber liability: a hot session, however it
    ///         trades, can never leave the vault owing more cold than it holds.
    function invariant_hotNeverRaidsCold() public view {
        assertGe(wokb.balanceOf(address(vault)), vault.coldBalance());
    }

    /// @notice Cold only ever ratchets up outside of an explicit PQ sweep (tracked by the handler's floor).
    function invariant_coldFloorConsistent() public view {
        assertGe(vault.coldBalance() + totalSwept(), handler.ghostColdFloor());
    }

    // The handler sweeps only WOKB to 0xBEEF; its balance is exactly what has been swept out of cold.
    function totalSwept() internal view returns (uint256) {
        return wokb.balanceOf(address(0xBEEF));
    }
}
