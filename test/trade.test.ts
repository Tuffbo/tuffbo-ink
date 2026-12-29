import { createPublicClient, http, zeroAddress, type PublicClient } from 'viem'
import { checkSell, holdersCanSell, lossEvidence, poolFeePercent, type Pool } from '../src/bite/trade.ts'
import { asV2Pool, asV3Pool, startChain, type Chain } from './anvil.ts'

let chain: Chain
let client: PublicClient
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl) })
})
afterAll(async () => {
  await chain?.stop()
})

const v2Pool = async (name: string) => asV2Pool(await chain.deployPooled(name))

test.each([
  ['NormalToken', 'clear'],
  ['Tax5Token', 'clear'],
  ['Tax90Token', 'danger'],
  ['NoSellToken', 'danger'],
  ['SmallSellOnlyToken', 'danger'],
  ['AvoidsKnownTesterToken', 'danger'],
  ['MaxBuyToken', 'clear'],
  ['MaxBuySmallSellToken', 'danger'],
  ['TinyBuyToken', 'unknown'],
  ['NoRouterSellToken', 'danger'],
  ['GasPriceTrapToken', 'danger'],
  ['CooldownToken', 'clear'],
  ['LongLockToken', 'unknown'],
  ['ShrinkingToken', 'danger'],
  ['TimeJumpTrapToken', 'unknown'],
])('%s gives %s', async (name, status) => {
  expect((await checkSell(client, await v2Pool(name))).status).toBe(status)
})
test('a normal token loses only the pool fee', async () => {
  const r = await checkSell(client, await v2Pool('NormalToken'))
  expect(r.lossBps).toBeGreaterThanOrEqual(55)
  expect(r.lossBps).toBeLessThan(120)
})
test('a failed purchase is not called dangerous', async () => {
  const pool = await v2Pool('NormalToken')
  if (pool.kind !== 'v2') throw new Error('v2 expected')
  expect((await checkSell(client, { ...pool, address: chain.deployer })).status).toBe('unknown')
})
test('the evidence names the purchase limit', async () => {
  expect((await checkSell(client, await v2Pool('MaxBuyToken'))).evidence).toContain(
    'larger purchases fail: max buy',
  )
})
test('the evidence names the wait before a sale', async () => {
  expect((await checkSell(client, await v2Pool('CooldownToken'))).evidence).toContain(
    'only after waiting up to 4 minutes',
  )
})
test.each([
  ['NormalToken', '100000', 'clear'],
  ['NoSellToken', '100000', 'danger'],
  // The pool can fill the small trade but only a part of the large ones.
  ['NormalToken', '300', 'clear'],
])('v3 pool: %s with %s tokens gives %s', async (name, tokens, status) => {
  const r = await checkSell(client, asV3Pool(await chain.deployPooledV3(name, tokens)))
  expect(r.status).toBe(status)
  if (status === 'clear') expect(r.lossBps).toBeLessThan(120)
})
test('a nearly empty pool is not cleared', async () => {
  const pool = await v2Pool('NormalToken')
  expect((await checkSell(client, { ...pool, usd: 12 })).status).toBe('unknown')
  expect((await checkSell(client, { ...pool, usd: 5000 })).status).toBe('clear')
})
test('a node failure during the wait test does not erase the finding', async () => {
  const flaky = createPublicClient({ transport: http(chain.rpcUrl) })
  const request = flaky.request as (args: { method: string; params?: any }) => Promise<unknown>
  flaky.request = (async (args: { method: string; params?: any }) => {
    if (args.method === 'eth_simulateV1' && args.params[0].blockStateCalls.length > 10)
      throw new Error('timeout')
    return request(args)
  }) as typeof flaky.request
  expect((await checkSell(flaky, await v2Pool('NoSellToken'))).status).toBe('danger')
})

// Found on Ink on December 28, 2026: a copy of SIPHON whose only pool charged 88% per trade.
test('a pool that keeps most of the money is named as the cause', async () => {
  const pool = asV3Pool(await chain.deployPooledV3('NormalToken', '100000'))
  if (pool.kind !== 'v3') throw new Error('v3 expected')
  expect(lossEvidence({ ...pool, fee: 880_000 }, 9858)).toBe(
    'the pool itself keeps 88% of every trade, so buying and selling back loses 98.58%',
  )
  expect(lossEvidence(pool, 9990)).toBe('buying and selling back loses 99.90%')
})
test('a dynamic v4 fee is not read as a fixed one', () => {
  const key = { currency0: zeroAddress, currency1: zeroAddress, tickSpacing: 60, hooks: zeroAddress }
  const v4 = (fee: number): Pool => ({
    kind: 'v4',
    manager: zeroAddress,
    token: zeroAddress,
    quote: zeroAddress,
    quoteReserve: 1n,
    key: { ...key, fee },
  })
  expect([v4(0x800000), v4(880_000), v4(100)].map(poolFeePercent)).toEqual([0, 88, 0.01])
})
test('a pool with almost no money is named as the reason, not the failed purchase', async () => {
  const pool = { ...(await v2Pool('NormalToken')), quoteReserve: 1n, usd: 0 }
  expect(await checkSell(client, pool)).toMatchObject({
    status: 'unknown',
    evidence: 'the pool is nearly empty, about $0, so a sale brings almost nothing',
  })
})
test('an emptied pool is explained', async () => {
  const pool = { ...(await v2Pool('NormalToken')), quoteReserve: 0n }
  expect(await checkSell(client, pool)).toMatchObject({
    status: 'unknown',
    evidence: 'the pool lists no money, so there may be nothing to sell into',
  })
})

test('it is noticed that wallets which already hold the token can still sell', async () => {
  const [listed, taxed] = [await v2Pool('ListedSellersToken'), await v2Pool('Tax90Token')]
  const stranger = '0x4444444444444444444444444444444444444444'
  expect((await checkSell(client, listed)).status).toBe('danger')
  expect(await holdersCanSell(client, listed, [stranger, chain.deployer])).toBe(true)
  expect(await holdersCanSell(client, listed, [stranger])).toBe(false)
  expect(await holdersCanSell(client, taxed, [chain.deployer])).toBe(false)
})
