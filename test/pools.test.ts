import {
  createPublicClient,
  encodeAbiParameters,
  getAddress,
  http,
  keccak256,
  parseAbiParameters,
  zeroAddress,
  type Address,
  type PublicClient,
} from 'viem'
import { findPool } from '../src/bite/pools.ts'
import { checkSell, POOL_MANAGER, type Pool } from '../src/bite/trade.ts'
import { startChain, type Chain, type Pooled } from './anvil.ts'

let chain: Chain
let client: PublicClient
let made: Pooled
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl) })
  made = await chain.deployPooled('NormalToken')
})
afterAll(async () => {
  await chain?.stop()
})

const fakeFetch =
  (body: unknown): typeof fetch =>
  async () =>
    Response.json(body)
const failingFetch: typeof fetch = async () => {
  throw new TypeError('fetch failed')
}
const pairAt = (pairAddress: Address, money = 15_000) => ({
  chainId: 'ink',
  pairAddress,
  pairCreatedAt: Date.now(),
  baseToken: { address: made.token },
  quoteToken: { address: made.weth },
  priceUsd: '3000',
  priceNative: '2',
  liquidity: { usd: 1000, base: 100000, quote: money / 1500 },
})

/** One more pool for a token that already has one. */
const poolFor = (token: Address) =>
  chain.deploy(
    'MiniPair',
    token.toLowerCase() < made.weth.toLowerCase() ? [token, made.weth] : [made.weth, token],
  )

test('no pool', async () => {
  expect(await findPool(client, made.token, fakeFetch([]))).toEqual({ reason: 'no pool found' })
})
test('unknown pool type', async () => {
  expect(await findPool(client, made.token, fakeFetch([pairAt(made.weth)]))).toEqual({
    reason: 'it trades only in a kind of pool that we can not test yet',
  })
})
test('DexScreener is down', async () => {
  expect(await findPool(client, made.token, failingFetch)).toEqual({ reason: 'pool data unavailable' })
})
test('recognises a v2 pool', async () => {
  expect(await findPool(client, made.token, fakeFetch([pairAt(made.pair)]))).toMatchObject({
    pool: { kind: 'v2', address: made.pair },
  })
})
test('uses the largest recognised pool', async () => {
  const pairs = [pairAt(made.pair, 5), pairAt(made.weth, 9000)]
  expect(await findPool(client, made.token, fakeFetch(pairs))).toMatchObject({
    pool: { address: made.pair },
    skipped: 'it trades only in a kind of pool that we can not test yet',
  })
})
test('a small pool that fails does not lower confidence', async () => {
  const pairs = [pairAt(made.pair, 9000), pairAt(made.weth, 5)]
  expect(await findPool(client, made.token, fakeFetch(pairs))).not.toHaveProperty('skipped')
})
test('ignores a pool of another token', async () => {
  const other = { ...pairAt(made.pair), baseToken: { address: made.weth } }
  expect(await findPool(client, made.token, fakeFetch([other]))).toEqual({ reason: 'no pool found' })
})
test('recognises a v3 pool', async () => {
  const v3 = await chain.deployPooledV3('NormalToken', '100000')
  const pair = { ...pairAt(v3.pair), baseToken: { address: v3.token }, quoteToken: { address: v3.weth } }
  expect(await findPool(client, v3.token, fakeFetch([pair]))).toMatchObject({
    pool: { kind: 'v3', fee: 3000, usd: 15_000 },
  })
})

test('recognises a pool of Aerodrome or Velodrome, which has the same swap as Uniswap v3', async () => {
  const cl = await chain.deployPooledV3('NormalToken', '100000', 'MiniPoolSlipstream')
  const pair = { ...pairAt(cl.pair), baseToken: { address: cl.token }, quoteToken: { address: cl.weth } }
  const found = await findPool(client, cl.token, fakeFetch([pair]))
  expect(found).toMatchObject({ pool: { kind: 'v3', fee: 3000 } })
  expect(await checkSell(client, (found as { pool: Pool }).pool)).toMatchObject({ status: 'clear' })
})
test('a pair for tokens of equal value is not tested with the wrong price formula', async () => {
  const stable = await chain.deploy(
    'MiniStablePair',
    made.token.toLowerCase() < made.weth.toLowerCase() ? [made.token, made.weth] : [made.weth, made.token],
  )
  expect(await findPool(client, made.token, fakeFetch([pairAt(stable)]))).toEqual({
    reason: 'it trades only in a kind of pool that we can not test yet',
  })
})

