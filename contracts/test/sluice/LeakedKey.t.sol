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
    MockCanary,
    MockPrecompile,
    grantFor
} from "./SluiceMocks.sol";

/// @notice What a thief who holds ONLY the leaked session key can take. The first two attacks emptied the hot
///         side of the previous vault version. They are kept here so they can never come back.
contract LeakedKeyTest is Test {
    MockWOKB wokb;
    MockMeme meme;
    MockV2Factory factory;
    MockV2Pair pool;
    QuantumSessionVault vault;
    address key;
    uint256 pk;
    address thief = makeAddr("thief");
    uint64 nonce;
    uint256 spot;

    function setUp() public {
        wokb = new MockWOKB();
        meme = new MockMeme("Real", "REAL");
        factory = new MockV2Factory();
        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        vault = new QuantumSessionVault(
            IWETH9(address(wokb)),
            IV2Factory(address(factory)),
            997,
            1000,
            IFusePolicy(address(new MockFusePolicy())),
            1_000e18,
            address(new MockCanary()),
            keccak256(new bytes(PQVerifier.ML_PK_LEN)),
            keccak256("slh-pk"),
            2000,
            address(0),
            0
        );
        (key, pk) = makeAddrAndKey("leaked");
        vm.warp(1_800_000_000);
        vm.deal(address(this), 40e18);
        vault.depositColdNative{value: 40e18}();
        wokb.mint(address(vault), 50e18); // hot side
        pool = _pool(meme, 1_000_000e18, 1_000e18);
        spot = 1_000e18 * vault.PRICE_ONE() / 1_000_000e18;
        _register(spot * 70 / 100, spot * 130 / 100);
    }

    function _register(uint256 minPrice, uint256 maxPrice) internal {
        vault.registerSession(
            new bytes(PQVerifier.ML_PK_LEN),
            new bytes(PQVerifier.ML_SIG_LEN),
            grantFor(key, 20e18, 20e18, address(meme), uint128(minPrice), uint128(maxPrice)),
            type(uint64).max
        );
    }

    function _pool(MockMeme t, uint256 a, uint256 b) internal returns (MockV2Pair p) {
        p = new MockV2Pair(address(t), address(wokb));
        factory.setPair(address(t), address(wokb), address(p));
        t.mint(address(p), a);
        wokb.mint(address(p), b);
        p.sync();
    }

    function _sign(uint8 side, address token, uint256 amt)
        internal
        returns (QuantumSessionVault.SwapOrder memory o, bytes memory sig)
    {
        o = QuantumSessionVault.SwapOrder(side, token, uint128(amt), 0, ++nonce, type(uint64).max);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, vault.hashSwapOrder(o));
        sig = abi.encodePacked(r, s, v);
    }

    function _thiefSwap(MockV2Pair p, address tin, uint256 amt) internal returns (uint256 out) {
        (uint112 r0, uint112 r1,) = p.getReserves();
        bool z = tin == p.token0();
        (uint256 a, uint256 b) = z ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        out = amt * 997 * b / (a * 1000 + amt * 997);
        vm.startPrank(thief);
        MockMeme(tin).transfer(address(p), amt);
        p.swap(z ? 0 : out, z ? out : 0, thief, "");
        vm.stopPrank();
    }

    /// The thief lists a worthless token against 1 WOKB of their own and tries to make the vault buy it.
    function test_fakeTokenIsRefused() public {
        MockMeme fake = new MockMeme("Fake", "FAKE");
        _pool(fake, 1_000e18, 1e18);
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _sign(0, address(fake), 20e18);
        vm.prank(thief);
        vm.expectRevert(QuantumSessionVault.TokenNotAllowed.selector);
        vault.executeSession(o, sig);
    }

    /// The thief crashes the pool, sells the vault's whole position at the bottom, then buys back.
    function test_sandwichedSellIsRefused() public {
        meme.mint(address(vault), 100_000e18);
        meme.mint(thief, 3_000_000e18);
        _thiefSwap(pool, address(meme), 3_000_000e18);
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _sign(1, address(meme), 100_000e18);
        vm.prank(thief);
        vm.expectRevert(QuantumSessionVault.PriceOutOfBand.selector);
        vault.executeSession(o, sig);
    }

    /// The thief pumps the pool, makes the vault buy at the top, then sells into it.
    function test_sandwichedBuyIsRefused() public {
        wokb.mint(thief, 1_000e18);
        _thiefSwap(pool, address(wokb), 1_000e18);
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _sign(0, address(meme), 20e18);
        vm.prank(thief);
        vm.expectRevert(QuantumSessionVault.PriceOutOfBand.selector);
        vault.executeSession(o, sig);
    }

    /// Why the band limits the PRICE and not the pool's WOKB reserve: with a wide-open band, a thief adds
    /// liquidity first and then crashes the price, and the pool never holds less WOKB than when it was signed.
    function test_reserveFloorWouldNotStopTheSandwich() public {
        _register(0, type(uint128).max);
        meme.mint(address(vault), 100_000e18);
        uint256 reserveWhenSigned = wokb.balanceOf(address(pool));

        meme.mint(address(pool), 9_000_000e18); // ten times the liquidity, at the same price
        wokb.mint(address(pool), 9_000e18);
        pool.sync();
        meme.mint(thief, 60_000_000e18);
        _thiefSwap(pool, address(meme), 60_000_000e18);
        assertGe(wokb.balanceOf(address(pool)), reserveWhenSigned, "a reserve floor would have let this through");

        uint256 before = wokb.balanceOf(address(vault));
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _sign(1, address(meme), 100_000e18);
        vm.prank(thief);
        vault.executeSession(o, sig);
        assertLt(wokb.balanceOf(address(vault)) - before, 5e18, "a position worth about 90 WOKB sold for under 5");
    }

    /// The loss that is left: churning a listed token at the edges of its band. It is real, it is bounded by
    /// the daily cap, and it never reaches the cold chamber.
    function test_churnInsideTheBandIsBoundedPerDay() public {
        uint256 hot = wokb.balanceOf(address(vault)) - vault.coldBalance();
        wokb.mint(thief, 10_000e18);
        meme.mint(thief, 10_000_000e18);

        _thiefSwap(pool, address(wokb), 120e18); // push the price up, but stay inside the band
        (QuantumSessionVault.SwapOrder memory o, bytes memory sig) = _sign(0, address(meme), 20e18);
        vault.executeSession(o, sig);
        _thiefSwap(pool, address(meme), 270_000e18); // then down, still inside the band
        (o, sig) = _sign(1, address(meme), meme.balanceOf(address(vault)));
        vault.executeSession(o, sig);

        uint256 total = wokb.balanceOf(address(vault));
        assertLt(total, hot + 40e18, "some value was lost");
        // Bought at 130 at most, sold at 70 at least: no more than 46.2% of the 20 WOKB cap can go in a day.
        assertGe(total, hot + 40e18 - 20e18 * 463 / 1000);
        assertGe(vault.coldBalance(), 40e18);

        (o, sig) = _sign(0, address(meme), 1e18);
        vm.expectRevert(QuantumSessionVault.OverDailyCap.selector);
        vault.executeSession(o, sig);
    }
}
