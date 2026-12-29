import { bite } from '../src/bite/bite.ts'
import { checkRoute, judgeTrips, largestTrip, type Trip } from '../src/bite/route.ts'
import type { Pool } from '../src/bite/trade.ts'
import { startMarket, type Market } from './uniswap.ts'

let m: Market
beforeAll(async () => {
  m = await startMarket()
})
afterAll(async () => {
  await m?.stop()
})

const market =
  (pool: Pool & { kind: 'v2' }): typeof fetch =>
  async () =>
    Response.json([
      {
        chainId: 'ink',
        pairAddress: pool.address,
        pairCreatedAt: Date.now(),
        baseToken: { address: pool.token, symbol: 'A', name: 'A' },
        quoteToken: { address: pool.quote },
        priceUsd: '0.15',
        priceNative: '0.0001',
        liquidity: { usd: 1000, quote: 10 },
      },
    ])
const biteOne = async (name: string) => {
  const pool = await m.list(name)
  return bite(m.client, pool.token, { fetchFn: market(pool), logs: m.client })
}

test('a token that sells everywhere except on Uniswap is caught', async () => {
  const report = await biteOne('NoPermit2SellToken')
  expect(report.verdict).toBe('danger')
  expect(report.findings.find((f) => f.check === 'sell')!.evidence).toBe(
    'a direct sale works, but a sale on Uniswap fails: TRANSFER_FROM_FAILED',
  )
})
test.each(['NormalToken', 'Tax5Token'])('%s also sells on Uniswap', async (name) => {
  expect((await biteOne(name)).verdict).toBe('no-danger-found')
})
test('a token with a short wait is sold on Uniswap after the wait', async () => {
  expect((await biteOne('CooldownToken')).verdict).toBe('no-danger-found')
})
test('a pool against another token than ETH is tested through Permit2', async () => {
  const quote = await m.chain.deploy('NormalToken', ['Q', 'Q'])
  expect(await checkRoute(m.client, await m.list('NoPermit2SellToken', quote))).toEqual({
    status: 'danger',
    evidence: 'a direct sale works, but a sale on Uniswap fails: no selling',
  })
  expect(await checkRoute(m.client, await m.list('NormalToken', quote))).toBeNull()
  expect(await checkRoute(m.client, await m.list('CooldownToken', quote), 240)).toBeNull()
})
test('a purchase that fails on Uniswap leaves the sale untested', async () => {
  const pool = await m.list('NormalToken')
  // The router finds pools by itself, so it can not use a pool at another address.
  expect(await checkRoute(m.client, { ...pool, address: m.other })).toEqual({
    status: 'unknown',
    evidence: 'a sale on Uniswap could not be tested: this pool is not on Uniswap',
  })
})
test('a node failure is never a clean answer', async () => {
  const pool = await m.list('NormalToken')
  const broken = {
    ...m.client,
    request: async () => {
      throw new Error('connection lost')
    },
    getBlock: async () => {
      throw new Error('connection lost')
    },
  } as never
  await expect(checkRoute(broken, pool)).rejects.toThrow()
})
test('a token that lets only small sales pass on Uniswap is caught', async () => {
  const evidence = 'on Uniswap a small amount sells, but a larger amount fails: '
  expect(await checkRoute(m.client, await m.list('SmallPermit2SellOnlyToken'))).toEqual({
    status: 'danger',
    evidence: `${evidence}TRANSFER_FROM_FAILED`,
  })
  const quote = await m.chain.deploy('NormalToken', ['Q', 'Q'])
  expect(await checkRoute(m.client, await m.list('SmallPermit2SellOnlyToken', quote))).toEqual({
    status: 'danger',
    evidence: `${evidence}no selling`,
  })
})
test('a limit on the size of one purchase is not a trap', async () => {
  const pool = await m.list('MaxBuyToken')
  // Sizes follow the money in the pool. A fifth of it keeps the small test below the limit, and the largest above it.
  expect(await checkRoute(m.client, { ...pool, quoteReserve: pool.quoteReserve / 5n })).toBeNull()
})
test('when no larger purchase works, the larger sale is not called clean', async () => {
  const pool = await m.list('TinyBuyToken')
  expect(await checkRoute(m.client, { ...pool, quoteReserve: pool.quoteReserve / 5n })).toMatchObject({
    status: 'unknown',
    evidence: expect.stringContaining('only a very small sale on Uniswap could be tested'),
  })
})
/** Answers for the sizes from large to small. */
const answers = (...trips: Trip[]) => {
  const left = [...trips]
  return async () => left.shift()!
}
test('a smaller size is tried only when the purchase failed, so it can not hide a sale that went wrong', async () => {
  const fine = { lossBps: 60 }
  expect(await largestTrip(answers({ untested: 'max buy' }, fine))).toEqual(fine)
  expect(await largestTrip(answers({ short: 'the pool took only a part' }, fine))).toEqual({
    short: 'the pool took only a part',
  })
  expect(await largestTrip(answers({ refused: 'no selling' }, fine))).toEqual({ refused: 'no selling' })
})
test('a sale that brings only a part of the money is never clean', async () => {
  const pool = await m.list('NormalToken')
  const fine = { lossBps: 60 },
    short = { short: 'the pool took only a part' }
  expect(judgeTrips(pool, fine, short)).toEqual({
    status: 'unknown',
    evidence: 'on Uniswap a small amount sells, but for a larger amount the pool took only a part',
  })
  expect(judgeTrips(pool, short, fine)).toEqual({
    status: 'unknown',
    evidence: 'on Uniswap, the pool took only a part',
  })
  expect(judgeTrips(pool, fine, fine)).toBeNull()
})
