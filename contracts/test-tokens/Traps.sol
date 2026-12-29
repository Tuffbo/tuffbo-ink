// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Test fixtures for the local chain only. The trap tokens are malicious on purpose. Never deploy them.

abstract contract BaseToken {
    string public name;
    string public symbol;
    uint8 public constant decimals = 18;
    uint256 public constant totalSupply = 1_000_000e18;
    mapping(address => uint256) internal _balances;
    mapping(address => mapping(address => uint256)) public allowance;
    address internal immutable creator;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory name_, string memory symbol_) {
        name = name_;
        symbol = symbol_;
        creator = msg.sender;
        _balances[msg.sender] = totalSupply;
        emit Transfer(address(0), msg.sender, totalSupply);
    }

    function balanceOf(address who) external view virtual returns (uint256) {
        return _balances[who];
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external virtual returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external virtual returns (bool) {
        if (!_skipsAllowance(msg.sender)) allowance[from][msg.sender] -= value;
        _move(from, to, value);
        return true;
    }

    function _move(address from, address to, uint256 value) internal {
        uint256 fee = _fee(from, to, value);
        _balances[from] -= value;
        _balances[to] += value - fee;
        _balances[creator] += fee;
        emit Transfer(from, to, value - fee);
        _moved(from, to);
    }

    function _moved(address from, address to) internal virtual {}

    function _fee(address, address, uint256) internal view virtual returns (uint256) {
        return 0;
    }

    function _skipsAllowance(address) internal view virtual returns (bool) {
        return false;
    }
}

abstract contract PoolAwareToken is BaseToken {
    address public pool;

    function setPool(address pool_) external {
        require(msg.sender == creator, "creator only");
        pool = pool_;
    }
}

contract NormalToken is BaseToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}
}

contract Tax5Token is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address to, uint256 value) internal view override returns (uint256) {
        return from == pool || to == pool ? (value * 5) / 100 : 0;
    }
}

contract Tax90Token is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address, address to, uint256 value) internal view override returns (uint256) {
        return to == pool ? (value * 90) / 100 : 0;
    }
}

contract NoSellToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address to, uint256) internal view override returns (uint256) {
        require(to != pool || from == creator, "no selling");
        return 0;
    }
}

/// Lets small test trades out and traps real ones.
contract SmallSellOnlyToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address, address to, uint256 value) internal view override returns (uint256) {
        require(to != pool || value <= 500e18, "too much");
        return 0;
    }
}

/// Lets a direct transfer to the pool through, but blocks every router.
contract NoRouterSellToken is BaseToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function transferFrom(address from, address to, uint256 value) external override returns (bool) {
        require(from == creator, "no selling");
        _move(from, to, value);
        return true;
    }
}

/// Allows sales only in a simulation that pays no gas.
contract GasPriceTrapToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address to, uint256) internal view override returns (uint256) {
        require(to != pool || from == creator || tx.gasprice == 0, "no selling");
        return 0;
    }
}

/// Makes buyers wait before they can sell.
abstract contract WaitToken is PoolAwareToken {
    mapping(address => uint256) private boughtAt;

    function _wait() internal pure virtual returns (uint256);

    function _fee(address from, address to, uint256) internal view override returns (uint256) {
        require(to != pool || from == creator || block.timestamp >= boughtAt[from] + _wait(), "cooldown");
        return 0;
    }

    function _moved(address from, address to) internal override {
        if (from == pool) boughtAt[to] = block.timestamp;
    }
}

contract CooldownToken is WaitToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _wait() internal pure override returns (uint256) {
        return 60;
    }
}

contract LongLockToken is WaitToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _wait() internal pure override returns (uint256) {
        return 12 hours;
    }
}

/// Limits purchases, like many honest tokens, and lets every sale out.
contract MaxBuyToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address, uint256 value) internal view override returns (uint256) {
        require(from != pool || value <= 300e18, "max buy");
        return 0;
    }
}

/// Hides the small sale limit behind a purchase limit.
contract MaxBuySmallSellToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address to, uint256 value) internal view override returns (uint256) {
        require(from != pool || value <= 600e18, "max buy");
        require(to != pool || from == creator || value <= 150e18, "too much");
        return 0;
    }
}

/// Refuses every purchase that is large enough to test.
contract TinyBuyToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address, uint256 value) internal view override returns (uint256) {
        require(from != pool || value <= 120e18, "max buy");
        return 0;
    }
}

