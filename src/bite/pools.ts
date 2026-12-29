import {
  decodeAbiParameters,
  encodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  getAddress,
  hexToBigInt,
  isAddressEqual,
  keccak256,
  parseAbi,
  parseAbiItem,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { inkClient } from '../ink.ts'
import { randomAddress, simulate, type CallResult } from './simulate.ts'
import { CALAMARI_MANAGER, MIN_POOL_USD, POOL_MANAGER, type Pool, type PoolKey } from './trade.ts'

/** This node allows 10,000 blocks for each log request. The main node allows 1,000. */
const LOGS_RPC = 'https://rpc-qnd.inkonchain.com'
let shared: PublicClient | undefined
/** Reads old events. The other public node allows a smaller range. One queue serves all checks, because this node refuses work when it is busy. */
export const logsClient = (): PublicClient => (shared ??= inkClient([LOGS_RPC], { atOnce: 5 }))
const HALF_WINDOW = 4_500n

const abi = parseAbi([
  'function getReserves() view returns (uint112,uint112,uint32)',
  'function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)',
  'function fee() view returns (uint24)',
  'function stable() view returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
])
const initialize = parseAbiItem(
  'event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)',
)
const poolKeyAbi = [
  { type: 'address' },
  { type: 'address' },
  { type: 'uint24' },
  { type: 'int24' },
  { type: 'address' },
] as const

/** The name that the market data gives to each exchange. */
const MANAGERS: Record<string, Address> = { uniswap: POOL_MANAGER, calamari: CALAMARI_MANAGER }

type Pair = {
  dexId?: string
  pairAddress: string
  labels?: string[] | null
  pairCreatedAt?: number
  baseToken: { address: string }
  quoteToken: { address: string }
  /** The price of the token in dollars, and in the quote token. */
  priceUsd?: string
  priceNative?: string
  liquidity?: { usd?: number; quote?: number }
}

const words = (r: CallResult | undefined) => (r?.ok ? (r.data.length - 2) / 64 : 0)

async function read(
  client: PublicClient,
  calls: {
    to: Address
    functionName: 'getReserves' | 'slot0' | 'fee' | 'stable' | 'decimals' | 'balanceOf'
    args?: [Address]
  }[],
) {
  const blocks = await simulate(
    client,
    [],
    [
      calls.map(({ to, functionName, args }) => ({
        from: randomAddress(),
        to,
        data: encodeFunctionData({ abi, functionName, args } as Parameters<typeof encodeFunctionData>[0]),
      })),
    ],
  )
  return blocks[0]!
}

async function contractPool(
  client: PublicClient,
  token: Address,
  quote: Address,
  address: Address,
): Promise<Pool | null> {
  const [reserves, slot0, fee, held, stable] = await read(client, [
    { to: address, functionName: 'getReserves' },
    { to: address, functionName: 'slot0' },
    { to: address, functionName: 'fee' },
    { to: quote, functionName: 'balanceOf', args: [address] },
    { to: address, functionName: 'stable' },
  ])
  if (!held?.ok || words(held) !== 1) return null
  const base = { token, quote, quoteReserve: hexToBigInt(held.data) }
  // A pair for tokens of equal value has another price formula. Our test would report a wrong loss.
  if (stable?.ok && words(stable) === 1 && hexToBigInt(stable.data) === 1n) return null
  if (words(reserves) === 3) return { ...base, kind: 'v2', address }
  // The answer of Aerodrome and Velodrome has one field less than that of Uniswap.
  if (words(slot0) >= 6 && fee?.ok && words(fee) === 1)
    return { ...base, kind: 'v3', address, fee: Number(hexToBigInt(fee.data)) }
  return null
}

async function blockAt(client: PublicClient, seconds: bigint): Promise<bigint> {
  let block = await client.getBlock()
  // Ink makes one block each second, so the estimate converges in a few steps.
  for (let i = 0; i < 4 && block.timestamp !== seconds; i++) {
    const guess = block.number + (seconds - block.timestamp)
    if (guess < 0n) return 0n
    try {
      block = await client.getBlock({ blockNumber: guess })
    } catch {
      break
    }
  }
  return block.number
}

/**
 * Only known managers count, because anyone can publish an event that looks like a pool. The id contains only
 * the key, so anyone can also open a pool with the same id at the other exchange. Then the first is not taken by chance.
 */
async function readPoolKey(
  client: PublicClient,
  old: PublicClient,
  id: Hex,
  { dexId = '', pairCreatedAt: createdAt = 0 }: Pair,
): Promise<{ manager: Address; key: PoolKey; createdBlock: bigint } | null> {
  const [middle, newest] = await Promise.all([
    blockAt(client, BigInt(Math.floor(createdAt / 1000))),
    client.getBlock(),
  ])
  const known = Object.hasOwn(MANAGERS, dexId) ? MANAGERS[dexId]! : undefined
  const logs = (
    await old.getLogs({
      address: known ? [known] : Object.values(MANAGERS),
      event: initialize,
      args: { id },
      strict: true,
      fromBlock: middle > HALF_WINDOW ? middle - HALF_WINDOW : 0n,
      // Nodes refuse a block that does not exist yet, which is where the window of a new pool would end.
      toBlock: middle + HALF_WINDOW < newest.number ? middle + HALF_WINDOW : 'latest',
    })
  ).filter((log) => !known || isAddressEqual(log.address, known))
  if (logs.length > 1) throw new Error('the pool exists at two exchanges')
  const found = logs[0]?.args
  if (!found) return null
  const { currency0, currency1, fee, tickSpacing, hooks } = found
  // The id is the hash of the key, so a wrong answer from the node can not pass.
  const hash = keccak256(encodeAbiParameters(poolKeyAbi, [currency0, currency1, fee, tickSpacing, hooks]))
  return hash === id.toLowerCase()
    ? {
        manager: getAddress(logs[0]!.address),
        key: { currency0, currency1, fee, tickSpacing, hooks },
        createdBlock: logs[0]!.blockNumber,
      }
    : null
}

async function managerPool(
  client: PublicClient,
  old: PublicClient,
  token: Address,
  quote: Address,
  pair: Pair,
): Promise<Pool | null> {
  const made = await readPoolKey(client, old, pair.pairAddress as Hex, pair)
  if (!made && pair.labels?.includes('v4')) throw new Error('pool key not found')
  if (!made) return null
  let decimals = 18
  if (!isAddressEqual(quote, zeroAddress)) {
    const [d] = await read(client, [{ to: quote, functionName: 'decimals' }])
    if (!d?.ok || words(d) !== 1) return null
    decimals = decodeAbiParameters([{ type: 'uint8' }], d.data)[0]
  }
  return {
    kind: 'v4',
    token,
    quote,
    quoteReserve: parseUnits((pair.liquidity?.quote ?? 0).toFixed(Math.min(decimals, 12)), decimals),
    ...made,
  }
}

/** Money that people can use anywhere on Ink, with its decimals. A sale for any other token may bring nothing of value. */
const MONEY: Record<string, number> = {
  [zeroAddress]: 18,
  '0x4200000000000000000000000000000000000006': 18, // WETH
  '0x2D270e6886d130D724215A266106e6832161EAEd': 6, // USDC
  '0x0200C29006150606B650577BBE7B6248F58470c1': 6, // USD₮0
  '0xe343167631d89B6Ffc58B88d6b7fB0228795491D': 6, // USDG
  '0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98': 8, // kBTC
}

/** The price of one quote token in dollars, or null if it is not money or has no price. */
function moneyPrice({ quoteToken, priceUsd, priceNative }: Pair): number | null {
  if (MONEY[getAddress(quoteToken.address)] === undefined) return null
  const price = Number(priceUsd) / Number(priceNative)
  return Number.isFinite(price) && price > 0 ? price : null
}

/** More would make the check slow. The rest is counted in `untested`. */
const MOST_POOLS = 3

/**
 * The pool with the most money, and other pools with real money. The value that the market data gives for a
 * whole pool is not used, because it includes the token itself, whose price its creator can choose.
 * `skipped` says why a larger pool could not be used. The main market is then untested.
 */
export async function findPool(
  client: PublicClient,
  token: Address,
  fetchFn: typeof fetch = fetch,
  old: PublicClient = logsClient(),
): Promise<{ pool: Pool; others: Pool[]; untested: number; skipped?: string } | { reason: string }> {
  let listed: { pair: Pair; price: number | null; money: number }[]
  try {
    const res = await fetchFn(`https://api.dexscreener.com/tokens/v1/ink/${token}`, {
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    listed = ((await res.json()) as Pair[])
      .filter((p) => isAddressEqual(p.baseToken.address as Address, token))
      .map((pair) => {
        const price = moneyPrice(pair)
        return { pair, price, money: price === null ? 0 : (pair.liquidity?.quote ?? 0) * price }
      })
      .sort((a, b) => b.money - a.money || (b.pair.liquidity?.usd ?? 0) - (a.pair.liquidity?.usd ?? 0))
  } catch {
    return { reason: 'pool data unavailable' }
  }
  if (listed.length === 0) return { reason: 'no pool found' }

  let skipped: string | undefined,
    untested = 0
  const pools: Pool[] = []
  for (const { pair, price, money } of listed) {
    if (pools.length > 0) {
      // A pool against an unknown token has no value that we can trust, so it is always counted.
      if (price !== null && money < MIN_POOL_USD) continue
      if (price === null || pools.length === MOST_POOLS) {
        untested++
        continue
      }
    }
    let problem = 'it trades only in a kind of pool that we can not test yet'
    try {
      const quote = getAddress(pair.quoteToken.address)
      const pool =
        pair.pairAddress.length === 66
          ? await managerPool(client, old, token, quote, pair)
          : pair.pairAddress.length === 42
            ? await contractPool(client, token, quote, getAddress(pair.pairAddress))
            : null
      if (pool) {
        pools.push(
          price === null
            ? pool
            : { ...pool, usd: Number(formatUnits(pool.quoteReserve, MONEY[quote]!)) * price },
        )
        continue
      }
    } catch {
      problem = 'pool data unavailable'
    }
    if (pools.length > 0) untested++
    else if (skipped === undefined || problem === 'pool data unavailable') skipped = problem
  }
  const [pool, ...others] = pools
  return pool ? { pool, others, untested, ...(skipped !== undefined && { skipped }) } : { reason: skipped! }
}
