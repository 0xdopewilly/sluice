// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IFusePolicy, IQuantumCanary} from "../../src/sluice/interfaces/ISluice.sol";
import {QuantumSessionVault} from "../../src/sluice/QuantumSessionVault.sol";

/// @dev A session grant for one token. `minPrice` 0 and `maxPrice` max is a band that never binds.
function grantFor(address key, uint128 dailyCap, uint128 perTxCap, address token, uint128 minPrice, uint128 maxPrice)
    view
    returns (QuantumSessionVault.Grant memory g)
{
    g.sessionKey = key;
    g.dailyCap = dailyCap;
    g.perTxCap = perTxCap;
    g.expiry = uint64(block.timestamp + 7 days);
    g.markets = new QuantumSessionVault.Market[](1);
    g.markets[0] = QuantumSessionVault.Market(token, minPrice, maxPrice);
}

/// @dev WETH9-like mock of WOKB with an open test mint so the router can produce WOKB on sells.
contract MockWOKB is ERC20 {
    constructor() ERC20("Wrapped OKB", "WOKB") {}

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        _burn(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "okb send");
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    receive() external payable {
        _mint(msg.sender, msg.value);
    }
}

/// @dev Plain meme ERC20 with an open mint.
contract MockMeme is ERC20 {
    constructor(string memory n, string memory s) ERC20(n, s) {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Meme ERC20 that burns a 10% tax on every transfer (fee-on-transfer token), to exercise the
///      vault's balance-delta swap accounting. Mints are untaxed.
contract MockTaxMeme is ERC20 {
    uint256 public constant TAX_BPS = 1000; // 10%

    constructor() ERC20("Tax Pepe", "TAXPEPE") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (from != address(0) && to != address(0)) {
            uint256 tax = (value * TAX_BPS) / 10_000;
            if (tax > 0) super._update(to, address(0), tax); // burn the tax from the recipient
        }
    }
}

/// @dev A real Uniswap V2 constant-product pair with the canonical 997/1000 (0.30%) fee and K-invariant
///      check. Seed liquidity by minting both tokens to it and calling {sync}.
contract MockV2Pair {
    address public token0;
    address public token1;
    uint112 private reserve0;
    uint112 private reserve1;

    error InsufficientOutput();
    error InsufficientLiquidity();
    error InsufficientInput();
    error K();

    constructor(address t0, address t1) {
        token0 = t0;
        token1 = t1;
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (reserve0, reserve1, 0);
    }

    function sync() external {
        reserve0 = uint112(IERC20(token0).balanceOf(address(this)));
        reserve1 = uint112(IERC20(token1).balanceOf(address(this)));
    }

    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata) external {
        if (amount0Out == 0 && amount1Out == 0) revert InsufficientOutput();
        uint256 r0 = reserve0;
        uint256 r1 = reserve1;
        if (amount0Out >= r0 || amount1Out >= r1) revert InsufficientLiquidity();
        if (amount0Out > 0) IERC20(token0).transfer(to, amount0Out);
        if (amount1Out > 0) IERC20(token1).transfer(to, amount1Out);
        uint256 bal0 = IERC20(token0).balanceOf(address(this));
        uint256 bal1 = IERC20(token1).balanceOf(address(this));
        uint256 in0 = bal0 > r0 - amount0Out ? bal0 - (r0 - amount0Out) : 0;
        uint256 in1 = bal1 > r1 - amount1Out ? bal1 - (r1 - amount1Out) : 0;
        if (in0 == 0 && in1 == 0) revert InsufficientInput();
        // 0.30% fee: balanceAdjusted = balance*1000 - amountIn*3
        uint256 b0Adj = bal0 * 1000 - in0 * 3;
        uint256 b1Adj = bal1 * 1000 - in1 * 3;
        if (b0Adj * b1Adj < r0 * r1 * 1_000_000) revert K();
        reserve0 = uint112(bal0);
        reserve1 = uint112(bal1);
    }
}

/// @dev Uniswap V2-shaped factory: resolves a token pair to its {MockV2Pair}.
contract MockV2Factory {
    mapping(bytes32 => address) internal _pair;

    function _key(address a, address b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function setPair(address a, address b, address pair) external {
        _pair[_key(a, b)] = pair;
    }

    function getPair(address a, address b) external view returns (address) {
        return _pair[_key(a, b)];
    }
}

/// @dev Configurable session-grant policy. Counts calls; can be set to revert (grant rejected).
contract MockFusePolicy is IFusePolicy {
    bool public rejectAll;
    uint256 public calls;

    error Rejected();

    function setReject(bool r) external {
        rejectAll = r;
    }

    function checkSessionGrant(address, address, uint128, uint128) external {
        calls += 1;
        if (rejectAll) revert Rejected();
    }
}

/// @dev Trippable canary for vault tests.
contract MockCanary is IQuantumCanary {
    bool public tripped;

    function setTripped(bool t) external {
        tripped = t;
    }
}

/// @dev Length-aware stand-in for an X Layer PQ precompile: returns 32-byte 1 iff calldata length == EXP.
contract MockPrecompile {
    uint256 internal immutable EXP;

    constructor(uint256 exp_) {
        EXP = exp_;
    }

    fallback() external {
        uint256 want = EXP;
        assembly {
            switch eq(calldatasize(), want)
            case 1 {
                mstore(0x0, 1)
                return(0x0, 32)
            }
            default {
                mstore(0x0, 0)
                return(0x0, 32)
            }
        }
    }
}
