// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {SluiceVaultFactory} from "../../src/sluice/SluiceVaultFactory.sol";
import {FuseboxSessionPolicy, IFuseRegistry, IVaultRegistry} from "../../src/sluice/FuseboxSessionPolicy.sol";
import {IWETH9, IV2Factory} from "../../src/sluice/interfaces/ISluice.sol";
import {ITapeoutProcessor} from "../../src/interfaces/ITapeout.sol";

/// @notice Redeploy ONLY the factory + policy, carrying the upgraded {QuantumSessionVault} bytecode (signed
///         token list and price bands, 7-day session limit, protocol fee on sales). The factory embeds the vault bytecode, so a
///         vault change requires a fresh factory; the policy pins its factory as an immutable, so it is
///         redeployed pointing at the new one. Both quantum canaries are untouched: they are not referenced by
///         the factory or policy (the frontend passes the canary per-vault at createVault), so the existing
///         MainnetQuantumCanary and DemoQuantumCanary stay live with their bounty intact.
///
///   forge script script/sluice/RedeploySluice.s.sol --rpc-url xlayer --broadcast
contract RedeploySluice is Script {
    // Live X Layer mainnet addresses (unchanged).
    address constant WOKB = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;
    address constant MEME_FACTORY = 0xDf38F24fE153761634Be942F9d859f3DBA857E95;
    address constant PROCESSOR = 0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355;
    address constant REGISTRY = 0x852a278322667BB86A2665a38CbC5Bfd551B20d7;

    uint256 constant PROTOCOL_FEE_BPS = 25; // 0.25% of each sale

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address treasury = vm.addr(pk);
        vm.startBroadcast(pk);

        // 1) Factory with the new vault bytecode (no dependency on policy or vault).
        SluiceVaultFactory factory =
            new SluiceVaultFactory(IWETH9(WOKB), IV2Factory(MEME_FACTORY), 997, 1000, treasury, PROTOCOL_FEE_BPS);

        // 2) Live Fusebox session policy, gated on the NEW factory. Same config as the original deploy:
        //    Daily Cap fuse 1 / circuit 15, 0.01-OKB buckets, 2-OKB ceilings, 0.001 USDT0 max fee.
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

        vm.stopBroadcast();

        console2.log("SluiceVaultFactory    :", address(factory));
        console2.log("FuseboxSessionPolicy  :", address(policy));
    }
}
