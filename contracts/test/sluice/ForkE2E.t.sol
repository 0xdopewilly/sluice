// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {SluiceVaultFactory} from "../../src/sluice/SluiceVaultFactory.sol";
import {FuseboxSessionPolicy, IFuseRegistry, IVaultRegistry} from "../../src/sluice/FuseboxSessionPolicy.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
import {IWETH9, IV2Factory, IV2Pair, IFusePolicy} from "../../src/sluice/interfaces/ISluice.sol";
import {ITapeoutProcessor} from "../../src/interfaces/ITapeout.sol";
import {MockPrecompile, grantFor} from "./SluiceMocks.sol";

interface IRegDeposit {
    function deposit(address account, uint256 amount) external returns (uint256);
}

/// @notice End-to-end proof against live X Layer mainnet state: run with
///         `forge test --match-path test/sluice/ForkE2E.t.sol --fork-url https://rpc.xlayer.tech`.
///         Only the two custom PQ precompiles are mocked (revm has no custom precompiles); the Fusebox
///         processor, the FuseRegistry, WOKB, USDT0 and the 量子狗/WOKB V2 pair are all the real contracts.
contract ForkE2ETest is Test {
    // Live X Layer mainnet addresses (chain 196).
    address constant WOKB = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;
    address constant MEME_FACTORY = 0xDf38F24fE153761634Be942F9d859f3DBA857E95;
    address constant PROCESSOR = 0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355;
    address constant REGISTRY = 0x852a278322667BB86A2665a38CbC5Bfd551B20d7;
    address constant USDT0 = 0x779Ded0c9e1022225f8E0630b35a9b54bE713736;
    address constant MEME = 0xA3382264C05ab4D5355F0d822c620BC1C090f204; // 量子狗
    address constant TREASURY = address(0xFEE);
    uint64 constant FOREVER = type(uint64).max;

    bytes ML_PK = new bytes(PQVerifier.ML_PK_LEN);
    bytes ML_SIG = new bytes(PQVerifier.ML_SIG_LEN);

    SluiceVaultFactory sluiceFactory;
    QuantumSessionVault vault;
    FuseboxSessionPolicy policy;
    address sessionKey;
    uint256 sessionPk;

    function setUp() public {
        vm.createSelectFork("xlayer");

        // Mock ONLY the two PQ precompiles (revm has no custom precompiles).
        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        vm.etch(PQVerifier.SLH_DSA_128S, address(new MockPrecompile(7920)).code);

        // Full deploy path: factory first, then the live Option-1 policy gated on that factory, then a vault.
        sluiceFactory = new SluiceVaultFactory(IWETH9(WOKB), IV2Factory(MEME_FACTORY), 997, 1000, TREASURY, 25);

        // Live policy: real processor + registry, Daily Cap fuse 1 / circuit 15, 0.01-OKB buckets, 2-OKB ceiling.
        policy = new FuseboxSessionPolicy(
            ITapeoutProcessor(PROCESSOR),
            IFuseRegistry(REGISTRY),
            IVaultRegistry(address(sluiceFactory)),
            1,
            15,
            1e16, // 0.01 OKB per bucket
            2e18, // maxDailyCap = 2 OKB
            1000,
            2e18 // maxPerTxCap
        );

        // Relayer sponsorship: fund the policy's shared prepaid USDT0 balance in the live registry.
        deal(USDT0, address(this), 1_000_000, true); // 1 USDT0
        IERC20(USDT0).approve(REGISTRY, type(uint256).max);
        IRegDeposit(REGISTRY).deposit(address(policy), 1_000_000);

        // Mint the vault through the factory so it is registered (policy gate) and carries the 5% skim.
        vault = QuantumSessionVault(
            payable(sluiceFactory.createVault(
                    IFusePolicy(address(policy)), 100e18, 500, address(0), keccak256(ML_PK), keccak256("slh-pk")
                ))
        );

        deal(WOKB, address(vault), 100e18); // hot working WOKB
        (sessionKey, sessionPk) = makeAddrAndKey("fork-session");
    }

    function test_Fork_endToEnd_realFuseboxAndRealPair() public {
        // Sanity: the live fuse charges 0.001 USDT0 per registration.
        assertEq(policy.feePerRegistration(), 1000);
        assertTrue(sluiceFactory.isVault(address(vault)));
        uint256 sponsoredBefore = policy.sponsoredBalance();
        assertGe(sponsoredBefore, 1000);

        // 1) Register a session (daily cap 0.1 OKB): real Daily Cap circuit eval + real USDT0 charge.
        //    The band is 30% either side of the live pool price, the same maths the app uses.
        uint256 spot = _spot();
        vault.registerSession(
            ML_PK,
            ML_SIG,
            grantFor(sessionKey, 1e17, 1e17, MEME, uint128(spot * 70 / 100), uint128(spot * 130 / 100)),
            FOREVER
        );
        (address sk,,,,,,,) = vault.sessions(sessionKey);
        assertEq(sk, sessionKey);
        assertEq(policy.sponsoredBalance(), sponsoredBefore - 1000, "USDT0 fee not drawn from sponsor pool");

        // 2) Execute a BUY against the real 量子狗/WOKB V2 pair (pair-direct, 997/1000, live K-check).
        uint256 wokbBefore = IERC20(WOKB).balanceOf(address(vault));
        QuantumSessionVault.SwapOrder memory o = QuantumSessionVault.SwapOrder({
            side: 0,
            token: MEME,
            amountIn: 1e17, // 0.1 WOKB
            amountOutMin: 0,
            orderNonce: 1,
            deadline: FOREVER
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(sessionPk, vault.hashSwapOrder(o));
        vault.executeSession(o, abi.encodePacked(r, s, v));

        assertEq(IERC20(WOKB).balanceOf(address(vault)), wokbBefore - 1e17, "spent exactly 0.1 WOKB");
        assertGt(IERC20(MEME).balanceOf(address(vault)), 0, "received meme from the live pair");
        assertGe(IERC20(WOKB).balanceOf(address(vault)), vault.coldBalance());

        // 3) SELL it all back: the fee reaches the treasury and the skim reaches the cold chamber.
        o.side = 1;
        o.amountIn = uint128(IERC20(MEME).balanceOf(address(vault)));
        o.orderNonce = 2;
        (v, r, s) = vm.sign(sessionPk, vault.hashSwapOrder(o));
        vault.executeSession(o, abi.encodePacked(r, s, v));
        assertEq(IERC20(MEME).balanceOf(address(vault)), 0);
        assertGt(IERC20(WOKB).balanceOf(TREASURY), 0);
        assertGt(vault.coldBalance(), 0);
    }

    function _spot() internal view returns (uint256) {
        IV2Pair p = IV2Pair(IV2Factory(MEME_FACTORY).getPair(WOKB, MEME));
        (uint112 r0, uint112 r1,) = p.getReserves();
        (uint256 w, uint256 m) = p.token0() == WOKB ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        return w * 1e24 / m;
    }
}
