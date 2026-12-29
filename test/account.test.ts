import { createPublicClient, custom, http, type PublicClient } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { readAmount } from '../src/account/amount.ts'
import { readHoldings } from '../src/account/holdings.ts'
import { startMarket, type Market } from './uniswap.ts'

test.each<[string, number, ReturnType<typeof readAmount>]>([
  ['20', 6, 20_000_000n],
  ['1.5', 6, 1_500_000n],
  ['.5', 1, 5n],
  [' 3. ', 0, 3n],
  ['0', 6, 0n],
  ['1.50', 1, 15n],
  ['1,000', 6, 'comma'],
  ['1,5', 6, 'comma'],
  ['0.0000001', 6, 'too-fine'],
  ['', 6, null],
  ['-1', 6, null],
  ['1e18', 6, null],
  ['0x10', 6, null],
  ['1.2.3', 6, null],
  ['.', 6, null],
  ['ten', 6, null],
])('the amount "%s" with %s decimals', (text, decimals, wanted) => {
  expect(readAmount(text, decimals)).toBe(wanted)
})

describe('what a wallet holds', () => {
  let m: Market, client: PublicClient
  beforeAll(async () => {
    m = await startMarket()
    client = createPublicClient({ transport: http(m.chain.rpcUrl) })
  }, 30_000)
  afterAll(async () => {
    await m?.stop()
  })
  test('ETH and tokens are listed, empty ones are left out, and silent ones are counted', async () => {
    const [mine, empty] = [
        await m.chain.deploy('NormalToken', ['A', 'A']),
        await m.chain.deploy('NormalToken', ['B', 'B']),
      ],
      who = privateKeyToAddress(generatePrivateKey())
    await m.chain.send(mine, 'NormalToken', 'transfer', [who, 500n])
    await client.request({ method: 'anvil_setBalance', params: [who, '0x7'] } as never)
    expect(await readHoldings(client, who, [mine, empty, privateKeyToAddress(generatePrivateKey())])).toEqual(
      { eth: 7n, tokens: [{ token: mine, amount: 500n }], unread: 1 },
    )
  })
  test('a node that does not answer never looks like an empty wallet', async () => {
    const dead = createPublicClient({
      transport: custom(
        {
          request: async () => {
            throw new Error('no line')
          },
        },
        { retryCount: 0 },
      ),
    }) as PublicClient
    await expect(readHoldings(dead, m.other, [])).rejects.toThrow()
  })
})