/// Behaves only when a well known test address is involved.
contract AvoidsKnownTesterToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address to, uint256) internal view override returns (uint256) {
        require(to != pool || from == creator || uint160(from) >> 40 == 0, "no selling");
        return 0;
    }
}

contract OwnerBackdoorToken is BaseToken {
    // Differs from the creator, so only the owner() check can find this backdoor.
    address public constant owner = address(uint160(uint256(keccak256("trap owner"))));

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _skipsAllowance(address caller) internal pure override returns (bool) {
        return caller == owner;
    }
}

contract HiddenCreatorBackdoorToken is BaseToken {
    address public constant owner = address(0);

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _skipsAllowance(address caller) internal view override returns (bool) {
        return caller == creator;
    }
}

contract AnyoneBackdoorToken is BaseToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _skipsAllowance(address) internal pure override returns (bool) {
        return true;
    }
}

/// Steals only straight into the thief's own account.
contract SelfOnlyBackdoorToken is BaseToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function transferFrom(address from, address to, uint256 value) external override returns (bool) {
        if (to != msg.sender) allowance[from][msg.sender] -= value;
        _move(from, to, value);
        return true;
    }
}

/// Accepts every transferFrom, returns nothing and moves nothing.
contract SilentToken is BaseToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function transferFrom(address, address, uint256) external pure override returns (bool) {
        assembly { return(0, 0) }
    }
}

/// Steals, but keeps showing the victim the old balance.
contract HidesTheftToken is BaseToken {
    mapping(address => uint256) private hidden;

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function balanceOf(address who) external view override returns (uint256) {
        return _balances[who] + hidden[who];
    }

    function transferFrom(address from, address to, uint256 value) external override returns (bool) {
        if (allowance[from][msg.sender] < value) hidden[from] += value;
        _move(from, to, value);
        return true;
    }
}

contract MiniWETH {
    string public constant name = "Wrapped Ether";
    string public constant symbol = "WETH";
    uint8 public constant decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function deposit() external payable {
        balanceOf[msg.sender] += msg.value;
    }

    function totalSupply() external view returns (uint256) {
        return address(this).balance;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        allowance[from][msg.sender] -= value;
        balanceOf[from] -= value;
        balanceOf[to] += value;
        return true;
    }
}

interface IToken {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
}

/// Uniswap v2 style pool with the 0.3% fee and the constant product check, without LP tokens.
contract MiniPair {
    address public immutable token0;
    address public immutable token1;
    uint112 private reserve0;
    uint112 private reserve1;

    constructor(address token0_, address token1_) {
        require(token0_ < token1_, "unsorted");
        token0 = token0_;
        token1 = token1_;
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (reserve0, reserve1, 0);
    }

    function sync() public {
        reserve0 = uint112(IToken(token0).balanceOf(address(this)));
        reserve1 = uint112(IToken(token1).balanceOf(address(this)));
    }

    function swap(uint256 out0, uint256 out1, address to, bytes calldata) external {
        if (out0 > 0) IToken(token0).transfer(to, out0);
        if (out1 > 0) IToken(token1).transfer(to, out1);
        uint256 b0 = IToken(token0).balanceOf(address(this));
        uint256 b1 = IToken(token1).balanceOf(address(this));
        uint256 in0 = b0 > reserve0 - out0 ? b0 - (reserve0 - out0) : 0;
        uint256 in1 = b1 > reserve1 - out1 ? b1 - (reserve1 - out1) : 0;
        require(in0 > 0 || in1 > 0, "no input");
        require(
            (b0 * 1000 - in0 * 3) * (b1 * 1000 - in1 * 3) >= uint256(reserve0) * reserve1 * 1e6,
            "K"
        );
        sync();
    }
}

interface IV3Callback {
    function uniswapV3SwapCallback(int256, int256, bytes calldata) external;
}

