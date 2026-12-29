import { encodeAbiParameters, keccak256, pad, parseEther, toHex, type Address, type PublicClient } from 'viem'
import { bite } from '../src/bite/bite.ts'
import { checkDrain } from '../src/bite/drain.ts'
import { findPool } from '../src/bite/pools.ts'
import { CALAMARI_MANAGER, checkSell, POOL_MANAGER, type Pool } from '../src/bite/trade.ts'
import { tasteTrade } from '../src/trade/taste.ts'
import { startMarket, type Market } from './uniswap.ts'

let m: Market
beforeAll(async () => {
  m = await startMarket()
})
afterAll(async () => {
  await m?.stop()
})

const idOf = ({ key }: Pool & { kind: 'v4' }) =>
  keccak256(
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  )
async function open(kind: 'v4' | 'calamari', emptyBlocks = 0) {
  const pool = await m.shallow(kind, emptyBlocks)
  if (pool.kind !== 'v4') throw new Error('v4 expected')
  return pool
}
const market =
  (
    pool: Pool,
    pairAddress: string = pool.kind === 'v4' ? idOf(pool) : pool.address,
    dexId?: string,
  ): typeof fetch =>
  async () =>
    Response.json([
      {
        chainId: 'ink',
        dexId,
        pairAddress,
        pairCreatedAt: Date.now(),
        baseToken: { address: pool.token, symbol: 'A', name: 'A' },
        quoteToken: { address: pool.quote },
        priceUsd: '1500',
        priceNative: '1',
        liquidity: { usd: 1000, base: 0.3, quote: 0.3 },
      },
    ])

test('a Calamari pool is found, although the market data does not name its type', async () => {
  const pool = await open('calamari')
  expect(await findPool(m.client, pool.token, market(pool), m.client)).toMatchObject({
    pool: { kind: 'v4', manager: CALAMARI_MANAGER, key: pool.key },
  })
})
test('a Uniswap pool keeps its own manager', async () => {
  const pool = await open('v4')
  expect(await findPool(m.client, pool.token, market(pool), m.client)).toMatchObject({
    pool: { manager: POOL_MANAGER },
  })
})
test('a pool of an exchange that we do not know stays unsupported', async () => {
  const pool = await open('v4')
  expect(await findPool(m.client, pool.token, market(pool, `0x${'12'.repeat(32)}`), m.client)).toEqual({
    reason: 'it trades only in a kind of pool that we can not test yet',
  })
})
test('buying and selling is tested in the Calamari pool itself', async () => {
  expect(await checkSell(m.client, await open('calamari'))).toMatchObject({ status: 'clear' })
})
test('the report says that the code of Calamari was not checked', async () => {
  const [calamari, uniswap] = [await open('calamari'), await open('v4')]
  const run = (pool: Pool & { kind: 'v4' }) =>
    bite(m.client, pool.token, { fetchFn: market(pool), logs: m.client })
  expect((await run(calamari)).notChecked).toContain(
    'the code of Calamari, the exchange where this token trades',
  )
  expect((await run(uniswap)).notChecked ?? []).not.toContain(
    'the code of Calamari, the exchange where this token trades',
  )
})
test.each(['v2', 'v3'] as const)('a real Uniswap %s pool gets no note about its exchange', async (kind) => {
  const pool = kind === 'v2' ? await m.list('NormalToken') : await m.shallow('v3')
  if (pool.kind === 'v4') throw new Error('a pool with an address expected')
  const report = await bite(m.client, pool.token, { fetchFn: market(pool, pool.address), logs: m.client })
  expect(report.pool).toMatchObject({ kind })
  expect(report.notChecked).toEqual(['who can empty this pool: this can be read only for Uniswap v4'])
})
test('Tasted Trade refuses Calamari, because its router trades only on Uniswap', async () => {
  expect(
    await tasteTrade(m.client, { pool: await open('calamari'), side: 'buy', amount: parseEther('0.01') }),
  ).toEqual({ refused: 'this pool is not on Uniswap' })
})

