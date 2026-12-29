import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getAddress, pad, toHex, type Address, type PublicClient } from 'viem'
import { OUR_TOKEN } from '../src/ourToken.ts'
import { openShortlist, type Tested } from '../src/shortlist/list.ts'
import { readMarket, type Market } from '../src/shortlist/market.ts'
import { readNewPools, wasUsedBefore } from '../src/shortlist/newPools.ts'

const MINUTE = 60_000,
  HOUR = 60 * MINUTE
const id = (n: number) => getAddress(pad(toHex(n + 0xabc000), { size: 20 }))
const [A, B, C] = [id(1), id(2), id(3)]
const PASS: Tested = { verdict: 'no-danger-found', dangers: [], usd: 5_000 }
const TRAP: Tested = { verdict: 'danger', dangers: ['sell', 'drain'], usd: 5_000 }

function open(folder = mkdtempSync('.scratch/tmp-list-')) {
  let time = 1_800_000_000_000,
    born: Address[] = []
  const market = new Map<Address, Partial<Market>>(),
    results = new Map<Address, Tested | Tested[]>(),
    asked: Address[] = [],
    told: string[][] = [],
    old = new Set<Address>(),
    robbers = new Set<Address>()
  const list = openShortlist({
    folder,
    now: () => time,
    confirmMs: 0,
    newTokens: async () => born.splice(0).map((token) => ({ token, at: time })),
    market: async (tokens) =>
      new Map(
        tokens.flatMap((t) =>
          market.has(t)
            ? [[t, { name: 'ABC', shown: 9_000, usd: 5_000, volume: 100, made: time, ...market.get(t) }]]
            : [],
        ),
      ),
    test: async (token) => {
      asked.push(token)
      const next = results.get(token)
      const now = Array.isArray(next) ? (next.length > 1 ? next.shift() : next[0]) : next
      if (!now) throw new Error('no answer')
      return now
    },
    isOld: async (token) => old.has(token),
    isRobber: (token) => robbers.has(token),
    onPass: (tokens) => told.push(tokens.map(({ token }) => token)),
  })
  return {
    list,
    market,
    results,
    asked,
    told,
    old,
    robbers,
    folder,
    bear: (...tokens: Address[]) => (born = tokens),
    wait: (ms: number) => (time += ms),
  }
}
const names = (entries: { token: Address }[]) => entries.map(({ token }) => token)

test('holders see a token that passed at once, and everybody else sees it an hour later', async () => {
  const { list, market, results, told, bear, wait } = open()
  await list.round()
  bear(A)
  market.set(A, {})
  results.set(A, PASS)
  await list.round()
  expect(names(list.view(true).list)).toEqual([A])
  expect(list.view(false)).toMatchObject({ list: [], early: 1 })
  expect(told).toEqual([[A]])
  wait(HOUR)
  await list.round()
  expect(names(list.view(false).list)).toEqual([A])
  expect(list.view(false).early).toBe(0)
  // One ping for each token.
  expect(told).toEqual([[A]])
})

test('counts what launched, what looks funded, what has money, and what passed', async () => {
  const { list, market, results, asked, bear } = open()
  bear(A, B, C, id(4), id(5))
  market.set(A, {}).set(B, { shown: 4_000, usd: 0.001 }).set(C, { shown: 20, usd: 10 }).set(id(4), {})
  results.set(A, PASS).set(id(4), TRAP)
  await list.round()
  expect(list.view(false).counts).toEqual({ launched: 5, shown: 3, funded: 2, passed: 1 })
  // Tokens without money are not worth a test.
  expect(new Set(asked)).toEqual(new Set([A, id(4)]))
})

test('a trap is shown to everybody at once, but only after two tests agree', async () => {
  const { list, market, results, bear, wait } = open()
  bear(A, B)
  market.set(A, { volume: 700_000 }).set(B, {})
  results.set(A, TRAP).set(B, [{ ...TRAP, dangers: ['sell'] }, PASS])
  await list.round()
  const { traps, list: seen } = list.view(false)
  expect(traps).toMatchObject([{ token: A, dangers: ['sell', 'drain'], volume: 700_000 }])
  expect(seen).toEqual([])
  wait(11 * MINUTE)
  await list.round()
  expect(names(list.view(true).list)).toEqual([B])
})

