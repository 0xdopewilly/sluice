// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {NativeFusePolicy} from "../../src/sluice/policy/NativeFusePolicy.sol";

/// @notice The two session policies for new vaults: up to 2 OKB a day, and up to 200. They check the limits by
///         themselves, so there is no prepaid balance that somebody could use up.
///
///   mainnet:  forge script script/sluice/DeployNativePolicy.s.sol --rpc-url xlayer --broadcast   (DEPLOYER_PRIVATE_KEY)
///   a fork:   SENDER=<deployer> forge script ... --rpc-url <anvil> --broadcast --unlocked --sender <deployer>
contract DeployNativePolicy is Script {
    function run() external {
        address me = vm.envOr("SENDER", address(0));
        if (me != address(0)) vm.startBroadcast(me);
        else vm.startBroadcast(vm.envUint("DEPLOYER_PRIVATE_KEY"));
        NativeFusePolicy small = new NativeFusePolicy(2e18, 2e18);
        NativeFusePolicy big = new NativeFusePolicy(200e18, 200e18);
        vm.stopBroadcast();
        console2.log("NativeFusePolicy   2 :", address(small));
        console2.log("NativeFusePolicy 200 :", address(big));
    }
}