const CONTRACT = {
  gap: 'a contract holds most of the money in the pool, and we do not know whether it can take it out',
}
test('who holds the money is read from the right manager', async () => {
  expect(await checkDrain(m.client, m.client, await open('calamari'))).toEqual(CONTRACT)
})
test('money that was added long after the pool opened is found', async () => {
  expect(await checkDrain(m.client, m.client, await open('v4', 700))).toEqual(CONTRACT)
})
test('money of unknown origin is a warning in a young pool and a gap in an old one', async () => {
  const pool = await open('v4', 30),
    blind = { getLogs: async () => [] } as unknown as PublicClient
  expect(await checkDrain(m.client, blind, pool)).toMatchObject({ check: 'drain', status: 'unknown' })
  expect(await checkDrain(m.client, blind, pool, 10n)).toEqual({
    gap: 'who holds most of the money in the pool, because it was added long after the pool opened',
  })
})

/** Anyone can open a pool with the same id at the other exchange, because the id contains only the key. */
const twice = (other: Address) =>
  ({
    getLogs: async (args: never) => {
      const logs = (await m.client.getLogs(args)) as unknown as { address: Address }[]
      return [...logs.map((log) => ({ ...log, address: other })), ...logs]
    },
  }) as unknown as PublicClient
test('a copy of the pool at another exchange does not replace the real one', async () => {
  const [calamari, uniswap] = [await open('calamari'), await open('v4')]
  expect(
    await findPool(
      m.client,
      calamari.token,
      market(calamari, idOf(calamari), 'calamari'),
      twice(POOL_MANAGER),
    ),
  ).toMatchObject({ pool: { manager: CALAMARI_MANAGER } })
  expect(
    await findPool(
      m.client,
      uniswap.token,
      market(uniswap, idOf(uniswap), 'uniswap'),
      twice(CALAMARI_MANAGER),
    ),
  ).toMatchObject({ pool: { manager: POOL_MANAGER } })
})
test('a pool that exists at both exchanges is not guessed', async () => {
  const pool = await open('calamari')
  expect(await findPool(m.client, pool.token, market(pool), twice(POOL_MANAGER))).toEqual({
    reason: 'pool data unavailable',
  })
})
/** Positions that were large once and are empty now. */
const decoys = (count: number) =>
  ({
    getLogs: async (args: { fromBlock: bigint }) => {
      const logs = (await m.client.getLogs(args as never)) as unknown as { args: object }[]
      return logs.length === 0
        ? []
        : [
            ...Array.from({ length: count }, (_, i) => ({
              args: { ...logs[0]!.args, liquidityDelta: 10n ** 24n, salt: pad(toHex(i + 1)) },
            })),
            ...logs,
          ]
    },
  }) as unknown as PublicClient
test('many empty positions do not hide the one that holds the money', async () => {
  expect(await checkDrain(m.client, decoys(60), await open('v4'))).toEqual(CONTRACT)
  expect(await checkDrain(m.client, decoys(1_200), await open('v4'))).toEqual(CONTRACT)
})
test('more positions than we can read stay a warning, also in an old pool', async () => {
  expect(await checkDrain(m.client, decoys(5_001), await open('v4', 30), 10n)).toMatchObject({
    status: 'unknown',
  })
})
test('a pool from the last minutes is read too, although nodes refuse blocks that do not exist yet', async () => {
  const strict = {
    ...m.client,
    getLogs: async (query: { toBlock?: unknown }) => {
      const head = await m.client.getBlockNumber({ cacheTime: 0 })
      if (typeof query.toBlock === 'bigint' && query.toBlock > head)
        throw new Error('block range extends beyond current head block')
      return m.client.getLogs(query as never)
    },
  }
  expect(await checkDrain(m.client, strict as never, await open('calamari'))).toEqual(CONTRACT)
})
