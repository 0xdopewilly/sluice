// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QuantumSessionVault} from "./QuantumSessionVault.sol";
import {FeeSplit} from "./FeeSplit.sol";
import {IWETH9, IV2Factory, IFusePolicy} from "./interfaces/ISluice.sol";

/// @title SluicePartnerFactory
/// @notice Deploys the same {QuantumSessionVault} as {SluiceVaultFactory}, and lets a trading app or bot earn
///         from the vaults it brings. The caller may name a partner. That partner's {FeeSplit} becomes the vault's
///         fee recipient for good, and it pays the partner `partnerBps` of the protocol fee. There is nothing to
///         sign up for: any address can be a partner, and the first vault that names it creates its split.
///
///         The trader pays the same fee with or without a partner. A partner gets no power over the vault: no key,
///         no pause, no say in a trade. The fee is taken from sales only and is fixed when this factory is deployed.
contract SluicePartnerFactory {
    IWETH9 public immutable quoteToken; // WOKB
    IV2Factory public immutable dexFactory; // meme V2 factory
    uint256 public immutable feeNum; // LP fee: 997
    uint256 public immutable feeDen; // 1000
    address public immutable treasury; // the protocol's side of every split
    uint256 public immutable protocolFeeBps; // taken from each SELL's proceeds only; at most 100 (1%)
    uint256 public immutable partnerBps; // the partner's share of that fee

    address[] public allVaults;
    FeeSplit[] public allSplits; // the first one collects from vaults nobody referred
    mapping(address creator => address[] vaults) internal _vaultsOf;
    mapping(address partner => address[] vaults) internal _broughtBy;
    mapping(address partner => FeeSplit) public splitOf;
    mapping(address vault => bool) public isVault; // authenticates a vault to the Fusebox session policy

    event VaultCreated(
        address indexed vault,
        address indexed creator,
        bytes32 indexed slhRootPk,
        bytes32 mldsaPkHash,
        address canary,
        address policy
    );
    event PartnerVault(address indexed partner, address indexed vault, address split);

    error ZeroAddress();
    error BadFee();

    constructor(
        IWETH9 _quoteToken,
        IV2Factory _dexFactory,
        uint256 _feeNum,
        uint256 _feeDen,
        address _treasury,
        uint256 _protocolFeeBps,
        uint256 _partnerBps
    ) {
        if (address(_quoteToken) == address(0) || address(_dexFactory) == address(0) || _treasury == address(0)) {
            revert ZeroAddress();
        }
        if (_feeNum == 0 || _feeNum > _feeDen) revert BadFee();
        if (_protocolFeeBps == 0 || _protocolFeeBps > 100 || _partnerBps > 10_000) revert BadFee();
        quoteToken = _quoteToken;
        dexFactory = _dexFactory;
        feeNum = _feeNum;
        feeDen = _feeDen;
        treasury = _treasury;
        protocolFeeBps = _protocolFeeBps;
        partnerBps = _partnerBps;
        FeeSplit house = new FeeSplit(_quoteToken, address(0), _treasury, 0);
        splitOf[address(0)] = house;
        allSplits.push(house);
    }

    /// @notice Deploy a vault governed by the caller's PQ keys. The first six arguments are the same as in
    ///         {SluiceVaultFactory-createVault}; the vault itself checks the keys and the skim.
    /// @param partner Who brought this trader, or address(0). It can never be changed later.
    function createVault(
        IFusePolicy policy,
        uint256 hotCap,
        uint256 skimBps,
        address canary,
        bytes32 mldsaPkHash,
        bytes32 slhRootPk,
        address partner
    ) external returns (address vault) {
        FeeSplit split = splitOf[partner];
        if (address(split) == address(0)) {
            split = new FeeSplit(quoteToken, partner, treasury, partnerBps);
            splitOf[partner] = split;
            allSplits.push(split);
        }
        vault = address(
            new QuantumSessionVault(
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
                address(split),
                protocolFeeBps
            )
        );
        allVaults.push(vault);
        _vaultsOf[msg.sender].push(vault);
        isVault[vault] = true;
        emit VaultCreated(vault, msg.sender, slhRootPk, mldsaPkHash, canary, address(policy));
        if (partner != address(0)) {
            _broughtBy[partner].push(vault);
            emit PartnerVault(partner, vault, address(split));
        }
    }

    function vaultCount() external view returns (uint256) {
        return allVaults.length;
    }

    function splitCount() external view returns (uint256) {
        return allSplits.length;
    }

    function vaultsOf(address creator) external view returns (address[] memory) {
        return _vaultsOf[creator];
    }

    function broughtBy(address partner) external view returns (address[] memory) {
        return _broughtBy[partner];
    }

    /// @notice Protocol fees of every vault from this factory, in WOKB, from the splits numbered `from` up to `to`.
    function feesReceived(uint256 from, uint256 to) external view returns (uint256 total) {
        for (uint256 i = from; i < to && i < allSplits.length; ++i) {
            total += allSplits[i].received();
        }
    }
}
