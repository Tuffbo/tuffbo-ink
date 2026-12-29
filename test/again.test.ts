import { createPublicClient, custom, http, type PublicClient } from 'viem'
import { pinned, tasteAgain } from '../src/bite/again.ts'
import { bite } from '../src/bite/bite.ts'
import { startChain, type Chain, type Pooled } from './anvil.ts'

let chain: Chain
beforeAll(async () => {
  chain = await startChain()
})
afterAll(async () => {
  await chain?.stop()
})
const requests: { method: string; params?: unknown }[] = []
function recording(): PublicClient {
  const node = http(chain.rpcUrl, { retryCount: 0 })({})
  return createPublicClient({
    transport: custom(
      {
        request: async (args) => {
          requests.push(args)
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

test('a token that turned bad was honest then and is dangerous now', async () => {
  const made = await chain.deployPooled('SwitchToken'),
    client = recording(),
    before = await client.getBlockNumber()
  await chain.send(made.token, 'SwitchToken', 'close')
  const { then, now, changed } = await tasteAgain(client, made.token, before, { fetchFn: listing(made) })
  expect([then.verdict, now.verdict, changed]).toEqual(['no-danger-found', 'danger', 'worse'])
})
test('nothing asked of a pinned client reads the present', async () => {
  const made = await chain.deployPooled('NormalToken'),
    client = recording(),
    block = await client.getBlockNumber()
  requests.length = 0
  expect((await bite(pinned(client, block), made.token, { fetchFn: listing(made) })).verdict).toBe(
    'no-danger-found',
  )
  expect(requests.length).toBeGreaterThan(3)
  expect(JSON.stringify(requests)).not.toMatch(/latest|pending|eth_blockNumber/)
})
test('a token that did not exist yet has no past', async () => {
  const client = recording(),
    before = await client.getBlockNumber(),
    made = await chain.deployPooled('NormalToken')
  const { then, now, changed } = await tasteAgain(client, made.token, before, { fetchFn: listing(made) })
  expect([then.verdict, now.verdict, changed]).toEqual(['cannot-check', 'no-danger-found', 'not-born'])
})
