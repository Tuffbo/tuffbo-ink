// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
}

interface IPairV2 {
    function token0() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function swap(uint256, uint256, address, bytes calldata) external;
}

interface IPoolV3 {
    function token0() external view returns (address);
    function swap(address, bool, int256, uint160, bytes calldata) external returns (int256, int256);
}

struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct SwapParams {
    bool zeroForOne;
    int256 amountSpecified;
    uint160 sqrtPriceLimitX96;
}

interface IPoolManager {
    function unlock(bytes calldata) external returns (bytes memory);
    function swap(PoolKey memory, SwapParams memory, bytes calldata) external returns (int256);
    function sync(address) external;
    function settle() external payable returns (uint256);
    function take(address, address, uint256) external;
}

/// A router that exists only inside eth_simulateV1. The code is injected with a state override, so it
/// has no constructor and no storage. The caller holds the tokens and approves this contract, as with
/// a real router. Every swap returns what the caller received and what the caller paid.
contract Taster {
    /// Trades the caller's whole balance of the input currency.
    uint256 internal constant ALL = type(uint256).max;

    /// Wraps the token's own refusal, so that a token can not imitate an error of the pool.
    error PayFailed(bytes reason);

    struct Order {
        PoolKey key;
        bool zeroForOne;
        uint256 amount;
        bytes hookData;
        address payer;
        bool payFirst;
    }

    /// The PoolManager's answer when less arrived than was owed, which is what a transfer tax causes.
    bytes4 internal constant NOT_SETTLED = bytes4(keccak256("CurrencyNotSettled()"));
    uint160 internal constant MIN_PRICE = 4295128740;
    uint160 internal constant MAX_PRICE = 1461446703485210103287273052203988822378723970341;

    receive() external payable {}

    function swapV2(address pair, address tokenIn, address tokenOut, uint256 amountIn, uint256 feeBps)
        external
        returns (uint256 received, uint256 paid)
    {
        uint256 before = _balance(tokenOut, msg.sender);
        paid = _amount(tokenIn, amountIn);
        _pull(tokenIn, msg.sender, pair, paid);

        bool zeroIn = IPairV2(pair).token0() == tokenIn;
        uint256 out = _quoteV2(pair, tokenIn, zeroIn, feeBps);
        IPairV2(pair).swap(zeroIn ? 0 : out, zeroIn ? out : 0, msg.sender, "");
        received = _balance(tokenOut, msg.sender) - before;
    }

    function swapV3(address pool, address tokenIn, address tokenOut, uint256 amountIn)
        external
        returns (uint256 received, uint256 paid)
    {
        uint256 before = _balance(tokenOut, msg.sender);
        bool zeroIn = IPoolV3(pool).token0() == tokenIn;
        (int256 delta0, int256 delta1) = IPoolV3(pool).swap(
            msg.sender,
            zeroIn,
            int256(_amount(tokenIn, amountIn)),
            zeroIn ? MIN_PRICE : MAX_PRICE,
            abi.encode(tokenIn, msg.sender)
        );
        paid = uint256(zeroIn ? delta0 : delta1);
        received = _balance(tokenOut, msg.sender) - before;
    }

    function uniswapV3SwapCallback(int256 delta0, int256 delta1, bytes calldata data) external {
        (address token, address payer) = abi.decode(data, (address, address));
        _pull(token, payer, msg.sender, uint256(delta0 > 0 ? delta0 : delta1));
    }

    /// Uniswap and its copies have the same functions, so the caller names the manager.
    function swapV4(IPoolManager manager, PoolKey calldata key, bool zeroForOne, uint256 amountIn, bytes calldata hookData)
        external
        payable
        returns (uint256 received, uint256 paid)
    {
        address tokenOut = zeroForOne ? key.currency1 : key.currency0;
        uint256 before = _balance(tokenOut, msg.sender);
        uint256 amount = msg.value > 0 ? msg.value : _amount(zeroForOne ? key.currency0 : key.currency1, amountIn);
        Order memory order = Order(key, zeroForOne, amount, hookData, msg.sender, false);

        // Routers swap and then pay, and some tokens accept no other order. A token with a transfer tax
        // needs the opposite, because the pool must count what arrived.
        try manager.unlock(abi.encode(order)) returns (bytes memory result) {
            paid = abi.decode(result, (uint256));
        } catch (bytes memory reason) {
            if (bytes4(reason) != NOT_SETTLED) {
                assembly { revert(add(reason, 32), mload(reason)) }
            }
            order.payFirst = true;
            paid = abi.decode(manager.unlock(abi.encode(order)), (uint256));
        }
        received = _balance(tokenOut, msg.sender) - before;
        if (address(this).balance > 0) payable(msg.sender).transfer(address(this).balance);
    }

    /// The manager is the caller of this and everything below.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        Order memory order = abi.decode(data, (Order));
        address currencyIn = order.zeroForOne ? order.key.currency0 : order.key.currency1;
        // Only a transfer tax justifies the unusual order. Without one, the refusal of the usual order stands.
        uint256 arrived = order.payFirst ? _settle(currencyIn, order.payer, order.amount) : 0;
        require(arrived < order.amount, "no transfer tax");

        (int256 deltaIn, int256 deltaOut) = _swap(order, order.payFirst ? arrived : order.amount);
        _close(currencyIn, order.payer, deltaIn + int256(arrived));
        _close(order.zeroForOne ? order.key.currency1 : order.key.currency0, order.payer, deltaOut);
        uint256 used = uint256(-deltaIn);
        return abi.encode(order.payFirst ? (order.amount * used) / arrived : used);
    }

    function _swap(Order memory order, uint256 amount) internal returns (int256 deltaIn, int256 deltaOut) {
        int256 delta = IPoolManager(msg.sender).swap(
            order.key,
            SwapParams(order.zeroForOne, -int256(amount), order.zeroForOne ? MIN_PRICE : MAX_PRICE),
            order.hookData
        );
        (deltaIn, deltaOut) = (int128(delta >> 128), int128(delta));
        if (!order.zeroForOne) (deltaIn, deltaOut) = (deltaOut, deltaIn);
    }

    function _close(address currency, address payer, int256 net) internal {
        if (net > 0) IPoolManager(msg.sender).take(currency, payer, uint256(net));
        if (net < 0) _settle(currency, payer, uint256(-net));
    }

    function _settle(address currency, address payer, uint256 amount) internal returns (uint256) {
        if (currency == address(0)) return IPoolManager(msg.sender).settle{value: amount}();
        IPoolManager(msg.sender).sync(currency);
        _pull(currency, payer, msg.sender, amount);
        return IPoolManager(msg.sender).settle();
    }

    function _quoteV2(address pair, address tokenIn, bool zeroIn, uint256 feeBps) internal view returns (uint256 out) {
        (uint256 rIn, uint256 rOut,) = IPairV2(pair).getReserves();
        if (!zeroIn) (rIn, rOut) = (rOut, rIn);
        // The pool counts what arrived, which is less than what was sent for a taxed token.
        uint256 arrived = (IERC20(tokenIn).balanceOf(pair) - rIn) * (10_000 - feeBps);
        out = (arrived * rOut) / (rIn * 10_000 + arrived);
        require(out > 0, "output too small");
    }

    function _amount(address currency, uint256 amount) internal view returns (uint256) {
        return amount == ALL ? _balance(currency, msg.sender) : amount;
    }

    /// The zero address is ETH.
    function _balance(address currency, address who) internal view returns (uint256) {
        return currency == address(0) ? who.balance : IERC20(currency).balanceOf(who);
    }

    /// Uses the caller's approval, like a real router. Accepts tokens that return nothing.
    function _pull(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory ret) =
            token.call(abi.encodeWithSignature("transferFrom(address,address,uint256)", from, to, amount));
        if (!ok) revert PayFailed(ret);
        require(ret.length == 0 || abi.decode(ret, (bool)), "transferFrom returned false");
    }
}