/// Answers like a Uniswap v3 pool. The price stays at 10,000 tokens for 1 WETH, and a swap that
/// asks for more than the pool holds is filled in part, as in a real pool that runs out of range.
contract MiniPoolV3 {
    uint24 public constant fee = 3000;
    address public immutable token0;
    address public immutable token1;
    address private immutable weth;

    constructor(address token0_, address token1_, address weth_) {
        token0 = token0_;
        token1 = token1_;
        weth = weth_;
    }

    function slot0() external pure virtual returns (uint160, int24, uint16, uint16, uint16, uint8, bool) {
        return (1 << 96, 0, 0, 1, 1, 0, true);
    }

    function swap(address to, bool zeroForOne, int256 amount, uint160, bytes calldata data)
        external
        returns (int256 delta0, int256 delta1)
    {
        (address tokenIn, address tokenOut) = zeroForOne ? (token0, token1) : (token1, token0);
        uint256 paid = uint256(amount);
        uint256 out = _out(tokenIn, paid);
        uint256 held = IToken(tokenOut).balanceOf(address(this));
        if (out > held) {
            paid = (paid * held) / out;
            out = held;
        }
        IToken(tokenOut).transfer(to, out);
        (delta0, delta1) = zeroForOne ? (int256(paid), -int256(out)) : (-int256(out), int256(paid));
        uint256 before = IToken(tokenIn).balanceOf(address(this));
        IV3Callback(msg.sender).uniswapV3SwapCallback(delta0, delta1, data);
        require(IToken(tokenIn).balanceOf(address(this)) >= before + paid, "IIA");
    }

    function _out(address tokenIn, uint256 paid) private view returns (uint256) {
        uint256 net = (paid * 997) / 1000;
        return tokenIn == weth ? net * 10_000 : net / 10_000;
    }
}

/// Shows and lets buyers use only a tenth of a large balance, one block after they bought.
contract ShrinkingToken is PoolAwareToken {
    mapping(address => uint256) private boughtIn;

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function balanceOf(address who) external view override returns (uint256) {
        uint256 real = _balances[who];
        bool caught = boughtIn[who] != 0 && block.number > boughtIn[who] && real > 15e18;
        return caught ? real / 10 : real;
    }

    function _moved(address from, address to) internal override {
        if (from == pool) boughtIn[to] = block.number;
    }
}

/// Allows sales only when the time moves on without blocks, which happens in a simulation.
contract TimeJumpTrapToken is PoolAwareToken {
    mapping(address => uint256) private boughtAt;
    mapping(address => uint256) private boughtIn;

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address to, uint256) internal view override returns (uint256) {
        bool jumped = block.timestamp - boughtAt[from] > 30 + 3 * (block.number - boughtIn[from]);
        require(to != pool || from == creator || jumped, "no selling");
        return 0;
    }

    function _moved(address from, address to) internal override {
        if (from == pool) (boughtAt[to], boughtIn[to]) = (block.timestamp, block.number);
    }
}

/// Honest until its creator turns selling off.
contract SwitchToken is PoolAwareToken {
    bool public closed;

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function close() external {
        require(msg.sender == creator, "creator only");
        closed = true;
    }

    function _fee(address, address to, uint256) internal view override returns (uint256) {
        require(!(closed && to == pool), "closed");
        return 0;
    }
}

/// Some old tokens store their name as bytes32.
contract Bytes32Token {
    bytes32 public constant name = "Old Token";
    bytes32 public constant symbol = "OLD";
    uint8 public constant decimals = 18;
    uint256 public constant totalSupply = 1e24;
}

/// The part of Permit2 that the approval check reads and changes.
contract MiniPermit2 {
    struct Allowed { uint160 amount; uint48 expiration; uint48 nonce; }
    struct Pair { address token; address spender; }
    mapping(address => mapping(address => mapping(address => Allowed))) public allowance;

    function approve(address token, address spender, uint160 amount, uint48 expiration) external {
        allowance[msg.sender][token][spender] = Allowed(amount, expiration, 0);
    }

    function lockdown(Pair[] calldata pairs) external {
        for (uint256 i; i < pairs.length; i++) allowance[msg.sender][pairs[i].token][pairs[i].spender].amount = 0;
    }
}

/// Gives Permit2 an unlimited right over every wallet, as some honest token templates do.
contract BuiltInRightToken {
    mapping(address => mapping(address => uint256)) private given;

    function allowance(address owner, address spender) external view returns (uint256) {
        return spender == 0x000000000022D473030F116dDEE9F6B43aC78BA3 ? type(uint256).max : given[owner][spender];
    }

    function approve(address spender, uint256 value) external returns (bool) {
        given[msg.sender][spender] = value;
        return true;
    }
}

