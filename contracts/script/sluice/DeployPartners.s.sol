// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SluicePartnerFactory} from "../../src/sluice/SluicePartnerFactory.sol";
import {FuseboxSessionPolicy, IFuseRegistry, IVaultRegistry} from "../../src/sluice/FuseboxSessionPolicy.sol";
import {IWETH9, IV2Factory} from "../../src/sluice/interfaces/ISluice.sol";
import {ITapeoutProcessor} from "../../src/interfaces/ITapeout.sol";

interface IFeeDeposit {
    function deposit(address account, uint256 amount) external returns (uint256);
}

/// @notice The factory with a partner share, and one session policy for each vault size. The vault bytecode and the
///         canary are the ones already live. Then both policies get prepaid USDT0 for their Fusebox fees.
///
///   mainnet:  forge script script/sluice/DeployPartners.s.sol --rpc-url xlayer --broadcast   (DEPLOYER_PRIVATE_KEY)
///   a fork:   SENDER=<deployer> forge script ... --rpc-url <anvil> --broadcast --unlocked --sender <deployer>
contract DeployPartners is Script {
    address constant WOKB = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;
    address constant DEX = 0xDf38F24fE153761634Be942F9d859f3DBA857E95;
    address constant PROCESSOR = 0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355;
    address constant REGISTRY = 0x852a278322667BB86A2665a38CbC5Bfd551B20d7;
    address constant USDT0 = 0x779Ded0c9e1022225f8E0630b35a9b54bE713736;

    function run() external {
        address me = vm.envOr("SENDER", address(0));
        if (me != address(0)) {
            vm.startBroadcast(me);
        } else {
            uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
            me = vm.addr(pk);
            vm.startBroadcast(pk);
        }

        // 0.25% of each sale, and half of it to the partner.
        SluicePartnerFactory factory =
            new SluicePartnerFactory(IWETH9(WOKB), IV2Factory(DEX), 997, 1000, me, 25, 5000);
        FuseboxSessionPolicy small = _policy(factory, 1e16, 2e18);
        FuseboxSessionPolicy big = _policy(factory, 1e18, 200e18);

        IERC20(USDT0).approve(REGISTRY, 500_000);
        IFeeDeposit(REGISTRY).deposit(address(small), 300_000); // 300 sessions
        IFeeDeposit(REGISTRY).deposit(address(big), 200_000); // 200 sessions
        vm.stopBroadcast();

        console2.log("SluicePartnerFactory      :", address(factory));
        console2.log("FuseboxSessionPolicy   2  :", address(small));
        console2.log("FuseboxSessionPolicy 200  :", address(big));
    }

    /// @dev Daily Cap fuse 1 / circuit 15, counted in steps of `unit`, 0.001 USDT0 a session at most.
    function _policy(SluicePartnerFactory f, uint256 unit, uint128 most) internal returns (FuseboxSessionPolicy) {
        return new FuseboxSessionPolicy(
            ITapeoutProcessor(PROCESSOR), IFuseRegistry(REGISTRY), IVaultRegistry(address(f)), 1, 15, unit, most, 1000, most
        );
    }
}