// Found on Ink on December 28, 2026: a token listed with $33,576, of which about $0.02 was real money.
test('a pool is as large as the real money in it, not as its own token claims', async () => {
  const second = await poolFor(made.token)
  const inflated = { ...pairAt(second, 1), liquidity: { usd: 9_000_000, base: 9e12, quote: 0.001 } }
  expect(await findPool(client, made.token, fakeFetch([inflated, pairAt(made.pair)]))).toMatchObject({
    pool: { address: made.pair },
  })
})
test('the real money of a pool is read from the chain, not from the list', async () => {
  expect(await findPool(client, made.token, fakeFetch([pairAt(made.pair, 9_000_000)]))).toMatchObject({
    pool: { usd: 15_000 },
  })
})
test('a token that we do not know is not counted as money', async () => {
  const own = { ...pairAt(made.pair, 9_000_000), quoteToken: { address: chain.deployer } }
  const found = await findPool(client, made.token, fakeFetch([own, pairAt(made.pair)]))
  expect(found).toMatchObject({ pool: { quote: made.weth }, untested: 1 })
})
test('every pool with real money is found, up to three, and the rest is counted', async () => {
  const more = [await poolFor(made.token), await poolFor(made.token), await poolFor(made.token)]
  const pairs = [
    pairAt(made.pair, 20_000),
    pairAt(more[0]!, 19_000),
    pairAt(more[1]!, 18_000),
    pairAt(more[2]!, 17_000),
    pairAt(made.weth, 10),
  ]
  const found = await findPool(client, made.token, fakeFetch(pairs))
  expect(found).toMatchObject({
    pool: { address: made.pair },
    others: [{ address: more[0] }, { address: more[1] }],
    untested: 1,
  })
})
test('a pool from the last minutes is found, although nodes refuse blocks that do not exist yet', async () => {
  const head = 100_000n,
    made = head - 200n,
    token = getAddress('0x5b2b5ff510b7a72acb8ecddb5037d9fcbb0dde08'),
    key = { currency0: zeroAddress, currency1: token, fee: 0, tickSpacing: 60, hooks: zeroAddress },
    id = keccak256(
      encodeAbiParameters(parseAbiParameters('address, address, uint24, int24, address'), [
        key.currency0,
        key.currency1,
        key.fee,
        key.tickSpacing,
        key.hooks,
      ]),
    )
  const node = {
    getBlock: async ({ blockNumber = head } = {}) => ({
      number: blockNumber,
      timestamp: 1_000_000n + blockNumber,
    }),
  } as unknown as PublicClient
  const old = {
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint | 'latest' }) => {
      if (toBlock !== 'latest' && toBlock > head)
        throw new Error('block range extends beyond current head block')
      return fromBlock <= made ? [{ address: POOL_MANAGER, args: key, blockNumber: made }] : []
    },
  } as unknown as PublicClient
  const found = await findPool(
    node,
    token,
    fakeFetch([
      {
        dexId: 'uniswap',
        labels: ['v4'],
        pairAddress: id,
        pairCreatedAt: Number(1_000_000n + made) * 1000,
        baseToken: { address: token },
        quoteToken: { address: zeroAddress },
        priceUsd: '0.000008',
        priceNative: '0.000000005',
        liquidity: { usd: 7000, base: 1, quote: 0.9 },
      },
    ]),
    old,
  )
  expect(found).toMatchObject({ pool: { kind: 'v4', createdBlock: made } })
})
