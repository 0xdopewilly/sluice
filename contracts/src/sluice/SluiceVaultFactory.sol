// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QuantumSessionVault} from "./QuantumSessionVault.sol";
import {IWETH9, IV2Factory, IFusePolicy} from "./interfaces/ISluice.sol";

/// @title SluiceVaultFactory
/// @notice Deploys {QuantumSessionVault} instances with shared X Layer DEX config (WOKB quote token, the
///         meme V2 factory, the verified LP fee) and per-user PQ keys / policy / canary. Vaults are created
///         with a direct `new` (not EIP-1167 clones): at X Layer's ~0.02 gwei the gas saving is negligible
///         and a full contract is cleaner, safer and keeps immutables. Every creation is logged and indexed
///         on chain, so a metrics dashboard can read live mainnet telemetry straight from events + storage
///         via viem, with no subgraph or off-chain indexer.
contract SluiceVaultFactory {
    IWETH9 public immutable quoteToken; // WOKB
    IV2Factory public immutable dexFactory; // meme V2 factory (0xdf38f2...)
    uint256 public immutable feeNum; // 997
    uint256 public immutable feeDen; // 1000
    address public immutable feeRecipient; // receives the protocol fee from every vault
    uint256 public immutable protocolFeeBps; // taken from each SELL's proceeds only; at most 100 (1%)

    address[] public allVaults;
    mapping(address creator => address[] vaults) internal _vaultsOf;
    mapping(address vault => bool) public isVault; // authenticates a vault to the Fusebox session policy

    event VaultCreated(
        address indexed vault,
        address indexed creator,
        bytes32 indexed slhRootPk,
        bytes32 mldsaPkHash,
        address canary,
        address policy
    );

    error ZeroAddress();
    error BadFee();
    error BadSkim();
    error BadPqKey();

    constructor(
        IWETH9 _quoteToken,
        IV2Factory _dexFactory,
        uint256 _feeNum,
        uint256 _feeDen,
        address _feeRecipient,
        uint256 _protocolFeeBps
    ) {
        if (address(_quoteToken) == address(0) || address(_dexFactory) == address(0)) {
            revert ZeroAddress();
        }
        if (_feeNum == 0 || _feeNum > _feeDen) revert BadFee();
        if (_protocolFeeBps > 100 || (_protocolFeeBps != 0 && _feeRecipient == address(0))) revert BadFee();
        quoteToken = _quoteToken;
        dexFactory = _dexFactory;
        feeNum = _feeNum;
        feeDen = _feeDen;
        feeRecipient = _feeRecipient;
        protocolFeeBps = _protocolFeeBps;
    }

    /// @notice Deploy a vault governed by the caller's PQ keys.
    /// @param policy        The session-grant validator (a Fusebox adapter, or the native fallback).
    /// @param hotCap        Max hot working WOKB; profit above it ratchets into cold.
    /// @param skimBps       Riffle skim in bps applied to every SELL (Screen 1's profit-ratchet control); <= 10_000.
    /// @param canary        An {IQuantumCanary} contract, or address(0) to disable the tripwire.
    /// @param mldsaPkHash   keccak256 of the warm ML-DSA-65 public key (registers sessions, arms kill switch).
    /// @param slhRootPk     The 32-byte cold SLH-DSA-SHA2-128s public key (sweeps cold, rotates the warm key).
    function createVault(
        IFusePolicy policy,
        uint256 hotCap,
        uint256 skimBps,
        address canary,
        bytes32 mldsaPkHash,
        bytes32 slhRootPk
    ) external returns (address vault) {
        if (skimBps > 10_000) revert BadSkim();
        if (mldsaPkHash == bytes32(0) || slhRootPk == bytes32(0)) revert BadPqKey();
        QuantumSessionVault v = new QuantumSessionVault(
            quoteToken,
            dexFactory,
            feeNum,
            feeDen,
            policy,
            hotCap,
            canary,
            mldsaPkHash,
            slhRootPk,
            skimBps,
            feeRecipient,
            protocolFeeBps
        );
        vault = address(v);
        allVaults.push(vault);
        _vaultsOf[msg.sender].push(vault);
        isVault[vault] = true;
        emit VaultCreated(vault, msg.sender, slhRootPk, mldsaPkHash, canary, address(policy));
    }

    function vaultCount() external view returns (uint256) {
        return allVaults.length;
    }

    function vaultsOf(address creator) external view returns (address[] memory) {
        return _vaultsOf[creator];
    }

    function vaultsOfCount(address creator) external view returns (uint256) {
        return _vaultsOf[creator].length;
    }
}
