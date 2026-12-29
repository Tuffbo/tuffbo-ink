import { createPublicClient, custom, http, type Address, type PublicClient } from 'viem'
import { bite } from '../src/bite/bite.ts'
import type { checkDrain } from '../src/bite/drain.ts'
import { startChain, type Chain, type Pooled } from './anvil.ts'

let chain: Chain
let normal: Pooled
beforeAll(async () => {
  chain = await startChain()
  normal = await chain.deployPooled('NormalToken')
})
afterAll(async () => {
  await chain?.stop()
})

/** A client whose connection breaks after some requests. */
function clientFor(failRpcAfter = Infinity, brokenMethod?: string, brokenTimes = Infinity): PublicClient {
  const node = http(chain.rpcUrl, { retryCount: 0 })({})
  let sent = 0
  let broken = 0
  return createPublicClient({
    transport: custom(
      {
        async request(args) {
          if (sent++ >= failRpcAfter || (args.method === brokenMethod && broken++ < brokenTimes))
            throw new Error('connection lost')
          return node.request(args)
        },
      },
      { retryCount: 0 },
    ),
  })
}

const listing =
  (made: Pooled): typeof fetch =>
  async () =>
    Response.json([
      {
        pairAddress: made.pair,
        pairCreatedAt: Date.now(),
        baseToken: { address: made.token },
        quoteToken: { address: made.weth },
        priceUsd: '0.15',
        priceNative: '0.0001',
        liquidity: { usd: 1000, quote: 10 },
      },
    ])
const noListing: typeof fetch = async () => Response.json([])

async function biteLocal(name: string, opts: { failRpcAfter?: number } = {}) {
  const made = await chain.deployPooled(name)
  return bite(clientFor(opts.failRpcAfter), made.token, { fetchFn: listing(made) })
}

test.each(['NormalToken', 'Tax5Token'])('%s is not accused', async (n) => {
  expect((await biteLocal(n)).verdict).toBe('no-danger-found')
})
test.each([
  'Tax90Token',
  'NoSellToken',
  'NoRouterSellToken',
  'GasPriceTrapToken',
  'SmallSellOnlyToken',
  'AvoidsKnownTesterToken',
  'OwnerBackdoorToken',
  'HiddenCreatorBackdoorToken',
  'AnyoneBackdoorToken',
  'HidesTheftToken',
])('%s is caught', async (n) => {
  expect((await biteLocal(n)).verdict).toBe('danger')
})
test('RPC dies midway', async () => {
  expect((await biteLocal('NormalToken', { failRpcAfter: 3 })).verdict).toBe('cannot-check')
})
test('RPC is down from the start', async () => {
  const r = await biteLocal('NormalToken', { failRpcAfter: 0 })
  expect(r.verdict).toBe('cannot-check')
  expect(r.findings[0]!.evidence).toContain('network')
})
test.each([
  ['cut-off address', () => '0x123', 'not an address'],
  ['wrong checksum', () => '0x7747667409567632a95a3b09f860966d0ed6b92E', 'not an address'],
  ['ordinary wallet', () => chain.deployer, 'not a token contract'],
  ['pool contract', () => normal.pair, 'not a token contract'],
])('input %s', async (_label, input, reason) => {
  const r = await bite(clientFor(), input(), { fetchFn: noListing })
  expect(r.verdict).toBe('cannot-check')
  expect(r.findings[0]!.evidence).toContain(reason)
})
test('token without a pool', async () => {
  const r = await bite(clientFor(), normal.token, { fetchFn: noListing })
  expect(r.verdict).toBe('cannot-check')
  expect(r.findings.map((f) => f.evidence)).toContain('no pool found')
})
test('an INK impostor is caught even without a pool', async () => {
  const { token } = await chain.deployPooled('NormalToken', ['Ink', 'INK'])
  expect((await bite(clientFor(), token, { fetchFn: noListing })).verdict).toBe('danger')
})
test('an unchecked largest market means cannot-check', async () => {
  const pairs = async () => [
    ...((await (await listing(normal)('')).json()) as object[]),
    {
      pairAddress: normal.weth,
      baseToken: { address: normal.token },
      quoteToken: { address: normal.weth },
      priceUsd: '0.15',
      priceNative: '0.0001',
      liquidity: { usd: 90000, quote: 30 },
    },
  ]
  const r = await bite(clientFor(), normal.token, { fetchFn: async () => Response.json(await pairs()) })
  expect(r.verdict).toBe('cannot-check')
})
test.each(['eth_getBlockReceipts', 'eth_getCode'])(
  'when %s fails, a creator backdoor does not pass',
  async (method) => {
    const made = await chain.deployPooled('HiddenCreatorBackdoorToken')
    expect((await bite(clientFor(Infinity, method), made.token, { fetchFn: listing(made) })).verdict).toBe(
      'cannot-check',
    )
  },
)
test('a brief failure while finding the creator is retried', async () => {
  const made = await chain.deployPooled('HiddenCreatorBackdoorToken')
  expect(
    (await bite(clientFor(Infinity, 'eth_getBlockReceipts', 1), made.token, { fetchFn: listing(made) }))
      .verdict,
  ).toBe('danger')
})

