// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {PQVerifier} from "./PQVerifier.sol";

interface IVaultsOf {
    function vaultsOf(address creator) external view returns (address[] memory);
}

/// @title TesterBounty
/// @notice Pays people who tested Sluice and wrote a useful report. The prize money waits here, so a tester can see
///         it before they start.
///           1. A wallet that made a Sluice vault posts its report, sealed so that only the team can read it.
///           2. The team reads the reports and approves up to `places` of them, each with one ML-DSA-65 signature.
///           3. An approved wallet claims `prize` once. X Layer's own precompile checks the signature.
/// @dev    An approval names this chain, this contract and one wallet, so it cannot be used anywhere else or by
///         anyone else. No ECDSA key can approve a claim, move the money early or change the rules. Whatever is left
///         after `claimsEnd` goes back to the treasury.
contract TesterBounty {
    using SafeERC20 for IERC20;

    bytes32 private constant TAG = keccak256("SLUICE_TESTER_BOUNTY_V1");
    uint256 public constant MAX_REPORT = 12_000; // bytes, sealed

    IERC20 public immutable token;
    IVaultsOf public immutable factory;
    address public immutable treasury;
    bytes32 public immutable approverPkHash; // keccak256 of the team's ML-DSA-65 public key
    uint256 public immutable prize; // what each approved tester gets
    uint256 public immutable places; // how many can be paid
    uint64 public immutable reportsEnd;
    uint64 public immutable claimsEnd;

    uint256 public paid; // how many were paid
    address[] public testers; // everyone who sent a report, in order
    mapping(address => uint64) public reportBlock; // the block that holds a tester's latest report
    mapping(address => bool) public claimed;

    event Reported(address indexed tester, bytes sealedReport);
    event Claimed(address indexed tester, uint256 amount);
    event Returned(uint256 amount);

    error BadSetup();
    error Closed();
    error StillOpen();
    error NoVault();
    error BadReport();
    error NoReport();
    error AlreadyClaimed();
    error AllPaid();
    error NotApproved();

    constructor(
        IERC20 _token,
        IVaultsOf _factory,
        address _treasury,
        bytes32 _approverPkHash,
        uint256 _prize,
        uint256 _places,
        uint64 _reportsEnd,
        uint64 _claimsEnd
    ) {
        if (_treasury == address(0) || _approverPkHash == bytes32(0) || _prize == 0 || _places == 0) revert BadSetup();
        if (_reportsEnd <= block.timestamp || _claimsEnd <= _reportsEnd) revert BadSetup();
        token = _token;
        factory = _factory;
        treasury = _treasury;
        approverPkHash = _approverPkHash;
        prize = _prize;
        places = _places;
        reportsEnd = _reportsEnd;
        claimsEnd = _claimsEnd;
    }

    /// @notice Post a sealed report. Sending another one before the end replaces it.
    function report(bytes calldata sealedReport) external {
        if (block.timestamp > reportsEnd) revert Closed();
        if (sealedReport.length == 0 || sealedReport.length > MAX_REPORT) revert BadReport();
        if (factory.vaultsOf(msg.sender).length == 0) revert NoVault();
        if (reportBlock[msg.sender] == 0) testers.push(msg.sender);
        reportBlock[msg.sender] = uint64(block.number);
        emit Reported(msg.sender, sealedReport);
    }

    /// @notice Pay `tester` their prize. Anyone may send this, and the money only ever goes to `tester`.
    function claim(address tester, bytes calldata pk, bytes calldata sig) external {
        if (block.timestamp > claimsEnd) revert Closed();
        if (reportBlock[tester] == 0) revert NoReport();
        if (claimed[tester]) revert AlreadyClaimed();
        if (paid == places) revert AllPaid();
        if (keccak256(pk) != approverPkHash) revert NotApproved();
        if (!PQVerifier.verifyMlDsa(pk, sig, approvalDigest(tester))) revert NotApproved();
        claimed[tester] = true;
        paid += 1;
        emit Claimed(tester, prize);
        token.safeTransfer(tester, prize);
    }

    /// @notice After the claims end, send what nobody claimed back to the treasury. Anyone may send this.
    function returnLeftover() external {
        if (block.timestamp <= claimsEnd) revert StillOpen();
        uint256 left = token.balanceOf(address(this));
        emit Returned(left);
        token.safeTransfer(treasury, left);
    }

    /// @notice The 32 bytes the team signs to approve one tester.
    function approvalDigest(address tester) public view returns (bytes32) {
        return keccak256(abi.encode(TAG, block.chainid, address(this), tester));
    }

    /// @notice True while every prize that can still be claimed is really here.
    function funded() external view returns (bool) {
        return token.balanceOf(address(this)) >= prize * (places - paid);
    }

    function testerCount() external view returns (uint256) {
        return testers.length;
    }
}
