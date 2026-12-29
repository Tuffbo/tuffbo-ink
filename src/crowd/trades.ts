import {
  encodeAbiParameters,
  isAddressEqual,
  keccak256,
  parseAbiItem,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import type { Pool } from '../bite/trade.ts'

/** One swap in a pool. `money` is what the trader paid or received, in the other token of the pool. */
export type Swap = { hash: Hex; block: bigint; buy: boolean; money: bigint }
/** A swap with the wallet that signed it and the contract that this wallet called. */
export type Trade = Swap & { wallet: Address; via: Address | null; data: Hex; value: bigint }

const v2 = parseAbiItem(
  'event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)',
)
const v3 = parseAbiItem(
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
)
const v4 = parseAbiItem(
  'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
)
const KEY = [
  { type: 'address' },
  { type: 'address' },
  { type: 'uint24' },
  { type: 'int24' },
  { type: 'address' },
] as const
const size = (n: bigint) => (n < 0n ? -n : n)

/** The swaps of a pool in a range of blocks, the newest first. Throws if the node does not answer. */
export async function readSwaps(
  client: PublicClient,
  pool: Pool,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<Swap[]> {
  const range = { fromBlock, toBlock, strict: true } as const,
    moneyIsFirst = BigInt(pool.quote) < BigInt(pool.token)
  const swap = (log: { transactionHash: Hex; blockNumber: bigint }, buy: boolean, money: bigint): Swap => ({
    hash: log.transactionHash,
    block: log.blockNumber,
    buy,
    money,
  })
  if (pool.kind === 'v4') {
    const { currency0, currency1, fee, tickSpacing, hooks } = pool.key,
      id = keccak256(encodeAbiParameters(KEY, [currency0, currency1, fee, tickSpacing, hooks]))
    // The manager counts from the side of the trader: what they pay is negative.
    return (await client.getLogs({ address: pool.manager, event: v4, args: { id }, ...range }))
      .map((log) => {
        const m = moneyIsFirst ? log.args.amount0 : log.args.amount1
        return swap(log, m < 0n, size(m))
      })
      .reverse()
  }
  if (pool.kind === 'v3')
    return (await client.getLogs({ address: pool.address, event: v3, ...range }))
      .map((log) => {
        const m = moneyIsFirst ? log.args.amount0 : log.args.amount1
        return swap(log, m > 0n, size(m))
      })
      .reverse()
  return (await client.getLogs({ address: pool.address, event: v2, ...range }))
    .map((log) => {
      const { amount0In, amount1In, amount0Out, amount1Out } = log.args,
        [paid, got] = moneyIsFirst ? [amount0In, amount0Out] : [amount1In, amount1Out]
      return swap(log, paid > got, size(paid - got))
    })
    .reverse()
}

/** Adds who signed each swap. A transaction with several swaps in this pool counts once, with their sum. Unread ones are left out and counted. */
export async function withWallets(
  client: PublicClient,
  swaps: Swap[],
  most: number,
): Promise<{ trades: Trade[]; unread: number }> {
  const sums = new Map<Hex, Swap>()
  for (const s of swaps) {
    const before = sums.get(s.hash)
    if (!before && sums.size === most) break
    const signed = (x: Swap) => (x.buy ? x.money : -x.money),
      sum = signed(s) + (before ? signed(before) : 0n)
    sums.set(s.hash, { ...s, buy: sum >= 0n, money: size(sum) })
  }
  const read = await Promise.all(
    [...sums.values()].map(async (s): Promise<Trade | null> => {
      try {
        const { from, to, input, value } = await client.getTransaction({ hash: s.hash })
        return { ...s, wallet: from, via: to, data: input, value }
      } catch {
        return null
      }
    }),
  )
  const trades = read.filter((t) => t !== null)
  return { trades, unread: read.length - trades.length }
}

export const same = (a: Address | null, b: Address | null): boolean =>
  a !== null && b !== null && isAddressEqual(a, b)
