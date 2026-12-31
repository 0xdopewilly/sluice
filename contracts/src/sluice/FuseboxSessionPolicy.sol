// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IFusePolicy} from "./interfaces/ISluice.sol";
import {ITapeoutProcessor} from "../interfaces/ITapeout.sol";
import {Sockets} from "../libraries/Sockets.sol";

/// @notice The slice of the live Fusebox {FuseRegistry} this adapter uses: pay for one fuse decision from the
///         caller's own prepaid USDT0 balance. The adapter is the caller, so it pays from a shared balance the
///         relayer tops up, and the OKB-only trader never holds or approves USDT0.
interface IFuseRegistry {
    function charge(uint256[] calldata fuseIds, uint256[] calldata maxFees) external returns (uint256);
    function feeBalance(address account) external view returns (uint256);
    function feeOf(uint256 fuseId) external view returns (uint256);
}

/// @notice The slice of {SluiceVaultFactory} this adapter trusts: it only spends the sponsored USDT0 pool for
///         a caller the factory itself minted, so no stranger can loop checkSessionGrant and drain it.
interface IVaultRegistry {
    function isVault(address account) external view returns (bool);
}

/// @title FuseboxSessionPolicy
/// @notice The live "Option 1" session-grant validator: at each {QuantumSessionVault.registerSession} it runs
///         the real Fusebox Daily Cap circuit on the live TapeOut processor to prove the requested cap is
///         within a ceiling, and pays the fuse's USDT0 decision fee from a shared, relayer-sponsored balance.
///         This is genuine composition with Fusebox: the exact same circuit (id 15) and input encoding
///         (Fusebox's own {Sockets}) that a FuseboxWallet uses to gate a payment, reused to gate a session.
///
///         It is consulted ONLY at registration (never on the hot trade path, never by the PQ-pure cold
///         paths), so the per-trade cost stays zero and cold custody stays fuse-free. The vault enforces the
///         same caps natively on every swap, so this is a genuine on-chain policy cross-check, not the only
///         line of defence. If Fusebox is ever unavailable, redeploy the vault pointed at NativeFusePolicy
///         (the IFusePolicy seam makes that a one-argument change, with no vault edits).
///
/// @dev    USDT0 sponsorship: the relayer calls registry.deposit(address(thisPolicy), amount) once to credit a
///         shared prepaid balance; every registerSession across every vault draws the small per-decision fee
///         (0.001 USDT0 for the Daily Cap fuse) from it. No per-vault top-up and no trader-side USDT0.
contract FuseboxSessionPolicy is IFusePolicy {
    ITapeoutProcessor public immutable processor; // live TapeOut processor (0x57F3...A355)
    IFuseRegistry public immutable registry; // live FuseRegistry (0x852a...20d7)
    IVaultRegistry public immutable factory; // SluiceVaultFactory: only its vaults may spend the sponsored pool
    uint256 public immutable dailyCapFuseId; // marketplace fuse id of the Daily Cap listing (1)
    uint256 public immutable dailyCapCircuitId; // circuit id behind it (15)
    uint256 public immutable unit; // WOKB per quantisation bucket (1e16 = 0.01 OKB ~ $0.85)
    uint128 public immutable maxDailyCap; // exact native daily-cap ceiling in wei (the hard guard)
    uint8 public immutable ceilingQuant; // quantise(maxDailyCap, unit): the circuit's on-chain ceiling, < 255
    uint256 public immutable maxFee; // highest USDT0 fee per decision the policy will accept
    uint128 public immutable maxPerTxCap; // native per-tx ceiling (defence in depth)

    error CeilingExceeded();
    error GrantRejectedByFuse();
    error NotVault();
    error BadCeiling();

    constructor(
        ITapeoutProcessor _processor,
        IFuseRegistry _registry,
        IVaultRegistry _factory,
        uint256 _dailyCapFuseId,
        uint256 _dailyCapCircuitId,
        uint256 _unit,
        uint128 _maxDailyCap,
        uint256 _maxFee,
        uint128 _maxPerTxCap
    ) {
        if (_unit == 0) revert BadCeiling();
        uint8 cq = Sockets.quantise(_maxDailyCap, _unit);
        // The ceiling must leave headroom below the 255-bucket saturation point, so a saturated request-side
        // value can never silently match it. The exact wei guard below is the real backstop regardless.
        if (cq >= 255) revert BadCeiling();
        processor = _processor;
        registry = _registry;
        factory = _factory;
        dailyCapFuseId = _dailyCapFuseId;
        dailyCapCircuitId = _dailyCapCircuitId;
        unit = _unit;
        maxDailyCap = _maxDailyCap;
        ceilingQuant = cq;
        maxFee = _maxFee;
        maxPerTxCap = _maxPerTxCap;
    }

    /// @inheritdoc IFusePolicy
    function checkSessionGrant(
        address,
        /*vault*/
        address,
        /*sessionKey*/
        uint128 dailyCap,
        uint128 perTxCap
    )
        external
    {
        // Gate first, before any external call: only a vault this factory minted may spend the sponsored pool.
        if (!factory.isVault(msg.sender)) revert NotVault();

        // Native defence in depth: per-tx within the daily cap and per-tx ceiling, daily cap within the exact
        // wei ceiling. The exact guard is what stops a 255-bucket-saturated cap from slipping past the circuit.
        if (perTxCap > dailyCap || perTxCap > maxPerTxCap) revert CeilingExceeded();
        if (dailyCap > maxDailyCap) revert CeilingExceeded();

        // Genuine Fusebox evaluation: run the live Daily Cap circuit. It PASSes iff amount + spent <= cap,
        // so with spent = 0 and cap = the ceiling, a PASS proves the requested daily cap is within range.
        uint8 amount = Sockets.quantise(dailyCap, unit);
        bytes memory inputs = Sockets.dailyCapInputs(amount, 0, ceilingQuant);
        bytes memory out = processor.eval(dailyCapCircuitId, inputs);
        if (!Sockets.allOnes(out, 1)) revert GrantRejectedByFuse();

        // Pay the fuse's USDT0 decision fee from this policy's shared, relayer-sponsored balance.
        uint256[] memory ids = new uint256[](1);
        uint256[] memory fees = new uint256[](1);
        ids[0] = dailyCapFuseId;
        fees[0] = maxFee;
        registry.charge(ids, fees);
    }

    /// @notice The exact USDT0 fee charged per registerSession right now (min of the fuse fee and maxFee).
    function feePerRegistration() external view returns (uint256) {
        uint256 fee = registry.feeOf(dailyCapFuseId);
        return fee < maxFee ? fee : maxFee;
    }

    /// @notice Remaining sponsored USDT0 budget: how many more registrations the prepaid balance covers.
    function sponsoredBalance() external view returns (uint256) {
        return registry.feeBalance(address(this));
    }
}
