import { getAddress, parseAbiItem, type Address, type PublicClient } from 'viem'
import { DOLLARS } from '../pay/dollars.ts'

/** One request for old events may cover 10,000 blocks. */
const RANGE = 9_600n
/** Ink makes one block every second. */
const DAY = 86_400n
const NEW_POOL = [
  parseAbiItem('event PairCreated(address indexed token0, address indexed token1, address pair, uint256)'),
  parseAbiItem(
    'event PoolCreated(address indexed token0, address indexed token1, uint24 indexed fee, int24 tickSpacing, address pool)',
  ),
  parseAbiItem(
    'event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)',
  ),
]
const MONEY = [
  '0x0000000000000000000000000000000000000000',
  '0x4200000000000000000000000000000000000006',
  ...DOLLARS.map((dollar) => dollar.address),
] as const

/** The tokens that got a pool in these blocks, on any exchange, with the block of their newest pool. */
export async function readNewPools(
  logs: PublicClient,
  from: bigint,
  to: bigint,
  wellKnown: Address[],
): Promise<Map<Address, number>> {
  const skip = new Set([...MONEY, ...wellKnown].map((token) => getAddress(token))),
    found = new Map<Address, number>(),
    work: Promise<void>[] = []
  for (let start = from; start <= to; start += RANGE) {
    const end = start + RANGE - 1n
    for (const event of NEW_POOL)
      work.push(
        logs
          .getLogs({ event, strict: true, fromBlock: start, toBlock: end < to ? end : to })
          .then((pools) => {
            for (const { args, blockNumber } of pools)
              for (const side of sidesOf(args as Sides)) {
                const token = side && getAddress(side)
                if (token && !skip.has(token))
                  found.set(token, Math.max(found.get(token) ?? 0, Number(blockNumber)))
              }
          }),
      )
  }
  await Promise.all(work)
  return found
}

/** Says whether the contract of a token already did something in the day before this block. */
export async function wasUsedBefore(logs: PublicClient, token: Address, block: bigint): Promise<boolean> {
  for (let end = block; end > block - DAY; end -= RANGE) {
    const [first] = await logs.getLogs({ address: token, fromBlock: end - RANGE + 1n, toBlock: end })
    if (first) return true
  }
  return false
}

type Sides = { token0?: Address; token1?: Address; currency0?: Address; currency1?: Address }
const sidesOf = ({ token0, token1, currency0, currency1 }: Sides) => [
  token0 ?? currency0,
  token1 ?? currency1,
]