const withDrain = (finding: Awaited<ReturnType<typeof checkDrain>> | Error) => async () => {
  if (finding instanceof Error) throw finding
  return finding
}
const drained = (d: Awaited<ReturnType<typeof checkDrain>> | Error) =>
  bite(clientFor(), normal.token, { fetchFn: listing(normal), checkDrain: withDrain(d) })

test('a wallet that can empty the pool is a danger', async () => {
  const danger = { check: 'drain', status: 'danger', evidence: 'one wallet can take out 100%' } as const
  const report = await drained(danger)
  expect(report.verdict).toBe('danger')
  expect(report.findings).toContainEqual(danger)
})
test('a pool type without this check is named, and does not block a clean result', async () => {
  const report = await bite(clientFor(), normal.token, { fetchFn: listing(normal) })
  expect(report.verdict).toBe('no-danger-found')
  expect(report.notChecked).toContain('who can empty this pool: this can be read only for Uniswap v4')
})
test('a pool that only has the shape of a Uniswap pool is named', async () => {
  expect((await bite(clientFor(), normal.token, { fetchFn: listing(normal) })).notChecked).toContain(
    'the code of the exchange where this token trades, which is not Uniswap',
  )
})
test('an owner that could not be seen is never clean', async () => {
  expect((await drained({ check: 'drain', status: 'unknown', evidence: 'x' })).verdict).toBe('cannot-check')
})
test('a failed check of the pool owner is never clean', async () => {
  expect((await drained(new Error('connection lost'))).verdict).toBe('cannot-check')
})
test('a larger token with the same symbol is reported beside the result', async () => {
  const other = '0xECFEF29306BFC7b8d4cE714A289a54f251e06338'
  const fetchFn: typeof fetch = async (url) =>
    String(url).includes('/search')
      ? Response.json({
          pairs: [
            {
              chainId: 'ink',
              baseToken: { address: other, symbol: 'TEST', name: 'Real' },
              liquidity: { usd: 9000 },
            },
          ],
        })
      : listing(normal)(url)
  const report = await bite(clientFor(), normal.token, { fetchFn })
  expect(report.twin).toEqual({ address: other, name: 'Real', usd: 9000, ownUsd: 0 })
  expect(report.verdict).toBe('no-danger-found')
})

test('a token with a bytes32 name is recognised', async () => {
  const r = await bite(clientFor(), await chain.deploy('Bytes32Token'), { fetchFn: noListing })
  expect(r.findings.map((f) => f.evidence)).toContain('no pool found')
})
test('findings are reported as they arrive', async () => {
  const seen: string[] = []
  const r = await bite(clientFor(), normal.token, {
    fetchFn: listing(normal),
    onFinding: (f) => seen.push(f.check),
  })
  expect(seen.toSorted()).toEqual(['impostor', 'sell', 'theft'])
  expect(r.exit).toBe('no-extra-code')
})

