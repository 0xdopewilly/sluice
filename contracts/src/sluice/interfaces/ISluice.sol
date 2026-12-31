// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Wrapped OKB (WOKB) on X Layer: the DEX quote token. Canonical WETH9 interface.
interface IWETH9 is IERC20 {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}

/// @notice X Layer meme DEX factory (Uniswap V2-shaped), e.g. 0xdf38f24fe153761634be942f9d859f3dba857e95.
///         Pump.fun graduations list here as standard constant-product pairs quoted in WOKB.
interface IV2Factory {
    function getPair(address tokenA, address tokenB) external view returns (address pair);
}

/// @notice A Uniswap V2-shaped constant-product pair. The vault swaps against it directly (no router), so
///         there is no router ABI to trust and no standing allowance: tokens are pushed to the pair and
///         {swap} is called low-level. The pair's own K-invariant check is the final backstop on amounts.
interface IV2Pair {
    function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
}

/// @notice Fusebox session-grant policy seam. The vault calls this ONCE per session, at registration,
///         to validate the requested caps against vault ceilings and live fuse state (e.g. Breaker intact).
///         It MUST revert if the grant is not permitted. It is deliberately never consulted by the
///         PQ-pure cold paths (mlDsaKillSwitch / coldSweep / rotate), which keep cold custody fuse-free.
/// @dev    Not `view`: the production Fusebox adapter evaluates live circuits and charges a USDT0 fee
///         (sponsored by the relayer), which mutates state. The native fallback is a pure ceiling check.
interface IFusePolicy {
    function checkSessionGrant(address vault, address sessionKey, uint128 dailyCap, uint128 perTxCap) external;
}

/// @notice A quantum canary: a contract whose on-chain uncompressed secp256k1 pubkey is the only thing an
///         adversary with a quantum computer can attack. Once `tripped` (its key recovered and used to claim
///         a bounty, or an owner-triggered demo), it is permanently true and the vault freezes ECDSA paths.
interface IQuantumCanary {
    function tripped() external view returns (bool);
}