test('a token leaves the list when it turns bad or when its money leaves', async () => {
  const { list, market, results, bear, wait } = open()
  bear(A, B)
  market.set(A, {}).set(B, {})
  results.set(A, PASS).set(B, PASS)
  await list.round()
  results.set(A, TRAP)
  market.set(B, { usd: 40 })
  wait(11 * MINUTE)
  await list.round()
  const view = list.view(false)
  expect(view.list).toEqual([])
  // People may have bought it, so nobody waits an hour for this.
  expect(view.traps).toMatchObject([{ token: A, wasListed: true }])
  expect(view.dry).toMatchObject([{ token: B, usd: 40 }])
  expect(view.counts.passed).toBe(0)
})

test('a check without an answer changes nothing, and a day later the token is gone', async () => {
  const { list, market, results, bear, wait } = open()
  bear(A)
  market.set(A, {})
  results.set(A, PASS)
  await list.round()
  results.delete(A)
  wait(11 * MINUTE)
  await list.round()
  expect(names(list.view(true).list)).toEqual([A])
  results.set(A, { verdict: 'cannot-check', dangers: [] })
  wait(11 * MINUTE)
  await list.round()
  expect(names(list.view(true).list)).toEqual([A])
  wait(24 * HOUR)
  await list.round()
  expect(list.view(true)).toMatchObject({ list: [], counts: { launched: 0, passed: 0 } })
})

test('our own token and old tokens with a new pool stay off the list', async () => {
  const { list, market, results, asked, old, bear } = open()
  bear(OUR_TOKEN, A, B)
  old.add(B)
  market
    .set(B, {})
    .set(OUR_TOKEN, {})
    .set(A, { made: 1_800_000_000_000 - 30 * HOUR })
  results.set(OUR_TOKEN, PASS).set(A, PASS)
  await list.round()
  expect(asked).toEqual([])
  expect(list.view(true).counts.launched).toBe(0)
})

test('the first look at a full day pings nobody, and a restart remembers the list', async () => {
  const first = open()
  first.bear(A)
  first.market.set(A, {})
  first.results.set(A, PASS)
  await first.list.round()
  expect(first.told).toEqual([])
  const again = open(first.folder)
  expect(names(again.list.view(true).list)).toEqual([A])
  again.bear(A, B)
  again.market.set(A, {}).set(B, {})
  again.results.set(A, PASS).set(B, PASS)
  await again.list.round()
  expect(again.told).toEqual([[B]])
})

test('reads the real money in a pool, not the number that looks nice', async () => {
  const pair = (token: Address, quote: number, usd: number) => ({
    baseToken: { address: token, symbol: 'ABC' },
    quoteToken: { address: '0x4200000000000000000000000000000000000006' },
    priceUsd: '0.03',
    priceNative: '0.00001',
    liquidity: { usd, quote },
    volume: { h24: 7 },
    pairCreatedAt: 5,
  })
  const asked: string[] = []
  const fetchFn = (async (url: string) => {
    asked.push(url)
    return Response.json([pair(A, 0.000001, 3_958), pair(B, 2, 12_000), pair(B, 0.1, 600), { odd: true }])
  }) as unknown as typeof fetch
  const found = await readMarket([A, B, C], fetchFn)
  expect(found.get(A)).toMatchObject({ shown: 3_958, usd: expect.closeTo(0.003), name: 'ABC', made: 5 })
  expect(found.get(B)!.usd).toBeCloseTo(6_000)
  expect(found.has(C)).toBe(false)
  await readMarket(
    Array.from({ length: 61 }, (_, i) => id(i)),
    fetchFn,
  )
  expect(asked).toHaveLength(4)
})

