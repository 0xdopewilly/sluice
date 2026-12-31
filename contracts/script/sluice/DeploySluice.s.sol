// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {SluiceVaultFactory} from "../../src/sluice/SluiceVaultFactory.sol";
import {FuseboxSessionPolicy, IFuseRegistry, IVaultRegistry} from "../../src/sluice/FuseboxSessionPolicy.sol";
import {MainnetQuantumCanary} from "../../src/sluice/MainnetQuantumCanary.sol";
import {DemoQuantumCanary} from "../../src/sluice/DemoQuantumCanary.sol";
import {IWETH9, IV2Factory} from "../../src/sluice/interfaces/ISluice.sol";
import {ITapeoutProcessor} from "../../src/interfaces/ITapeout.sol";

/// @notice Mainnet (chain 196) deploy of the Sluice stack. Run:
///   forge script script/sluice/DeploySluice.s.sol --rpc-url xlayer --broadcast
contract DeploySluice is Script {
    // Live X Layer mainnet addresses.
    address constant WOKB = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;
    address constant MEME_FACTORY = 0xDf38F24fE153761634Be942F9d859f3DBA857E95;
    address constant PROCESSOR = 0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355;
    address constant REGISTRY = 0x852a278322667BB86A2665a38CbC5Bfd551B20d7;

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        vm.startBroadcast(pk);

        // 1) Factory (no dependency on policy or vault).
        SluiceVaultFactory factory =
            new SluiceVaultFactory(IWETH9(WOKB), IV2Factory(MEME_FACTORY), 997, 1000, vm.addr(pk), 25);

        // 2) Live Fusebox session policy, gated on that factory. Daily Cap fuse 1 / circuit 15, 0.01-OKB buckets,
        //    2-OKB ceilings, 0.001 USDT0 max fee.
        FuseboxSessionPolicy policy = new FuseboxSessionPolicy(
            ITapeoutProcessor(PROCESSOR),
            IFuseRegistry(REGISTRY),
            IVaultRegistry(address(factory)),
            1, // dailyCapFuseId
            15, // dailyCapCircuitId
            1e16, // unit: 0.01 OKB per bucket
            2e18, // maxDailyCap (wei)
            1000, // maxFee (0.001 USDT0)
            2e18 // maxPerTxCap (wei)
        );

        // 3) Mainnet quantum canary with a small on-chain bounty (verifiable on-curve secp256k1 pubkey).
        MainnetQuantumCanary canary = new MainnetQuantumCanary{value: 0.005 ether}();

        // 4) Demo-only canary (owner-trip; no cryptographic guarantee).
        DemoQuantumCanary demoCanary = new DemoQuantumCanary();

        vm.stopBroadcast();

        console2.log("SluiceVaultFactory    :", address(factory));
        console2.log("FuseboxSessionPolicy  :", address(policy));
        console2.log("MainnetQuantumCanary  :", address(canary));
        console2.log("  canaryAddress       :", canary.canaryAddress());
        console2.log("DemoQuantumCanary     :", address(demoCanary));
    }
}