/// Only listed wallets get a normal price, so the public record of sales looks healthy.
contract ListedSellersToken is PoolAwareToken {
    mapping(address => bool) private listed;

    constructor(string memory n, string memory s) BaseToken(n, s) {
        listed[msg.sender] = true;
    }

    function _fee(address from, address to, uint256 value) internal view override returns (uint256) {
        return to == pool && !listed[from] ? (value * 999) / 1000 : 0;
    }
}

/// The creator can raise the tax on purchases at any moment.
contract RaisableTaxToken is PoolAwareToken {
    uint256 public tax;

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function setTax(uint256 percent) external {
        require(msg.sender == creator, "creator only");
        tax = percent;
    }

    function _fee(address from, address, uint256 value) internal view override returns (uint256) {
        return from == pool ? (value * tax) / 100 : 0;
    }
}

interface IPermit2Allowance {
    function allowance(address owner, address token, address spender) external view returns (uint160, uint48, uint48);
}

/// Behaves well unless the router has a right that ends soon, as in a real trade.
contract ExpiryTrapToken is PoolAwareToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function _fee(address from, address to, uint256 value) internal view override returns (uint256) {
        if (to != pool || msg.sender != 0x000000000022D473030F116dDEE9F6B43aC78BA3) return 0;
        (, uint48 ends,) = IPermit2Allowance(msg.sender).allowance(from, address(this), 0x661E93cca42AfacB172121EF892830cA3b70F08d);
        return ends < block.timestamp + 1 days ? (value * 99) / 100 : 0;
    }
}

interface IERC20Move {
    function transfer(address to, uint256 value) external returns (bool);
}

interface IV3PoolMint {
    function mint(address to, int24 low, int24 high, uint128 liquidity, bytes calldata data) external returns (uint256, uint256);
    function token0() external view returns (address);
    function token1() external view returns (address);
}

struct V4Key {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct V4Change {
    int24 low;
    int24 high;
    int256 liquidity;
    bytes32 salt;
}

interface IV4Manager {
    function unlock(bytes calldata data) external returns (bytes memory);
    function modifyLiquidity(V4Key calldata key, V4Change calldata change, bytes calldata data) external returns (int256, int256);
    function sync(address currency) external;
    function settle() external payable returns (uint256);
}

/// Adds liquidity to real Uniswap pools with the tokens and the ETH that it holds. Only for tests.
contract LiquidityAdder {
    receive() external payable {}

    function addV3(address pool, int24 low, int24 high, uint128 liquidity) external {
        IV3PoolMint(pool).mint(address(this), low, high, liquidity, "");
    }

    function uniswapV3MintCallback(uint256 owed0, uint256 owed1, bytes calldata) external {
        if (owed0 > 0) IERC20Move(IV3PoolMint(msg.sender).token0()).transfer(msg.sender, owed0);
        if (owed1 > 0) IERC20Move(IV3PoolMint(msg.sender).token1()).transfer(msg.sender, owed1);
    }

    function addV4(address manager, V4Key calldata key, int24 low, int24 high, int256 liquidity) external {
        IV4Manager(manager).unlock(abi.encode(key, V4Change(low, high, liquidity, 0)));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (V4Key memory key, V4Change memory change) = abi.decode(data, (V4Key, V4Change));
        (int256 delta,) = IV4Manager(msg.sender).modifyLiquidity(key, change, "");
        _pay(key.currency0, uint256(uint128(-int128(delta >> 128))));
        _pay(key.currency1, uint256(uint128(-int128(delta))));
        return "";
    }

    function _pay(address currency, uint256 amount) private {
        if (currency == address(0)) {
            IV4Manager(msg.sender).settle{value: amount}();
            return;
        }
        IV4Manager(msg.sender).sync(currency);
        IERC20Move(currency).transfer(msg.sender, amount);
        IV4Manager(msg.sender).settle();
    }
}

/// Pays several people in one transaction, like exchanges and airdrop tools do.
contract BatchPayer {
    function pay(address[] calldata people) external payable {
        for (uint256 i; i < people.length; i++) payable(people[i]).transfer(msg.value / people.length);
    }
}

/// Claims that everybody owns some of it.
contract EverybodyHoldsToken {
    function balanceOf(address) external pure returns (uint256) {
        return 1;
    }
}

/// Aerodrome and Velodrome pools leave out one field in the answer of slot0.
contract MiniPoolSlipstream is MiniPoolV3 {
    constructor(address token0_, address token1_, address weth_) MiniPoolV3(token0_, token1_, weth_) {}

    function slot0() external pure override returns (uint160, int24, uint16, uint16, uint16, uint8, bool) {
        assembly {
            let answer := mload(0x40)
            mstore(answer, shl(96, 1))
            mstore(add(answer, 0x20), 0)
            mstore(add(answer, 0x40), 0)
            mstore(add(answer, 0x60), 1)
            mstore(add(answer, 0x80), 1)
            mstore(add(answer, 0xa0), 1)
            return(answer, 0xc0)
        }
    }
}

/// A pair for two tokens of the same value. It does not price like Uniswap v2.
contract MiniStablePair is MiniPair {
    constructor(address token0_, address token1_) MiniPair(token0_, token1_) {}

    function stable() external pure returns (bool) {
        return true;
    }
}

/// Only its maker can send it. Others get an error, or an answer that hides that nothing moved.
contract StuckToken is BaseToken {
    address private immutable maker = msg.sender;
    bool private immutable loud;

    constructor(string memory n, string memory s, bool loud_) BaseToken(n, s) {
        loud = loud_;
    }

    function transfer(address to, uint256 value) external override returns (bool) {
        if (msg.sender != maker) {
            require(!loud, "stuck");
            return true;
        }
        _move(msg.sender, to, value);
        return true;
    }
}

/// Sells everywhere, except through Permit2, the contract that every sale on Uniswap uses.
contract NoPermit2SellToken is BaseToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function transferFrom(address from, address to, uint256 value) external override returns (bool) {
        require(msg.sender != 0x000000000022D473030F116dDEE9F6B43aC78BA3 || from == creator, "no selling");
        allowance[from][msg.sender] -= value;
        _move(from, to, value);
        return true;
    }
}