test('a token that people used the day before is not new', async () => {
  const asked: { address: Address; fromBlock: bigint; toBlock: bigint }[] = [],
    client = {
      async getLogs(question: { address: Address; fromBlock: bigint; toBlock: bigint }) {
        asked.push(question)
        return question.address === A && question.fromBlock < 170_000n ? [{}] : []
      },
    } as unknown as PublicClient
  expect(await wasUsedBefore(client, A, 200_000n)).toBe(true)
  expect(await wasUsedBefore(client, B, 200_000n)).toBe(false)
  // A quiet token can do nothing for hours, so a whole day is read, but not more than needed.
  expect(asked.filter(({ address }) => address === A)).toHaveLength(4)
  const last = asked.at(-1)!
  expect(last.fromBlock).toBe(200_000n - 86_400n + 1n)
  expect(asked.every(({ fromBlock, toBlock }) => toBlock - fromBlock < 10_000n)).toBe(true)
})

test('one failed answer of the market does not lose the others', async () => {
  let n = 0
  const fetchFn = (async () => {
    if (n++ === 0) throw new Error('busy')
    return new Response('no', { status: 429 })
  }) as unknown as typeof fetch
  expect(
    await readMarket(
      Array.from({ length: 40 }, (_, i) => id(i)),
      fetchFn,
    ),
  ).toEqual(new Map())
})

test('finds the tokens of new pools of every kind, without the money they trade against', async () => {
  const WETH = '0x4200000000000000000000000000000000000006',
    ranges: [bigint, bigint][] = []
  const client = {
    async getLogs({
      event,
      fromBlock,
      toBlock,
    }: {
      event: { name: string }
      fromBlock: bigint
      toBlock: bigint
    }) {
      ranges.push([fromBlock, toBlock])
      if (fromBlock !== 1n) return []
      if (event.name === 'Initialize')
        return [{ blockNumber: 9n, args: { currency0: pad('0x', { size: 20 }), currency1: A } }]
      return event.name === 'PairCreated'
        ? [{ blockNumber: 5n, args: { token0: B, token1: WETH } }]
        : [{ blockNumber: 7n, args: { token0: WETH, token1: A } }]
    },
  } as unknown as PublicClient
  expect(await readNewPools(client, 1n, 12_000n, [])).toEqual(
    new Map([
      [A, 9],
      [B, 5],
    ]),
  )
  expect(ranges).toHaveLength(6)
  expect(ranges.every(([from, to]) => to - from < 10_000n)).toBe(true)
  expect([...(await readNewPools(client, 1n, 100n, [B])).keys()]).toEqual([A])
})

test('after a restart the last numbers stay until everything was read again', async () => {
  const first = open()
  first.bear(A)
  first.market.set(A, {})
  first.results.set(A, PASS)
  await first.list.round()
  const again = open(first.folder)
  expect(again.list.view(false)).toMatchObject({
    at: first.list.view(false).at,
    counts: { launched: 1, shown: 1, funded: 1, passed: 1 },
  })
  await again.list.round()
  expect(again.list.view(false).counts.launched).toBe(0)
})

test('a list that was handed over writes nothing and pings nobody', async () => {
  const { list, folder, market, results, told, bear } = open()
  await list.round()
  const before = readFileSync(join(folder, 'shortlist.json'), 'utf8')
  bear(A)
  market.set(A, {})
  results.set(A, PASS)
  const round = list.round()
  list.close()
  await round
  expect(told).toEqual([])
  expect(readFileSync(join(folder, 'shortlist.json'), 'utf8')).toBe(before)
})

test('a token that robbed somebody leaves the list at once, and no clean test brings it back', async () => {
  const { list, market, results, robbers, bear, wait } = open()
  await list.round()
  bear(A)
  market.set(A, {})
  results.set(A, PASS)
  await list.round()
  robbers.add(A)
  list.condemn(A)
  expect(list.view(true)).toMatchObject({ list: [], traps: [{ token: A, dangers: ['theft'] }] })
  wait(15 * 60_000)
  await list.round()
  expect(list.view(true)).toMatchObject({ list: [], traps: [{ token: A, dangers: ['theft'] }] })
})
