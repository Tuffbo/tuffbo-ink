import {
  concat,
  encodeAbiParameters,
  encodePacked,
  hexToBigInt,
  isAddressEqual,
  keccak256,
  parseAbi,
  parseAbiItem,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import type { Pool } from './trade.ts'
import type { Finding } from './types.ts'

/** `money` is the amount of the quote token (such as ETH) that the position would pay out now. */
export type Position = { owner: Address; holder: 'wallet' | 'contract' | 'nobody'; money: number }
/** A gap was not checked. It must be shown, because it is not a good sign either. */
type Drain = Finding | { gap: string }

const POSITION_MANAGER: Address = '0x1b35d13a2E2528f192637F14B05f0Dc0e7dEB566'
const MOST = 0.5
/** Launches add their money in the first blocks. */
const LAUNCH_WINDOW = 500n
/** Larger pools often get their money days later. About six days are searched, in steps that a node accepts. */
const SEARCHED = 500_000n,
  STEP = 10_000n,
  AT_ONCE = 5
/** Emptied positions cost an attacker little, so many are read. Owners are asked only for the largest that still hold money. */
const MAX_READ = 5_000,
  PER_CALL = 500,
  MAX_OWNERS = 25

const modify = parseAbiItem(
  'event ModifyLiquidity(bytes32 indexed id, address indexed sender, int24 tickLower, int24 tickUpper, int256 liquidityDelta, bytes32 salt)',
)
const abi = parseAbi([
  'function extsload(bytes32) view returns (bytes32)',
  'function extsload(bytes32[]) view returns (bytes32[])',
  'function ownerOf(uint256) view returns (address)',
])

const finding = (status: Finding['status'], evidence: string): Finding => ({
  check: 'drain',
  status,
  evidence,
})

const EMPTIED = finding(
  'danger',
  'the money was already taken out of the pool, so there is nothing to sell into',
)

const LATE = {
  gap: 'who holds most of the money in the pool, because it was added long after the pool opened',
}

/**
 * The quote tokens in a position. Liquidity alone misleads: a narrow range has much of it and little money.
 */
export function quoteIn(p: {
  liquidity: bigint
  tickLower: number
  tickUpper: number
  tick: number
  quoteIsFirst: boolean
}): number {
  const root = (tick: number) => 1.0001 ** (tick / 2)
  const [low, high] = [root(p.tickLower), root(p.tickUpper)]
  const price = Math.min(Math.max(root(p.tick), low), high)
  return Number(p.liquidity) * (p.quoteIsFirst ? 1 / price - 1 / high : price - low)
}

/**
 * Judges who can take the money out. `listed` is the size of the pool according to the market data.
 * `old` means that the pool is older than the part of its history that was read.
 */
export function judgeDrain(
  listed: number,
  positions: Position[],
  { complete = true, old = false } = {},
): Drain {
  const sum = (some: Position[]) => some.reduce((total, p) => total + p.money, 0)
  const total = Math.max(listed, sum(positions))
  const share = (some: Position[]) => (total > 0 ? sum(some) / total : 0)
  const heldBy = (holder: Position['holder']) => positions.filter((p) => p.holder === holder)

  const wallets = Object.values(Object.groupBy(heldBy('wallet'), (p) => p.owner.toLowerCase()))
  const largest = Math.max(0, ...wallets.map((own) => share(own!)))
  if (largest >= MOST)
    return finding(
      'danger',
      `one wallet can take out ${Math.floor(largest * 100)}% of the money in the pool at any time`,
    )
  if (complete && share(heldBy('nobody')) >= MOST)
    return finding('clear', 'nobody can take out most of the money in the pool')
  if (complete && share([...heldBy('nobody'), ...heldBy('contract')]) >= MOST) {
    return {
      gap: 'a contract holds most of the money in the pool, and we do not know whether it can take it out',
    }
  }
  // Money that we saw, split over several wallets, stays a warning. Only money that we did not see is a gap.
  if (old && complete && share(positions) < MOST) return LATE
  return finding('unknown', 'we could not see who holds most of the money in the pool')
}

const low128 = (word: Hex) => hexToBigInt(word) & ((1n << 128n) - 1n)
const POOLS_SLOT = 6n
const LIQUIDITY_OFFSET = 3n
const POSITIONS_OFFSET = 6n
const word = (n: bigint) => toHex(n, { size: 32 })
const isNobody = (address: Address) => /^0x0{36}(?:0000|dead)$/i.test(address)

async function holderOf(client: PublicClient, address: Address): Promise<Position['holder']> {
  if (isNobody(address)) return 'nobody'
  const code = await client.getCode({ address })
  // A wallet that delegates with EIP-7702 has code, but its key still controls it.
  return !code || code === '0x' || code.startsWith('0xef0100') ? 'wallet' : 'contract'
}

/** Reads who added the money of a v4 pool and what they still hold. `logs` can read old events. */
export async function checkDrain(
  client: PublicClient,
  logs: PublicClient,
  pool: Pool,
  searched = SEARCHED,
): Promise<Drain> {
  if (pool.kind !== 'v4' || pool.createdBlock === undefined)
    return { gap: 'who can empty this pool: this can be read only for Uniswap v4' }
  const { currency0, currency1, fee, tickSpacing, hooks } = pool.key
  const id = keccak256(
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
      [currency0, currency1, fee, tickSpacing, hooks],
    ),
  )
  const load = (slot: bigint) =>
    client.readContract({ address: pool.manager, abi, functionName: 'extsload', args: [word(slot)] })
  const state = hexToBigInt(keccak256(concat([id, word(POOLS_SLOT)])))
  const created = pool.createdBlock
  const now = await client.getBlockNumber({ cacheTime: 0 })
  // Nodes refuse a block that does not exist yet, which is where the first window of a new pool would end.
  const changes = (fromBlock: bigint, end: bigint) =>
    logs.getLogs({
      address: pool.manager,
      event: modify,
      args: { id },
      strict: true,
      fromBlock,
      toBlock: end < now ? end : 'latest',
    })
  const [slot0, liquidity, events] = await Promise.all([
    load(state),
    load(state + LIQUIDITY_OFFSET),
    changes(created, created + LAUNCH_WINDOW),
  ])
  const tick = Number(BigInt.asIntN(24, hexToBigInt(slot0) >> 160n))
  const quoteIsFirst = isAddressEqual(currency0, pool.quote)
  const worth = (args: { liquidity: bigint; tickLower: number; tickUpper: number }) =>
    quoteIn({ ...args, tick, quoteIsFirst })

  const judge = async (old: boolean): Promise<Drain> => {
    const added = new Map<Hex, (typeof events)[number]['args']>()
    for (const { args } of events) {
      if (args.liquidityDelta > 0n) {
        added.set(
          keccak256(
            encodePacked(
              ['address', 'int24', 'int24', 'bytes32'],
              [args.sender, args.tickLower, args.tickUpper, args.salt],
            ),
          ),
          args,
        )
      }
    }
    const read = [...added].slice(0, MAX_READ)
    const slots = read.map(([key]) => keccak256(concat([key, word(state + POSITIONS_OFFSET)])))
    const left = (
      await Promise.all(
        Array.from({ length: Math.ceil(slots.length / PER_CALL) }, (_, i) =>
          client.readContract({
            address: pool.manager,
            abi,
            functionName: 'extsload',
            args: [slots.slice(i * PER_CALL, (i + 1) * PER_CALL)],
          }),
        ),
      )
    ).flat()
    const open = read
      .map(([, args], i) => ({ ...args, liquidity: low128(left[i]!) }))
      .filter((p) => p.liquidity > 0n)
      .sort((a, b) => worth(b) - worth(a))
    if (read.length > 0 && open.length === 0 && low128(liquidity) === 0n && pool.quoteReserve === 0n)
      return EMPTIED

    const positions = await Promise.all(
      open.slice(0, MAX_OWNERS).map(async (args): Promise<Position> => {
        const owner = isAddressEqual(args.sender, POSITION_MANAGER)
          ? await client.readContract({
              address: POSITION_MANAGER,
              abi,
              functionName: 'ownerOf',
              args: [hexToBigInt(args.salt)],
            })
          : args.sender
        return { owner, holder: await holderOf(client, owner), money: worth(args) }
      }),
    )
    return judgeDrain(Number(pool.quoteReserve), positions, {
      complete: added.size <= MAX_READ && open.length <= MAX_OWNERS,
      old,
    })
  }

  const first = await judge(false)
  if ('gap' in first || first.status !== 'unknown') return first
  const starts: bigint[] = []
  const last = created + searched < now ? created + searched : now
  for (let block = created + LAUNCH_WINDOW + 1n; block <= last; block += STEP) starts.push(block)
  for (let i = 0; i < starts.length; i += AT_ONCE) {
    const found = await Promise.all(
      starts
        .slice(i, i + AT_ONCE)
        .map((block) => changes(block, block + STEP - 1n < last ? block + STEP - 1n : last)),
    )
    events.push(...found.flat())
  }
  return judge(last < now)
}
