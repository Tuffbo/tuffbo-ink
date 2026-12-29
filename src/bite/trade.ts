import {
  decodeAbiParameters,
  encodeFunctionData,
  hexToBigInt,
  isAddressEqual,
  maxUint256,
  pad,
  parseAbi,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import tasterArtifact from '../../contracts/out/Taster.sol/Taster.json' with { type: 'json' }
import {
  gasMoney,
  LONGEST_REAL_WAIT,
  randomAddress,
  simulate,
  type CallResult,
  type Override,
  type SimCall,
} from './simulate.ts'
import type { Finding } from './types.ts'

export type PoolKey = {
  currency0: Address
  currency1: Address
  fee: number
  tickSpacing: number
  hooks: Address
}
/** A zero `quote` address is ETH. */
/** `usd` is the value of the money that sellers can get. It is missing if the pool pays with a token that we do not know. */
export type Pool = { token: Address; quote: Address; quoteReserve: bigint; usd?: number } & (
  | { kind: 'v2'; address: Address }
  /** Aerodrome and Velodrome have the same swap. */
  | { kind: 'v3'; address: Address; fee: number }
  | { kind: 'v4'; manager: Address; key: PoolKey; createdBlock?: bigint }
)

/**
 * One simulated purchase. `holder` is an ordinary account that owns the tokens and sends the
 * transactions. `router` runs the Taster code, which exists only inside the simulation.
 */
export type Bite = { router: Address; holder: Address; spend: bigint; feeBps: number }

export const POOL_MANAGER: Address = '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32'
/** Calamari is another exchange on Ink. Its manager has the functions and events of Uniswap v4, but other code. */
export const CALAMARI_MANAGER: Address = '0x6E4723A612831AfB9f5B2a5aE22723c37aAB9560'

/** Hookit takes up to about 10% in each direction, so an honest round trip stays well below this. */
export const MAX_LOSS_BPS = 4_000
const V2_FEES_BPS = [30, 100]
export const SMALL = 1_000n
/** Tried from large to small, because honest tokens often limit the size of one purchase. */
export const LARGE = [100n, 200n, 500n]
/** Below this, the pool is so empty that holders can not get real money out. */
export const MIN_POOL_USD = 250
/** Honest tokens stop bots with short waits. A longer wait is reported, but does not count as clean. */
const WAITS = [
  { seconds: LONGEST_REAL_WAIT, label: '4 minutes', fine: true },
  { seconds: 86_400, label: '24 hours', fine: false },
]

const tasterAbi = tasterArtifact.abi as Abi
const helpers = parseAbi([
  'function transfer(address,uint256) returns (bool)',
  'function approve(address,uint256) returns (bool)',
  'function sync()',
  'function balanceOf(address) view returns (uint256)',
])

/** A part of the pool, less up to 10%, so that the size is not predictable. */
export const partOf = (pool: Pool, divisor: bigint): bigint =>
  (pool.quoteReserve * (1000n - BigInt(crypto.getRandomValues(new Uint8Array(1))[0]! % 100))) /
  (divisor * 1000n)

function newBite(pool: Pool, divisor: bigint, feeBps: number, router: Address = randomAddress()): Bite {
  return { router, holder: randomAddress(), feeBps, spend: partOf(pool, divisor) }
}

const approve = (token: Address, bite: Bite): SimCall => ({
  from: bite.holder,
  to: token,
  data: encodeFunctionData({ abi: helpers, functionName: 'approve', args: [bite.router, maxUint256] }),
})

function tradeCall(pool: Pool, side: 'buy' | 'sell', bite: Bite, selling = maxUint256): SimCall {
  const [tokenIn, tokenOut] = side === 'buy' ? [pool.quote, pool.token] : [pool.token, pool.quote]
  const amount = side === 'buy' ? bite.spend : selling
  const call = (functionName: string, args: unknown[]): SimCall => ({
    from: bite.holder,
    to: bite.router,
    data: encodeFunctionData({ abi: tasterAbi, functionName, args }),
    ...(isAddressEqual(tokenIn, zeroAddress) && { value: bite.spend }),
  })

  if (pool.kind === 'v2')
    return call('swapV2', [pool.address, tokenIn, tokenOut, amount, BigInt(bite.feeBps)])
  if (pool.kind === 'v3') return call('swapV3', [pool.address, tokenIn, tokenOut, amount])
  // Hookit reads the user's address from the first 32 bytes of the hook data.
  return call('swapV4', [
    pool.manager,
    pool.key,
    isAddressEqual(pool.key.currency0, tokenIn),
    amount,
    pad(bite.holder),
  ])
}

/** The last call is the purchase. */
export function buildBuyCalls(pool: Pool, bite: Bite): { stateOverrides: Override[]; calls: SimCall[] } {
  const isEth = isAddressEqual(pool.quote, zeroAddress)
  const calls: SimCall[] = []
  if (!isEth) {
    // The pool itself pays, because it certainly holds the quote token.
    const payer = pool.kind === 'v4' ? pool.manager : pool.address
    calls.push({
      from: payer,
      to: pool.quote,
      data: encodeFunctionData({ abi: helpers, functionName: 'transfer', args: [bite.holder, bite.spend] }),
    })
    calls.push(approve(pool.quote, bite))
  }
  if (pool.kind === 'v2')
    calls.push({
      from: bite.holder,
      to: pool.address,
      data: encodeFunctionData({ abi: helpers, functionName: 'sync' }),
    })
  calls.push(tradeCall(pool, 'buy', bite))
  return {
    stateOverrides: [
      { address: bite.router, code: tasterArtifact.deployedBytecode.object as Hex },
      { address: bite.holder, balance: gasMoney() + (isEth ? bite.spend : 0n) },
    ],
    calls,
  }
}

const swapResult = (data: Hex) =>
  decodeAbiParameters(
    [
      { name: 'received', type: 'uint256' },
      { name: 'paid', type: 'uint256' },
    ],
    data,
  )
/** True when a swap used clearly less than was offered. */
const isPartial = (paid: bigint, wanted: bigint) => paid < (wanted * 99n) / 100n

export type Tasted = { bite: Bite; bought: bigint; paid: bigint; after: CallResult[] } | { buyError: string }

/** Buys, then runs `next` in a later block. Some hooks allow one swap per sender per block. */
export async function buyThen(
  client: PublicClient,
  pool: Pool,
  next: (bite: Bite) => SimCall[],
  divisor = SMALL,
  waitSeconds = 0,
  router?: Address,
): Promise<Tasted> {
  let buyError = 'pool is empty'
  for (const feeBps of pool.kind === 'v2' ? V2_FEES_BPS : [0]) {
    const bite = newBite(pool, divisor, feeBps, router)
    if (bite.spend === 0n) return { buyError }
    const { stateOverrides, calls } = buildBuyCalls(pool, bite)
    const [buy, after] = await simulate(client, stateOverrides, [calls, next(bite)], waitSeconds)
    const failed = buy!.find((r) => !r.ok)
    const last = buy!.at(-1)!
    if (!failed && last.ok) {
      const [bought, paid] = swapResult(last.data)
      if (isPartial(paid, bite.spend)) return { buyError: 'the pool has too few tokens for this size' }
      return { bite, bought, paid, after: after! }
    }
    buyError = failed && !failed.ok ? failed.reason : 'unknown'
  }
  return { buyError }
}

type Wait = (typeof WAITS)[number]
type RoundTrip =
  { buyError: string } | { shortSale: string } | { sellError: string } | { lossBps: number; wait?: Wait }
type LargeTrip = { trip: RoundTrip; refused?: string }

async function tryRoundTrip(
  client: PublicClient,
  pool: Pool,
  divisor: bigint,
  waitSeconds: number,
  router?: Address,
): Promise<RoundTrip> {
  const tasted = await buyThen(
    client,
    pool,
    (bite) => [
      {
        from: bite.holder,
        to: pool.token,
        data: encodeFunctionData({ abi: helpers, functionName: 'balanceOf', args: [bite.holder] }),
      },
      approve(pool.token, bite),
      tradeCall(pool, 'sell', bite),
    ],
    divisor,
    waitSeconds,
    router,
  )
  if ('buyError' in tasted) return tasted
  const failed = tasted.after.find((r) => !r.ok)
  if (failed && !failed.ok) return { sellError: failed.reason }
  const [holding, , sale] = tasted.after as { data: Hex }[]
  const [received, sold] = swapResult(sale!.data)
  const held = holding!.data === '0x' ? 0n : hexToBigInt(holding!.data)
  // If the token took a part of the balance, the missing part counts as a loss below. A v2 pool always
  // takes everything. Any other pool just sold these tokens, so it has room to take them back.
  if (pool.kind !== 'v2' && isPartial(sold, tasted.bought) && !isPartial(held, tasted.bought)) {
    return { shortSale: 'the pool did not take the whole sale' }
  }
  return { lossBps: Number(((tasted.paid - received) * 10_000n) / tasted.paid) }
}

/** One trade, but sold through the contract at `router`, for tokens that treat contracts differently. */
export const sellThrough = (
  client: PublicClient,
  pool: Pool,
  router: Address,
  divisor: bigint,
  waitSeconds: number,
): Promise<RoundTrip> => tryRoundTrip(client, pool, divisor, waitSeconds, router)

async function roundTrip(client: PublicClient, pool: Pool, divisor: bigint): Promise<RoundTrip> {
  const first = await tryRoundTrip(client, pool, divisor, 0)
  if (!('sellError' in first)) return first
  for (const wait of WAITS) {
    // The refused sale is already proven. A node that can not simulate the wait must not hide it.
    const later = await tryRoundTrip(client, pool, divisor, wait.seconds).catch(() => null)
    if (later && 'lossBps' in later) return { ...later, wait }
  }
  return first
}

async function largestRoundTrip(client: PublicClient, pool: Pool): Promise<LargeTrip> {
  let refused: string | undefined
  for (const divisor of LARGE) {
    const trip = await roundTrip(client, pool, divisor)
    if (!('buyError' in trip)) return { trip, ...(refused !== undefined && { refused }) }
    refused = trip.buyError
  }
  return { trip: { buyError: refused! } }
}

const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`

const DYNAMIC_FEE = 0x800000
const HIGH_POOL_FEE = 10

/** The fixed fee of the pool in percent. Zero if the pool has no fixed fee. */
export function poolFeePercent(pool: Pool): number {
  const fee =
    pool.kind === 'v3' ? pool.fee : pool.kind === 'v4' && pool.key.fee !== DYNAMIC_FEE ? pool.key.fee : 0
  return fee / 10_000
}

export function lossEvidence(pool: Pool, lossBps: number): string {
  const fee = poolFeePercent(pool)
  const cause = fee >= HIGH_POOL_FEE ? `the pool itself keeps ${fee}% of every trade, so ` : ''
  return `${cause}buying and selling back loses ${percent(lossBps)}`
}

/**
 * Some traps let chosen wallets sell, so the public record is full of normal sales. True if at
 * least one of these holders gets a normal price for tokens that a new buyer can not sell.
 */
export async function holdersCanSell(client: PublicClient, pool: Pool, holders: Address[]): Promise<boolean> {
  const tasted = await buyThen(client, pool, (bite) => [approve(pool.token, bite)])
  if ('buyError' in tasted) return false
  const canSell = await Promise.all(
    holders.map(async (holder) => {
      try {
        const balance = await client.readContract({
          address: pool.token,
          abi: helpers,
          functionName: 'balanceOf',
          args: [holder],
        })
        const amount = balance < tasted.bought ? balance : tasted.bought
        if (amount * 10n < tasted.bought) return false
        const bite = { ...tasted.bite, holder }
        const overrides = [
          { address: bite.router, code: tasterArtifact.deployedBytecode.object as Hex },
          { address: holder, balance: gasMoney() },
        ]
        const [answers] = await simulate(client, overrides, [
          [approve(pool.token, bite), tradeCall(pool, 'sell', bite, amount)],
        ])
        const sale = answers![1]
        if (!sale?.ok) return false
        const normal = (tasted.paid * amount) / tasted.bought
        return swapResult(sale.data)[0] * 10_000n >= normal * BigInt(10_000 - MAX_LOSS_BPS)
      } catch {
        return false
      }
    }),
  )
  return canSell.includes(true)
}

/** Tries a small and a larger trade, because a trap can let only small trades out. */
export async function checkSell(
  client: PublicClient,
  pool: Pool,
): Promise<Finding & { lossBps?: number; waitSeconds?: number }> {
  const finding = (status: Finding['status'], evidence: string) => ({
    check: 'sell' as const,
    status,
    evidence,
  })
  if (pool.quoteReserve === 0n)
    return finding('unknown', 'the pool lists no money, so there may be nothing to sell into')
  const [small, { trip: large, refused }] = await Promise.all([
    roundTrip(client, pool, SMALL),
    largestRoundTrip(client, pool),
  ])

  const nearlyEmpty =
    pool.usd !== undefined &&
    pool.usd < MIN_POOL_USD &&
    finding(
      'unknown',
      `the pool is nearly empty, about $${Math.round(pool.usd)}, so a sale brings almost nothing`,
    )
  if ('buyError' in small) return nearlyEmpty || finding('unknown', `simulated buy failed: ${small.buyError}`)
  if ('sellError' in small) return finding('danger', `bought, but selling failed: ${small.sellError}`)
  if ('sellError' in large)
    return finding('danger', `a small amount sells, but a larger amount fails: ${large.sellError}`)
  if ('shortSale' in small) return finding('unknown', small.shortSale)
  if ('shortSale' in large)
    return finding('unknown', `a small amount sells, but for a larger amount ${large.shortSale}`)
  const lossBps = 'buyError' in large ? small.lossBps : Math.max(small.lossBps, large.lossBps)
  if (lossBps > MAX_LOSS_BPS) return { ...finding('danger', lossEvidence(pool, lossBps)), lossBps }
  if ('buyError' in large)
    return finding('unknown', `only a very small trade could be tested: ${large.buyError}`)
  if (nearlyEmpty) return nearlyEmpty

  const wait = [small.wait, large.wait].find((w) => w && !w.fine) ?? small.wait ?? large.wait
  const notes = [
    `buying and selling back loses ${percent(lossBps)}`,
    ...(wait ? [`selling works only after waiting up to ${wait.label}`] : []),
    ...(refused === undefined ? [] : [`larger purchases fail: ${refused}`]),
  ]
  return {
    ...finding(wait && !wait.fine ? 'unknown' : 'clear', notes.join('; ')),
    lossBps,
    ...(wait && { waitSeconds: wait.seconds }),
  }
}
