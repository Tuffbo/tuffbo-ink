import { createPublicClient, http, type Address, type PublicClient } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { arrivals } from '../src/pay/arrivals.ts'
import type { Dollar } from '../src/pay/dollars.ts'
import { startChain, type Chain } from './anvil.ts'

const someone = () => privateKeyToAddress(generatePrivateKey())
let chain: Chain, client: PublicClient, dollar: Dollar
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl) })
  dollar = { symbol: 'USDC', address: await chain.deploy('SignedDollar'), name: 'USDC', version: '2' }
}, 30_000)
afterAll(() => chain.stop())
const give = (to: Address, amount: bigint) =>
  chain.send(dollar.address, 'SignedDollar', 'transfer', [to, amount])

test('every payment to the address since the link was made is listed, the newest first', async () => {
  const to = someone()
  await give(to, 9n)
  const since = (await client.getBlockNumber({ cacheTime: 0 })) + 1n
  await give(to, 5n)
  await give(someone(), 7n)
  await give(to, 6n)
  const { list, complete } = await arrivals(client, dollar, to, since)
  expect(list.map(({ amount }) => amount)).toEqual([6n, 5n])
  expect(list[0]).toMatchObject({ hash: expect.stringMatching(/^0x/), from: expect.stringMatching(/^0x/) })
  expect(complete).toBe(true)
})
test('a part that could not be read is told, not hidden', async () => {
  const to = someone(),
    since = (await client.getBlockNumber({ cacheTime: 0 })) + 1n
  await give(to, 5n)
  const broken = {
    getBlockNumber: async () => since + 5_000n,
    getLogs: async ({ fromBlock, ...rest }: any) => {
      if (fromBlock > since + 900n) throw new Error('down')
      return client.getLogs({ ...rest, fromBlock, toBlock: await client.getBlockNumber({ cacheTime: 0 }) })
    },
  } as unknown as PublicClient
  const found = await arrivals(broken, dollar, to, since)
  expect(found.list).toHaveLength(1)
  expect(found.complete).toBe(false)
})
test('a very old link reads only the last day and says so', async () => {
  let first = -1n,
    asked = 0
  const node = {
    getBlockNumber: async () => 1_000_000n,
    getLogs: async ({ fromBlock }: any) => {
      asked++
      first = first < 0n || fromBlock < first ? fromBlock : first
      return []
    },
  } as unknown as PublicClient
  expect(await arrivals(node, dollar, someone(), 5n)).toEqual({ list: [], complete: false })
  expect(first).toBe(1_000_000n - 86_400n + 1n)
  expect(asked).toBeLessThanOrEqual(97)
})
