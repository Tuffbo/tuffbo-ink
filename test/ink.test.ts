import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getAddress } from 'viem'
import spenders from '../data/ink-spenders.json' with { type: 'json' }
import tokenFile from '../data/ink-tokens.json' with { type: 'json' }
import { inkClient } from '../src/ink.ts'

const open: (() => void)[] = []
afterEach(() => {
  for (const close of open.splice(0)) close()
})
type Reply = { status?: number; result?: unknown; error?: { code: number; message: string }; waitMs?: number }
async function node(reply: (nth: number) => Reply) {
  const seen = { asked: 0, now: 0, most: 0 }
  const server = createServer((req, res) => {
    req.resume()
    const { status = 200, result, error, waitMs = 0 } = reply(seen.asked++)
    seen.most = Math.max(seen.most, ++seen.now)
    setTimeout(() => {
      seen.now--
      res
        .writeHead(status, { 'content-type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: 1, ...(error ? { error } : { result: result ?? '0x1' }) }))
    }, waitMs)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  open.push(() => {
    server.closeAllConnections()
    server.close()
  })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen }
}
const quick = { pauseMs: 5, timeoutMs: 200 }

test('a node that refuses is replaced by the other one', async () => {
  const [busy, fine] = [await node(() => ({ status: 429 })), await node(() => ({ result: '0x2a' }))]
  expect(await inkClient([busy.url, fine.url], quick).getBlockNumber()).toBe(42n)
})
test('a node that is behind is replaced by the other one', async () => {
  const [behind, fine] = [
    await node(() => ({ error: { code: -32001, message: 'Requested resource not found' } })),
    await node(() => ({ result: '0x' })),
  ]
  expect(
    await inkClient([behind.url, fine.url], quick).getCode({
      address: tokenFile.tokens[0]!.address as `0x${string}`,
      blockNumber: 5n,
    }),
  ).toBeUndefined()
})
test('a node that never answers is replaced by the other one', async () => {
  const [silent, fine] = [await node(() => ({ waitMs: 5_000 })), await node(() => ({ result: '0x2a' }))]
  expect(await inkClient([silent.url, fine.url], quick).getBlockNumber()).toBe(42n)
})
test('a short outage of both nodes is waited out', async () => {
  const both = await node((nth) => (nth < 3 ? { status: 503 } : { result: '0x2a' }))
  expect(await inkClient([both.url, both.url], quick).getBlockNumber()).toBe(42n)
})
test('a long outage ends in an error, and not in a guess', async () => {
  const down = await node(() => ({ status: 503 }))
  await expect(inkClient([down.url, down.url], quick).getBlockNumber()).rejects.toThrow()
  expect(down.seen.asked).toBeLessThanOrEqual(6)
})
test('an answer about a contract is final and not asked again', async () => {
  const [first, second] = [
    await node(() => ({ error: { code: 3, message: 'execution reverted' } })),
    await node(() => ({})),
  ]
  await expect(
    inkClient([first.url, second.url], quick).request({
      method: 'eth_call',
      params: [{}, 'latest'],
    } as never),
  ).rejects.toThrow(/reverted/)
  expect([first.seen.asked, second.seen.asked]).toEqual([1, 0])
})
test('many questions wait their turn', async () => {
  // A busy computer can answer late, and a late answer is asked again. So this test allows plenty of time.
  const slow = await node(() => ({ waitMs: 10 })),
    client = inkClient([slow.url], { ...quick, timeoutMs: 5_000, atOnce: 4 })
  await Promise.all(Array.from({ length: 40 }, () => client.request({ method: 'eth_gasPrice' })))
  expect(slow.seen.asked).toBe(40)
  expect(slow.seen.most).toBeLessThanOrEqual(4)
})
test('the lists contain each address once, in its exact form', () => {
  for (const list of [spenders, tokenFile.tokens]) {
    const addresses = list.map((x) => x.address)
    expect(addresses.map((a) => getAddress(a.toLowerCase()))).toEqual(addresses)
    expect(new Set(addresses).size).toBe(addresses.length)
  }
  expect(
    spenders.every(
      (s) => s.source.startsWith('https://') && ['active', 'hacked', 'closed'].includes(s.status),
    ),
  ).toBe(true)
})
