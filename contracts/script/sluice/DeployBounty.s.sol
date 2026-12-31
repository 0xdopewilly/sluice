// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TesterBounty, IVaultsOf} from "../../src/sluice/TesterBounty.sol";

/// @notice The tester bounty, with its prize money put in at the same time.
///   APPROVER_PK_HASH, REPORTS_END and CLAIMS_END come from the environment.
///   mainnet:  forge script script/sluice/DeployBounty.s.sol --rpc-url xlayer --broadcast   (DEPLOYER_PRIVATE_KEY)
///   a fork:   SENDER=<deployer> forge script ... --rpc-url <anvil> --broadcast --unlocked --sender <deployer>
contract DeployBounty is Script {
    address constant FACTORY = 0xE263ab4aC43841A957795bdd2053646B41d22f4D;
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
        uint256 prize = 5e6; // 5 USDT0
        uint256 places = 5;
        TesterBounty b = new TesterBounty(
            IERC20(USDT0),
            IVaultsOf(FACTORY),
            me,
            vm.envBytes32("APPROVER_PK_HASH"),
            prize,
            places,
            uint64(vm.envUint("REPORTS_END")),
            uint64(vm.envUint("CLAIMS_END"))
        );
        require(IERC20(USDT0).transfer(address(b), prize * places), "prize money");
        vm.stopBroadcast();
        require(b.funded(), "not funded");
        console2.log("Bounty  ", address(b));
    }
}