const FAVOURED =
  'wallets that already hold it can sell at a normal price, so sales by others do not show that you can sell'
test('a trap that lets some wallets sell is explained', async () => {
  const seen: string[] = []
  const made = await chain.deployPooled('ListedSellersToken')
  const report = await bite(clientFor(), made.token, {
    fetchFn: listing(made),
    onFinding: (f) => seen.push(f.evidence),
  })
  expect(report.verdict).toBe('danger')
  expect(report.findings.find((f) => f.check === 'sell')!.evidence).toContain(FAVOURED)
  expect(seen.filter((e) => e.includes(FAVOURED))).toHaveLength(1)
})
test('a trap for everyone, or a search that fails, keeps the plain warning', async () => {
  expect((await biteLocal('Tax90Token')).findings.find((f) => f.check === 'sell')!.evidence).not.toContain(
    FAVOURED,
  )
  const made = await chain.deployPooled('ListedSellersToken')
  const sell = (
    await bite(clientFor(Infinity, 'eth_getLogs'), made.token, { fetchFn: listing(made) })
  ).findings.find((f) => f.check === 'sell')!
  expect([sell.status, sell.evidence.includes(FAVOURED)]).toEqual(['danger', false])
})

/** One more honest pool for the same token. */
async function secondPool({ token, weth }: Pooled, name: string): Promise<Address> {
  const pair = await chain.deploy(
    'MiniPair',
    token.toLowerCase() < weth.toLowerCase() ? [token, weth] : [weth, token],
  )
  await chain.send(token, name, 'transfer', [pair, 10n ** 23n])
  await chain.fund(pair)
  await chain.send(pair, 'MiniPair', 'sync')
  return pair
}
test('a trap in the second pool is found', async () => {
  const made = await chain.deployPooled('OnePoolTrapToken'),
    second = await secondPool(made, 'OnePoolTrapToken')
  await chain.send(made.token, 'OnePoolTrapToken', 'setTrap', [second])
  const [first] = (await (await listing(made)('')).json()) as [{ liquidity: object }]
  const both: typeof fetch = async () =>
    Response.json([
      { ...first, liquidity: { usd: 1, quote: 12 } },
      { ...first, pairAddress: second },
    ])
  const report = await bite(clientFor(), made.token, { fetchFn: both })
  expect(report.verdict).toBe('danger')
  expect(report.findings.find((f) => f.check === 'sell')!.evidence).toContain(
    'another pool of this token: bought, but selling failed: no selling',
  )
})
test('pools that were not tested are named', async () => {
  const [first] = (await (await listing(normal)('')).json()) as [object]
  const both: typeof fetch = async () =>
    Response.json([first, { ...first, pairAddress: normal.weth, liquidity: { usd: 1, quote: 9 } }])
  expect((await bite(clientFor(), normal.token, { fetchFn: both })).notChecked).toContain(
    '1 other pool of this token',
  )
})
test('a sale for a token that we do not know is never clean', async () => {
  const token = await chain.deploy('NormalToken', ['B', 'B']),
    quote = normal.token
  const pair = await chain.deploy(
    'MiniPair',
    token.toLowerCase() < quote.toLowerCase() ? [token, quote] : [quote, token],
  )
  for (const side of [token, quote]) await chain.send(side, 'NormalToken', 'transfer', [pair, 10n ** 22n])
  await chain.send(pair, 'MiniPair', 'sync')
  const report = await bite(clientFor(), token, { fetchFn: listing({ token, pair, weth: quote }) })
  expect(report.verdict).toBe('cannot-check')
  expect(report.findings.find((f) => f.check === 'sell')!.evidence).toContain('a token that we do not know')
})
test('a pool whose value is not known is never clean', async () => {
  const [first] = (await (await listing(normal)('')).json()) as [object]
  expect(
    (
      await bite(clientFor(), normal.token, {
        fetchFn: async () => Response.json([{ ...first, priceUsd: undefined }]),
      })
    ).verdict,
  ).toBe('cannot-check')
})
