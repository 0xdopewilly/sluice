// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IWETH9, IV2Pair} from "./interfaces/ISluice.sol";

/// @title RoundTripProbe
/// @notice Never deployed. The app runs this code inside a free `eth_call` to ask one question before a coin goes on a
///         vault's list: if a vault buys it, can the vault sell it again? Some taxed coins trade their own tax in the
///         middle of a sale. That moves the pool after the vault has read it, and the pool then refuses the sale.
/// @dev The trade is the vault's own `_swap`, step for step.
contract RoundTripProbe {
    using SafeERC20 for IERC20;

    /// @return bought what a buy with this contract's whole balance gives
    /// @return back   the WOKB that selling all of it returns, or 0 when the sale is refused
    function run(IWETH9 wokb, IV2Pair pair, address coin) external returns (uint256 bought, uint256 back) {
        uint256 amount = address(this).balance;
        wokb.deposit{value: amount}();
        bought = this.swap(pair, address(wokb), coin, amount);
        try this.swap(pair, coin, address(wokb), bought) returns (uint256 got) {
            back = got;
        } catch {}
    }

    /// @notice The same question for a worse moment. Some coins save up their tax and trade it only once enough is there,
    ///         so a vault can sell them in one hour and not in the next. This fills that tax box first, then sells.
    /// @return back the WOKB that selling a small part returns, or 0 when the sale is refused
    function runFull(IWETH9 wokb, IV2Pair pair, address coin) external returns (uint256 back) {
        uint256 amount = address(this).balance;
        wokb.deposit{value: amount}();
        uint256 bought = this.swap(pair, address(wokb), coin, amount);
        IERC20(coin).safeTransfer(coin, bought / 2);
        try this.swap(pair, coin, address(wokb), bought / 100) returns (uint256 got) {
            back = got;
        } catch {}
    }

    function swap(IV2Pair pair, address tokenIn, address tokenOut, uint256 amountIn) external returns (uint256) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        bool inIsToken0 = tokenIn == pair.token0();
        (uint256 rIn, uint256 rOut) = inIsToken0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 had = IERC20(tokenIn).balanceOf(address(pair));
        IERC20(tokenIn).safeTransfer(address(pair), amountIn);
        uint256 withFee = (IERC20(tokenIn).balanceOf(address(pair)) - had) * 997;
        uint256 out = withFee * rOut / (rIn * 1000 + withFee);
        uint256 before = IERC20(tokenOut).balanceOf(address(this));
        pair.swap(inIsToken0 ? 0 : out, inIsToken0 ? out : 0, address(this), "");
        return IERC20(tokenOut).balanceOf(address(this)) - before;
    }
}