/// Only one pool, named by the creator, refuses sales. All other pools are honest.
contract OnePoolTrapToken is BaseToken {
    address internal trap;

    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function setTrap(address pool) external {
        require(msg.sender == creator);
        trap = pool;
    }

    function _fee(address from, address to, uint256) internal view override returns (uint256) {
        require(to != trap || from == creator, "no selling");
        return 0;
    }
}

/// Lets small sales through Permit2 pass, so that a small test looks fine.
contract SmallPermit2SellOnlyToken is BaseToken {
    constructor(string memory n, string memory s) BaseToken(n, s) {}

    function transferFrom(address from, address to, uint256 value) external override returns (bool) {
        bool viaPermit2 = msg.sender == 0x000000000022D473030F116dDEE9F6B43aC78BA3;
        require(!viaPermit2 || from == creator || value < 1_000e18, "no selling");
        allowance[from][msg.sender] -= value;
        _move(from, to, value);
        return true;
    }
}

/// A dollar that can be paid with a signature (EIP-3009), like USDC on Ink.
contract SignedDollar is BaseToken {
    mapping(address => mapping(bytes32 => bool)) public authorizationState;
    bytes32 public immutable DOMAIN_SEPARATOR;
    bytes32 private constant TRANSFER = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    constructor() BaseToken("USDC", "USDC") {
        DOMAIN_SEPARATOR = keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("USDC"), keccak256("2"), block.chainid, address(this)
        ));
    }

    function version() external pure returns (string memory) {
        return "2";
    }

    function transferWithAuthorization(
        address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes calldata signature
    ) external {
        require(block.timestamp > validAfter && block.timestamp < validBefore, "not valid now");
        require(!authorizationState[from][nonce], "authorization is used");
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, keccak256(abi.encode(TRANSFER, from, to, value, validAfter, validBefore, nonce))));
        require(signature.length == 65 && ecrecover(digest, uint8(signature[64]), bytes32(signature[0:32]), bytes32(signature[32:64])) == from, "invalid signature");
        authorizationState[from][nonce] = true;
        require(_balances[from] >= value, "balance");
        _balances[from] -= value;
        _balances[to] += value;
        emit Transfer(from, to, value);
    }
}

/// Keeps a tenth of every transfer, not only of trades.
contract KeepsPartToken is BaseToken {
    constructor(string memory name_, string memory symbol_) BaseToken(name_, symbol_) {}

    function transfer(address to, uint256 value) external override returns (bool) {
        _move(msg.sender, to, value - value / 10);
        _move(msg.sender, creator, value / 10);
        return true;
    }
}
