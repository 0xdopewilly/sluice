// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";
import {SluicePartnerFactory} from "../../src/sluice/SluicePartnerFactory.sol";
import {NativeFusePolicy} from "../../src/sluice/policy/NativeFusePolicy.sol";
import {PQVerifier} from "../../src/sluice/PQVerifier.sol";
import {IV2Factory, IV2Pair} from "../../src/sluice/interfaces/ISluice.sol";
import {MockPrecompile, grantFor} from "./SluiceMocks.sol";

/// @notice Can a vault buy and sell a coin? Live X Layer state, the live factory, and the policy with nothing
///         prepaid. Only the ML-DSA precompile is mocked.
///         `COINS=0x..,0x.. forge test --match-path test/sluice/ForkCoins.t.sol -vv`
contract ForkCoinsTest is Test {
    address constant WOKB = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;
    address constant DEX = 0xDf38F24fE153761634Be942F9d859f3DBA857E95;
    SluicePartnerFactory constant FACTORY = SluicePartnerFactory(0xE263ab4aC43841A957795bdd2053646B41d22f4D);
    NativeFusePolicy policy;
    address key;
    uint256 pk;

    function setUp() public {
        vm.createSelectFork("xlayer");
        vm.etch(PQVerifier.ML_DSA_65, address(new MockPrecompile(5293)).code);
        policy = new NativeFusePolicy(2e18, 2e18);
        (key, pk) = makeAddrAndKey("fork-bot");
    }

    function roundTrip(address coin) external returns (uint256 back, uint256 saved) {
        QuantumSessionVault v = QuantumSessionVault(
            payable(FACTORY.createVault(
                    policy, 2e18, 2000, address(0), keccak256(new bytes(PQVerifier.ML_PK_LEN)), keccak256("slh"), address(0)
                ))
        );
        vm.deal(address(this), 1e18);
        v.depositHotNative{value: 1e17}();
        IV2Pair p = IV2Pair(IV2Factory(DEX).getPair(WOKB, coin));
        (uint112 r0, uint112 r1,) = p.getReserves();
        uint256 spot = (p.token0() == WOKB ? uint256(r0) * 1e24 / r1 : uint256(r1) * 1e24 / r0);
        v.registerSession(
            new bytes(PQVerifier.ML_PK_LEN),
            new bytes(PQVerifier.ML_SIG_LEN),
            grantFor(key, 1e17, 1e17, coin, uint128(spot / 2), uint128(spot * 2)),
            type(uint64).max
        );
        uint256 start = IERC20(WOKB).balanceOf(address(v));
        _trade(v, 0, coin, 1e16, 1);
        uint256 mid = IERC20(WOKB).balanceOf(address(v));
        assertEq(start - mid, 1e16);
        _trade(v, 1, coin, IERC20(coin).balanceOf(address(v)), 2);
        back = IERC20(WOKB).balanceOf(address(v)) - mid;
        saved = v.coldBalance();
        assertGt(saved, 0);
    }

    function _trade(QuantumSessionVault v, uint8 side, address coin, uint256 amount, uint64 nonce) internal {
        QuantumSessionVault.SwapOrder memory o =
            QuantumSessionVault.SwapOrder(side, coin, uint128(amount), 0, nonce, type(uint64).max);
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(pk, v.hashSwapOrder(o));
        v.executeSession(o, abi.encodePacked(r, s, vv));
    }

    function test_Fork_coinsGoInAndOut() public {
        address[] memory ask = new address[](1);
        ask[0] = 0xA3382264C05ab4D5355F0d822c620BC1C090f204; // 量子狗
        ask = vm.envOr("COINS", ",", ask);
        uint256 good;
        for (uint256 i; i < ask.length; i++) {
            try this.roundTrip(ask[i]) returns (uint256 back, uint256) {
                good++;
                console2.log("WORKS", ask[i], back * 10_000 / 1e16); // share of the buy that came back, in 1/100 %
            } catch (bytes memory why) {
                console2.log("NO", ask[i]);
                console2.logBytes(why);
            }
        }
        console2.log("coins that went in and out:", good, "of", ask.length);
        assertGt(good, 0);
    }
}
