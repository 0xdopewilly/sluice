// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

import {PQVerifier} from "./PQVerifier.sol";
import {IWETH9, IV2Factory, IV2Pair, IFusePolicy, IQuantumCanary} from "./interfaces/ISluice.sol";

/// @title QuantumSessionVault ("Sluice")
/// @notice A post-quantum session firewall and profit ratchet for Pump.fun traders, bots and agents on
///         X Layer. One ML-DSA-65 (FIPS 204) signature from the warm key authorizes a bounded, time-boxed
///         ephemeral ECDSA trading session; profits skim one-way into a cold chamber that only a fresh
///         SLH-DSA-SHA2-128s (FIPS 205) cold signature can ever withdraw. A hot session key, even fully
///         compromised, trades only the tokens the warm key listed, only inside the price band signed for
///         each one, and never reaches the cold chamber.
///
///         What a leaked hot key can still do: trade the listed tokens at the worst price inside their band,
///         up to the daily cap for buys and up to the tokens held for sells, until the session is killed or
///         expires (at most {MAX_SESSION}). Narrower bands and a smaller hot side shrink that loss.
///
///         Strict 3-tier key hierarchy:
///           - Hot  ECDSA (ephemeral, 0-OKB session key): bounded swaps only, never touches cold.
///           - Warm ML-DSA-65 (0x786c...0100, unlocked daily in-browser): registerSession, kill, and hot-only
///                  withdrawal. It can recover working funds but can NEVER reach the cold chamber.
///           - Cold SLH-DSA-SHA2-128s (0x786c...0101, offline QR card): the ONLY key that can coldSweep or
///                  rotate the warm key. A compromised warm key can freeze/churn sessions and drain hot working
///                  funds, but never the cold chamber.
///
///         Three domains, by trust:
///           - COLD  (PQ-governed): `coldBalance` WOKB that only {coldSweep} (cold SLH-DSA) can move out.
///                    Never touched by any ECDSA path and never by the fuse policy. Quantum-safe by design.
///           - HOT   (session/ECDSA): working WOKB = balanceOf(WOKB) - coldBalance, spendable by live
///                    sessions within per-tx and per-UTC-day caps. Profits above `hotCap` ratchet into cold.
///           - POLICY (Fusebox): a session grant is validated once at registration against vault ceilings
///                    and live fuse state via {IFusePolicy}; the USDT0 decision fee is relayer-sponsored.
///
///         Quantum canary: a companion contract publishing an on-curve secp256k1 pubkey (the only thing a
///         quantum adversary can attack). Once it trips (its key recovered and used, or a demo trigger),
///         every ECDSA path (register/execute) freezes while the PQ cold paths stay open, so funds can be
///         evacuated post-quantum.
contract QuantumSessionVault is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // --------------------------------------------------------------------------------------------
    // Types
    // --------------------------------------------------------------------------------------------

    uint8 internal constant SIDE_BUY = 0; // WOKB -> meme token (consumes caps)
    uint8 internal constant SIDE_SELL = 1; // meme token -> WOKB (no size cap; held to the signed price floor)

    // PQ action tags (domain-separate the ML/SLH digests by purpose).
    uint8 internal constant ACTION_REGISTER = 1;
    uint8 internal constant ACTION_KILL = 2;
    uint8 internal constant ACTION_SWEEP = 3;
    uint8 internal constant ACTION_ROTATE = 4;
    uint8 internal constant ACTION_WITHDRAW_HOT = 5;

    bytes32 internal constant PQ_DOMAIN_TAG = keccak256("SLUICE_PQ_V1");

    /// @notice Prices are WOKB wei per token base unit, scaled by this.
    uint256 public constant PRICE_ONE = 1e24;
    /// @notice No session outlives this, whatever was signed: a forgotten leaked key goes dead by itself.
    uint256 public constant MAX_SESSION = 7 days;
    /// @notice Most tokens one session may trade.
    uint256 public constant MAX_MARKETS = 16;
    /// @notice Ceiling on the protocol fee: 1% of a sale.
    uint256 public constant MAX_PROTOCOL_FEE_BPS = 100;

    bytes32 internal constant SWAP_ORDER_TYPEHASH = keccak256(
        "SwapOrder(uint8 side,address token,uint128 amountIn,uint128 amountOutMin,uint64 orderNonce,uint64 deadline,uint64 sessionEpoch)"
    );

    struct Session {
        address sessionKey; // ephemeral ECDSA signer; address(0) => no session
        uint64 epoch; // the sessionEpoch it was minted under; stale once != sessionEpoch
        uint64 expiry; // unix time after which the session is dead
        uint128 perTxCap; // max WOKB deployed per BUY
        uint128 dailyCap; // max WOKB deployed per UTC day
        uint128 spentToday; // WOKB deployed in the current day window
        uint64 dayStart; // start (UTC midnight) of the current day window
        uint64 id; // unique per registration; keys the price bands, so an old list never carries over
    }

    /// @dev One token a session may trade, and the prices it may trade at. Checked against what each swap
    ///      really paid and received, so moving the pool first cannot get a trade past it.
    struct Market {
        address token;
        uint128 minPrice; // a SELL below this reverts; 0 = no floor
        uint128 maxPrice; // a BUY above this reverts; never 0
    }

    /// @dev Everything the warm key signs for one session.
    struct Grant {
        address sessionKey;
        uint128 dailyCap;
        uint128 perTxCap;
        uint64 expiry;
        Market[] markets;
    }

    struct Band {
        uint128 minPrice;
        uint128 maxPrice; // 0 = this token is not on the session's list
    }

    struct SwapOrder {
        uint8 side;
        address token;
        uint128 amountIn;
        uint128 amountOutMin;
        uint64 orderNonce;
        uint64 deadline;
    }

    // --------------------------------------------------------------------------------------------
    // Immutable config
    // --------------------------------------------------------------------------------------------

    IWETH9 public immutable quoteToken; // WOKB
    IV2Factory public immutable factory; // X Layer meme V2 factory (swaps go pair-direct, no router)
    uint256 public immutable feeNum; // LP fee numerator (997 for a 0.30% V2 pool)
    uint256 public immutable feeDen; // LP fee denominator (1000)
    IFusePolicy public immutable fusePolicy; // session-grant validator (Fusebox adapter, or native fallback)
    uint256 public immutable hotCap; // max hot working WOKB; anything above ratchets into cold
    address public immutable canary; // quantum canary contract (IQuantumCanary); address(0) disables it
    uint256 public immutable skimBps; // riffle skim: bps of each SELL's proceeds ratcheted straight to cold
    address public immutable feeRecipient; // receives the protocol fee
    uint256 public immutable protocolFeeBps; // bps of each SELL's proceeds; never charged on deposits, withdrawals, sweeps

    // --------------------------------------------------------------------------------------------
    // Cold domain (PQ-governed)
    // --------------------------------------------------------------------------------------------

    bytes32 public mldsaPkHash; // keccak256 of the warm ML-DSA-65 public key: sessions, kill, hot withdrawal
    bytes32 public slhRootPk; // cold SLH-DSA-SHA2-128s public key (32 bytes): sweep and warm-key rotation
    uint256 public coldBalance; // WOKB locked cold; reducible only by {coldSweep}
    uint256 public pqNonce; // monotonic nonce over every PQ-authorized action
    uint64 public sessionEpoch; // bump invalidates every outstanding session and pre-signed order
    bool public killed; // kill switch latch: freezes ECDSA paths until a new epoch

    // --------------------------------------------------------------------------------------------
    // Hot domain (session/ECDSA)
    // --------------------------------------------------------------------------------------------

    mapping(address sessionKey => Session) public sessions;
    uint64 public lastSessionId;
    mapping(uint64 sessionId => mapping(address token => Band)) internal _bands;
    // Per session key, a bitmap of consumed order nonces (replay protection).
    mapping(address sessionKey => mapping(uint256 word => uint256 bits)) internal _usedOrderNonce;

    // --------------------------------------------------------------------------------------------
    // Events
    // --------------------------------------------------------------------------------------------

    event SessionRegistered(
        address indexed sessionKey, uint64 epoch, uint64 expiry, uint128 dailyCap, uint128 perTxCap
    );
    event MarketAllowed(address indexed sessionKey, address indexed token, uint128 minPrice, uint128 maxPrice);
    event ProtocolFeePaid(address indexed to, uint256 amount);
    event Swapped(address indexed sessionKey, uint8 side, address indexed token, uint256 amountIn, uint64 orderNonce);
    event SluiceSkimmed(uint256 riffleSkim, uint256 weirOverflow, uint256 newColdBalance);
    event LockedToCold(uint256 amount, uint256 newColdBalance);
    event ColdSwept(address indexed to, address indexed token, uint256 amount, uint256 newColdBalance);
    event Killed(uint64 newEpoch);
    event ColdKeyRotated(bytes32 newMldsaPkHash, uint64 newEpoch);
    event HotDeposited(address indexed from, uint256 amount);
    event ColdDeposited(address indexed from, uint256 amount, uint256 newColdBalance);
    event HotWithdrawn(address indexed to, uint256 amount, bool unwrapped);

    // --------------------------------------------------------------------------------------------
    // Errors
    // --------------------------------------------------------------------------------------------

    error CanaryTripped();
    error BadPqKey();
    error PqVerifyFailed();
    error SigExpired();
    error SessionExpiredOrStale();
    error UnknownSigner();
    error OrderNonceUsed();
    error OverPerTxCap();
    error OverDailyCap();
    error WouldTouchCold();
    error BadSide();
    error BadToken();
    error ZeroAddress();
    error Killed_();
    error BadFee();
    error BadSkim();
    error NoPair();
    error EmptyReserves();
    error ZeroActualIn();
    error SlippageExceeded();
    error Expired();
    error OverHotBalance();
    error NativeTransferFailed();
    error SessionTooLong();
    error BadMarkets();
    error TokenNotAllowed();
    error PriceOutOfBand();

    // --------------------------------------------------------------------------------------------
    // Modifiers
    // --------------------------------------------------------------------------------------------

    /// @dev ECDSA paths only. Frozen if the canary tripped (quantum break signalled) or the kill switch latched.
    modifier whenEcdsaLive() {
        if (canary != address(0) && IQuantumCanary(canary).tripped()) revert CanaryTripped();
        if (killed) revert Killed_();
        _;
    }

    constructor(
        IWETH9 _quoteToken,
        IV2Factory _factory,
        uint256 _feeNum,
        uint256 _feeDen,
        IFusePolicy _fusePolicy,
        uint256 _hotCap,
        address _canary,
        bytes32 _mldsaPkHash,
        bytes32 _slhRootPk,
        uint256 _skimBps,
        address _feeRecipient,
        uint256 _protocolFeeBps
    ) EIP712("Sluice", "1") {
        if (address(_quoteToken) == address(0) || address(_factory) == address(0)) {
            revert ZeroAddress();
        }
        // A vault with an empty key could never be swept or recovered.
        if (_mldsaPkHash == bytes32(0) || _slhRootPk == bytes32(0)) revert BadPqKey();
        if (_protocolFeeBps > MAX_PROTOCOL_FEE_BPS || (_protocolFeeBps != 0 && _feeRecipient == address(0))) {
            revert BadFee();
        }
        if (_feeNum == 0 || _feeNum > _feeDen) revert BadFee();
        if (_skimBps > 10_000) revert BadSkim();
        quoteToken = _quoteToken;
        factory = _factory;
        feeNum = _feeNum;
        feeDen = _feeDen;
        fusePolicy = _fusePolicy;
        hotCap = _hotCap;
        canary = _canary;
        mldsaPkHash = _mldsaPkHash;
        slhRootPk = _slhRootPk;
        skimBps = _skimBps;
        feeRecipient = _feeRecipient;
        protocolFeeBps = _protocolFeeBps;
    }

    // --------------------------------------------------------------------------------------------
    // Deposits (anyone may fund the vault)
    // --------------------------------------------------------------------------------------------

    /// @notice Fund the hot working balance with native OKB; auto-wraps to WOKB and ratchets any excess
    ///         above `hotCap` straight into the cold chamber.
    function depositHotNative() public payable {
        quoteToken.deposit{value: msg.value}();
        emit HotDeposited(msg.sender, msg.value);
        _lockExcessToCold();
    }

    /// @notice Fund the cold chamber directly with native OKB (auto-wrapped to WOKB).
    function depositColdNative() external payable {
        quoteToken.deposit{value: msg.value}();
        coldBalance += msg.value;
        emit ColdDeposited(msg.sender, msg.value, coldBalance);
    }

    /// @dev Bare OKB transfers are treated as hot deposits (with overflow to cold). WOKB.withdraw sends
    ///      OKB back here on unwrap; that path is internal and also lands as a hot top-up, which is fine.
    receive() external payable {
        if (msg.sender == address(quoteToken)) return; // WOKB unwrapping OKB to us: not a deposit
        depositHotNative();
    }

    // --------------------------------------------------------------------------------------------
    // Sessions (ML-DSA authorizes; the session key then trades the listed tokens within caps and bands)
    // --------------------------------------------------------------------------------------------

    /// @notice Mint a bounded trading session, authorized by the warm ML-DSA key and validated once by the
    ///         fuse policy. The signature covers the whole {Grant}: caps, expiry, and every token with its
    ///         price band. The USDT0 decision fee the policy charges is sponsored by the relayer, so the
    ///         OKB-only caller never needs to hold or approve USDT0.
    function registerSession(bytes calldata pk, bytes calldata sig, Grant calldata grant, uint64 sigExpiry)
        external
        whenEcdsaLive
        nonReentrant
    {
        address sessionKey = grant.sessionKey;
        if (sessionKey == address(0)) revert ZeroAddress();
        if (grant.expiry > block.timestamp + MAX_SESSION) revert SessionTooLong();
        if (grant.markets.length == 0 || grant.markets.length > MAX_MARKETS) revert BadMarkets();
        _verifyMlDsa(pk, sig, ACTION_REGISTER, sigExpiry, keccak256(abi.encode(grant)));

        // Fuse policy: validate the grant against vault ceilings + live fuse state. Reverts if not allowed.
        // This is the ONLY place the policy is consulted. Cold paths never are.
        fusePolicy.checkSessionGrant(address(this), sessionKey, grant.dailyCap, grant.perTxCap);

        uint64 id = ++lastSessionId;
        sessions[sessionKey] = Session({
            sessionKey: sessionKey,
            epoch: sessionEpoch,
            expiry: grant.expiry,
            perTxCap: grant.perTxCap,
            dailyCap: grant.dailyCap,
            spentToday: 0,
            dayStart: _dayStart(uint64(block.timestamp)),
            id: id
        });
        emit SessionRegistered(sessionKey, sessionEpoch, grant.expiry, grant.dailyCap, grant.perTxCap);

        for (uint256 i; i < grant.markets.length; ++i) {
            Market calldata m = grant.markets[i];
            if (
                m.token == address(0) || m.token == address(quoteToken) || m.maxPrice == 0 || m.minPrice > m.maxPrice
                    || _bands[id][m.token].maxPrice != 0 // listed twice
            ) {
                revert BadMarkets();
            }
            _bands[id][m.token] = Band(m.minPrice, m.maxPrice);
            emit MarketAllowed(sessionKey, m.token, m.minPrice, m.maxPrice);
        }
    }

    /// @notice Execute one swap on behalf of a live session. The session key signs an EIP-712 {SwapOrder};
    ///         the signer is recovered on-chain (never trusted as an argument). The token must be on the
    ///         session's list, and the price really paid or received must sit inside its band. BUYs consume
    ///         caps and can never dip into the cold chamber; SELLs return WOKB. Any profit above `hotCap`
    ///         ratchets cold.
    function executeSession(SwapOrder calldata order, bytes calldata ecdsaSig) external whenEcdsaLive nonReentrant {
        if (order.side > SIDE_SELL) revert BadSide();
        // The traded token is always the meme leg: never the quote token itself, never the zero address.
        if (order.token == address(quoteToken) || order.token == address(0)) revert BadToken();
        if (block.timestamp > order.deadline) revert Expired();

        address signer = ECDSA.recover(_hashSwapOrder(order), ecdsaSig);
        if (signer == address(0)) revert UnknownSigner();

        Session storage s = sessions[signer];
        if (s.sessionKey != signer) revert UnknownSigner();
        if (s.epoch != sessionEpoch || block.timestamp > s.expiry) revert SessionExpiredOrStale();

        Band memory band = _bands[s.id][order.token];
        if (band.maxPrice == 0) revert TokenNotAllowed();

        _consumeOrderNonce(signer, order.orderNonce);

        uint256 riffleSkim;
        if (order.side == SIDE_BUY) {
            _applyCaps(s, order.amountIn);
            // Hot funds only: a BUY can never spend into the cold chamber.
            uint256 hotAvail = quoteToken.balanceOf(address(this)) - coldBalance;
            if (order.amountIn > hotAvail) revert WouldTouchCold();
            uint256 bought = _swap(address(quoteToken), order.token, order.amountIn, order.amountOutMin);
            if (order.amountIn * PRICE_ONE > bought * band.maxPrice) revert PriceOutOfBand();
        } else {
            uint256 actualOut = _swap(order.token, address(quoteToken), order.amountIn, order.amountOutMin);
            if (actualOut * PRICE_ONE < uint256(order.amountIn) * band.minPrice) revert PriceOutOfBand();
            // The protocol fee comes out of the sale first. It is hot money: cold is never charged.
            uint256 fee = (actualOut * protocolFeeBps) / 10_000;
            // Riffle skim: a fixed cut of every sale ratchets straight into cold, so profit banks even on a
            // flat round-trip where the hot balance never tops the weir.
            riffleSkim = ((actualOut - fee) * skimBps) / 10_000;
            if (riffleSkim != 0) coldBalance += riffleSkim;
            if (fee != 0) {
                IERC20(address(quoteToken)).safeTransfer(feeRecipient, fee);
                emit ProtocolFeePaid(feeRecipient, fee);
            }
        }

        emit Swapped(signer, order.side, order.token, order.amountIn, order.orderNonce);

        uint256 weirOverflow = _lockExcessToCold();
        emit SluiceSkimmed(riffleSkim, weirOverflow, coldBalance);
        // Post-condition: the vault never holds less WOKB than it owes the cold chamber.
        assert(quoteToken.balanceOf(address(this)) >= coldBalance);
    }

    /// @notice Permissionless profit ratchet: move any WOKB above the hot cap into the cold chamber. One-way.
    function lockExcessToCold() external nonReentrant {
        _lockExcessToCold();
    }

    // --------------------------------------------------------------------------------------------
    // Cold paths (PQ-pure: warm ML-DSA kill switch; cold SLH-DSA sweep + rotate. Never the policy, never ECDSA)
    // --------------------------------------------------------------------------------------------

    /// @notice Kill switch: freeze every ECDSA path and invalidate all sessions. ML-DSA authorized.
    function mlDsaKillSwitch(bytes calldata pk, bytes calldata sig, uint64 sigExpiry) external nonReentrant {
        _verifyMlDsa(pk, sig, ACTION_KILL, sigExpiry, bytes32(0));
        killed = true;
        unchecked {
            sessionEpoch += 1;
        }
        emit Killed(sessionEpoch);
    }

    /// @notice Withdraw from the cold chamber (or rescue any ERC-20) to `to`. Authorized ONLY by the cold
    ///         SLH-DSA key (never the warm ML-DSA key), PQ-pure. As the top-privilege recovery key it may
    ///         sweep up to the vault's full balance (cold + any leftover hot), so no funds can ever be
    ///         stranded. Always bumps the session epoch (invalidating outstanding sessions) as a safety
    ///         reflex. When `unwrapToNative` and the token is WOKB, the proceeds are unwrapped to native OKB.
    function coldSweep(
        bytes calldata pk,
        bytes calldata sig,
        address to,
        address token,
        uint256 amount,
        bool unwrapToNative,
        uint64 sigExpiry
    ) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        bytes32 actionHash = keccak256(abi.encode(to, token, amount, unwrapToNative));
        _verifySlhDsa(pk, sig, ACTION_SWEEP, sigExpiry, actionHash);

        // Effects before interactions. pqNonce already bumped inside _verifySlhDsa.
        if (token == address(quoteToken)) {
            // Saturating: never underflow the cold accounting even if amount exceeds the booked balance.
            coldBalance = amount >= coldBalance ? 0 : coldBalance - amount;
        }
        unchecked {
            sessionEpoch += 1; // unconditional: a cold sweep always rolls the epoch
        }

        _payout(to, token, amount, unwrapToNative);
        emit ColdSwept(to, token, amount, coldBalance);
    }

    /// @notice Recover hot working WOKB with the warm ML-DSA-65 key (e.g. to rescue sell proceeds stranded
    ///         after a kill switch). PQ-authorized, so it works even while the ECDSA paths are frozen. Hard
    ///         capped to the hot balance (`balanceOf(WOKB) - coldBalance`): the warm key can NEVER dip into
    ///         the cold chamber. Optionally unwraps WOKB to native OKB. Does not roll the session epoch.
    function mlDsaWithdrawHot(
        bytes calldata pk,
        bytes calldata sig,
        address to,
        uint256 amount,
        bool unwrapToNative,
        uint64 sigExpiry
    ) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        bytes32 actionHash = keccak256(abi.encode(to, amount, unwrapToNative));
        _verifyMlDsa(pk, sig, ACTION_WITHDRAW_HOT, sigExpiry, actionHash);

        // Hot only: strictly bounded by the amount above the cold floor, so cold is untouchable here.
        uint256 bal = quoteToken.balanceOf(address(this));
        uint256 hot = bal > coldBalance ? bal - coldBalance : 0;
        if (amount > hot) revert OverHotBalance();

        _payout(to, address(quoteToken), amount, unwrapToNative);
        // Post-condition: the cold chamber is fully intact after a hot withdrawal.
        assert(quoteToken.balanceOf(address(this)) >= coldBalance);
        emit HotWithdrawn(to, amount, unwrapToNative);
    }

    /// @notice Replace the warm ML-DSA key, authorized by the cold SLH-DSA key (FIPS 205). PQ-pure.
    function rotateMlDsaKey(bytes calldata slhPk, bytes calldata slhSig, bytes32 newMldsaPkHash, uint64 sigExpiry)
        external
        nonReentrant
    {
        if (newMldsaPkHash == bytes32(0)) revert BadPqKey();
        bytes32 actionHash = keccak256(abi.encode(newMldsaPkHash));
        _verifySlhDsa(slhPk, slhSig, ACTION_ROTATE, sigExpiry, actionHash);
        unchecked {
            sessionEpoch += 1;
        }
        // The cold SLH-DSA root is the recovery path: rotating the warm key also unseals a kill-switched vault.
        killed = false;
        mldsaPkHash = newMldsaPkHash;
        emit ColdKeyRotated(newMldsaPkHash, sessionEpoch);
    }

    // --------------------------------------------------------------------------------------------
    // Views
    // --------------------------------------------------------------------------------------------

    function hotAvailable() external view returns (uint256) {
        uint256 bal = quoteToken.balanceOf(address(this));
        return bal > coldBalance ? bal - coldBalance : 0;
    }

    /// @notice The price band a session holds for a token. maxPrice 0 means the token is not on its list.
    function bandOf(address sessionKey, address token) external view returns (uint128 minPrice, uint128 maxPrice) {
        Band memory b = _bands[sessions[sessionKey].id][token];
        return (b.minPrice, b.maxPrice);
    }

    function canaryIntact() public view returns (bool) {
        return canary == address(0) || !IQuantumCanary(canary).tripped();
    }

    function orderNonceUsed(address sessionKey, uint64 orderNonce) external view returns (bool) {
        return _usedOrderNonce[sessionKey][orderNonce >> 8] & (1 << (orderNonce & 0xff)) != 0;
    }

    function pqDigest(uint8 actionType, uint64 sigExpiry, bytes32 actionHash) external view returns (bytes32) {
        return _pqDigest(actionType, sigExpiry, actionHash);
    }

    /// @notice EIP-712 digest a session key signs to authorize one {SwapOrder}. Binds the current epoch.
    function hashSwapOrder(SwapOrder calldata order) external view returns (bytes32) {
        return _hashSwapOrder(order);
    }

    // --------------------------------------------------------------------------------------------
    // Internals
    // --------------------------------------------------------------------------------------------

    function _verifyMlDsa(bytes calldata pk, bytes calldata sig, uint8 actionType, uint64 sigExpiry, bytes32 actionHash)
        internal
    {
        if (block.timestamp > sigExpiry) revert SigExpired();
        if (keccak256(pk) != mldsaPkHash) revert BadPqKey();
        bytes32 digest = _pqDigest(actionType, sigExpiry, actionHash);
        // Bump the nonce before any external interaction a caller might trigger downstream.
        unchecked {
            pqNonce += 1;
        }
        if (!PQVerifier.verifyMlDsa(pk, sig, digest)) revert PqVerifyFailed();
    }

    /// @dev Cold-tier check: the 32-byte SLH-DSA public key must equal the stored root. Length is tested
    ///      before the bytes32 conversion so a short calldata blob can never be read out of bounds.
    function _verifySlhDsa(
        bytes calldata pk,
        bytes calldata sig,
        uint8 actionType,
        uint64 sigExpiry,
        bytes32 actionHash
    ) internal {
        if (block.timestamp > sigExpiry) revert SigExpired();
        if (pk.length != 32 || bytes32(pk) != slhRootPk) revert BadPqKey();
        bytes32 digest = _pqDigest(actionType, sigExpiry, actionHash);
        unchecked {
            pqNonce += 1;
        }
        if (!PQVerifier.verifySlhDsa(pk, sig, digest)) revert PqVerifyFailed();
    }

    /// @dev Pay `amount` of `token` to `to`. If `unwrapToNative` and the token is the quote token (WOKB),
    ///      unwrap to native OKB here first (receive() ignores the quoteToken sender) and forward it; otherwise
    ///      transfer the ERC-20 directly. Interaction step: callers run effects first and are nonReentrant.
    function _payout(address to, address token, uint256 amount, bool unwrapToNative) internal {
        if (unwrapToNative && token == address(quoteToken)) {
            quoteToken.withdraw(amount);
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert NativeTransferFailed();
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }

    function _hashSwapOrder(SwapOrder calldata order) internal view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    SWAP_ORDER_TYPEHASH,
                    order.side,
                    order.token,
                    order.amountIn,
                    order.amountOutMin,
                    order.orderNonce,
                    order.deadline,
                    sessionEpoch // binds the order to the current epoch: a bump invalidates pre-signed orders
                )
            )
        );
    }

    function _pqDigest(uint8 actionType, uint64 sigExpiry, bytes32 actionHash) internal view returns (bytes32) {
        return
            keccak256(
                abi.encode(PQ_DOMAIN_TAG, block.chainid, address(this), actionType, pqNonce, sigExpiry, actionHash)
            );
    }

    function _consumeOrderNonce(address sessionKey, uint64 orderNonce) internal {
        uint256 word = orderNonce >> 8;
        uint256 bit = 1 << (orderNonce & 0xff);
        uint256 bits = _usedOrderNonce[sessionKey][word];
        if (bits & bit != 0) revert OrderNonceUsed();
        _usedOrderNonce[sessionKey][word] = bits | bit;
    }

    function _applyCaps(Session storage s, uint128 amountIn) internal {
        if (amountIn > s.perTxCap) revert OverPerTxCap();
        uint64 today = _dayStart(uint64(block.timestamp));
        uint128 spent = s.dayStart == today ? s.spentToday : 0;
        uint256 newSpent = uint256(spent) + amountIn;
        if (newSpent > s.dailyCap) revert OverDailyCap();
        s.dayStart = today;
        s.spentToday = uint128(newSpent);
    }

    /// @dev Pair-direct V2 swap: push `amountIn` of tokenIn to the pair and call {IV2Pair.swap} low-level.
    ///      No router, no allowance. Fee-on-transfer safe: the amount the pair actually receives (balance
    ///      delta) drives getAmountOut, and the output is measured as this vault's own balance delta. The
    ///      pair's K-invariant check is the final guard on the amount, so a mispriced quote fails closed.
    function _swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOutMin)
        internal
        returns (uint256 actualOut)
    {
        IV2Pair pair = IV2Pair(factory.getPair(tokenIn, tokenOut));
        if (address(pair) == address(0)) revert NoPair();

        (uint112 r0, uint112 r1,) = pair.getReserves();
        bool inIsToken0 = tokenIn == pair.token0();
        (uint256 reserveIn, uint256 reserveOut) = inIsToken0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        if (reserveIn == 0 || reserveOut == 0) revert EmptyReserves();

        uint256 pairBalBefore = IERC20(tokenIn).balanceOf(address(pair));
        IERC20(tokenIn).safeTransfer(address(pair), amountIn);
        uint256 actualIn = IERC20(tokenIn).balanceOf(address(pair)) - pairBalBefore; // fee-on-transfer safe
        if (actualIn == 0) revert ZeroActualIn();

        uint256 amountOut = _getAmountOut(actualIn, reserveIn, reserveOut);
        (uint256 amount0Out, uint256 amount1Out) = inIsToken0 ? (uint256(0), amountOut) : (amountOut, uint256(0));

        uint256 outBefore = IERC20(tokenOut).balanceOf(address(this));
        pair.swap(amount0Out, amount1Out, address(this), "");
        actualOut = IERC20(tokenOut).balanceOf(address(this)) - outBefore;
        if (actualOut < amountOutMin) revert SlippageExceeded();
    }

    /// @dev Constant-product output net of the LP fee: amountInWithFee = actualIn * feeNum.
    function _getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) internal view returns (uint256) {
        uint256 amountInWithFee = amountIn * feeNum;
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = reserveIn * feeDen + amountInWithFee;
        return numerator / denominator;
    }

    function _lockExcessToCold() internal returns (uint256 excess) {
        uint256 bal = quoteToken.balanceOf(address(this));
        uint256 hotFloor = coldBalance + hotCap;
        if (bal > hotFloor) {
            excess = bal - hotFloor;
            coldBalance += excess;
            emit LockedToCold(excess, coldBalance);
        }
    }

    function _dayStart(uint64 ts) internal pure returns (uint64) {
        return (ts / 1 days) * 1 days;
    }
}
