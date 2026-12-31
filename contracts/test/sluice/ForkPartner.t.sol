// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {SluicePartnerFactory} from "../../src/sluice/SluicePartnerFactory.sol";
import {FeeSplit} from "../../src/sluice/FeeSplit.sol";
import {FuseboxSessionPolicy, IFuseRegistry, IVaultRegistry} from "../../src/sluice/FuseboxSessionPolicy.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
import {IWETH9, IV2Factory, IV2Pair, IFusePolicy} from "../../src/sluice/interfaces/ISluice.sol";
import {ITapeoutProcessor} from "../../src/interfaces/ITapeout.sol";
import {MockPrecompile, grantFor} from "./SluiceMocks.sol";
import {IRegDeposit} from "./ForkE2E.t.sol";

/// @notice The partner path on live X Layer state, with both sizes of session policy. Only the two signature
///         precompiles are mocked. `forge test --match-path test/sluice/ForkPartner.t.sol`
contract ForkPartnerTest is Test {
    address constant WOKB = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;
    address constant DEX = 0xDf38F24fE153761634Be942F9d859f3DBA857E95;
    address constant PROCESSOR = 0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355;
    address constant REGISTRY = 0x852a278322667BB86A2665a38CbC5Bfd551B20d7;
    address constant USDT0 = 0x779Ded0c9e1022225f8E0630b35a9b54bE713736;
    address constant MEME = 0xA3382264C05ab4D5355F0d822c620BC1C090f204; // 量子狗
    address app = makeAddr("trading app");
    address treasury = makeAddr("treasury");
    bytes mlPk = new bytes(PQVerifier.ML_PK_LEN);
    bytes mlSig = new bytes(PQVerifier.ML_SIG_LEN);
    SluicePartnerFactory factory;
    address key;
    uint256 pk;

    function setUp() public {
        vm.createSelectFork("xlayer");
        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        factory = new SluicePartnerFactory(IWETH9(WOKB), IV2Factory(DEX), 997, 1000, treasury, 25, 5000);
        (key, pk) = makeAddrAndKey("fork-bot");
        deal(USDT0, address(this), 1_000_000, true);
        IERC20(USDT0).approve(REGISTRY, type(uint256).max);
    }

    function _policy(uint256 unit, uint128 most) internal returns (FuseboxSessionPolicy p) {
        p = new FuseboxSessionPolicy(
            ITapeoutProcessor(PROCESSOR),
            IFuseRegistry(REGISTRY),
            IVaultRegistry(address(factory)),
            1,
            15,
            unit,
            most,
            1000,
            most
        );
        IRegDeposit(REGISTRY).deposit(address(p), 100_000);
    }

    function _vault(FuseboxSessionPolicy p) internal returns (QuantumSessionVault v) {
        v = QuantumSessionVault(
            payable(factory.createVault(
                    IFusePolicy(address(p)), 500e18, 2000, address(0), keccak256(mlPk), keccak256("slh"), app
                ))
        );
        deal(WOKB, address(v), 1e18);
    }

    function _spot() internal view returns (uint256) {
        IV2Pair p = IV2Pair(IV2Factory(DEX).getPair(WOKB, MEME));
        (uint112 r0, uint112 r1,) = p.getReserves();
        (uint256 w, uint256 m) = p.token0() == WOKB ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        return w * 1e24 / m;
    }

    function _register(QuantumSessionVault v, uint128 daily) internal {
        uint256 s = _spot();
        v.registerSession(
            mlPk, mlSig, grantFor(key, daily, daily, MEME, uint128(s / 2), uint128(s * 2)), type(uint64).max
        );
    }

    function _trade(QuantumSessionVault v, uint8 side, uint256 amt, uint64 nonce) internal {
        QuantumSessionVault.SwapOrder memory o =
            QuantumSessionVault.SwapOrder(side, MEME, uint128(amt), 0, nonce, type(uint64).max);
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(pk, v.hashSwapOrder(o));
        v.executeSession(o, abi.encodePacked(r, s, vv));
    }

    function test_Fork_partnerIsPaidFromARealRoundTrip() public {
        FuseboxSessionPolicy small = _policy(1e16, 2e18);
        QuantumSessionVault v = _vault(small);
        _register(v, 1e17);
        assertEq(small.sponsoredBalance(), 99_000, "Fusebox was paid for the session");
        _trade(v, 0, 1e16, 1);
        _trade(v, 1, IERC20(MEME).balanceOf(address(v)), 2);
        FeeSplit split = factory.splitOf(app);
        uint256 fee = split.received();
        assertGt(fee, 0);
        split.pay();
        assertEq(IERC20(WOKB).balanceOf(app), fee / 2);
        assertEq(IERC20(WOKB).balanceOf(treasury), fee - fee / 2);
    }

    /// The bigger policy runs the same live circuit in steps of 1 OKB: 200 a day passes, one wei more does not.
    function test_Fork_bigPolicyAllows200AndNotAWeiMore() public {
        QuantumSessionVault big = _vault(_policy(1e18, 200e18));
        _register(big, 200e18);
        (,,, uint128 perTx, uint128 daily,,,) = big.sessions(key);
        assertEq(perTx, 200e18);
        assertEq(daily, 200e18);
        uint256 s = _spot();
        vm.expectRevert(FuseboxSessionPolicy.CeilingExceeded.selector);
        big.registerSession(
            mlPk, mlSig, grantFor(key, 200e18 + 1, 1e18, MEME, uint128(s / 2), uint128(s * 2)), type(uint64).max
        );
        QuantumSessionVault small = _vault(_policy(1e16, 2e18));
        vm.expectRevert(FuseboxSessionPolicy.CeilingExceeded.selector);
        small.registerSession(
            mlPk, mlSig, grantFor(key, 3e18, 3e18, MEME, uint128(s / 2), uint128(s * 2)), type(uint64).max
        );
    }
}
