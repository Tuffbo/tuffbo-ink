import type { PublicClient } from 'viem'
import { cleanReason, gasMoney, randomAddress, reasonOf, simulate } from '../src/bite/simulate.ts'

test('cleans the reason of a token before it is shown', () => {
  expect(cleanReason('a\u001b[31mb\n\u202ec')).toBe('a [31mb c')
  expect(cleanReason('x'.repeat(500))).toHaveLength(120)
})
test('tells a refusal of the token from a refusal of the pool', async () => {
  const { encodeErrorResult, parseAbi } = await import('viem')
  const inner = encodeErrorResult({ abi: parseAbi(['error Error(string)']), args: ['no selling'] })
  const data = encodeErrorResult({ abi: parseAbi(['error PayFailed(bytes)']), args: [inner] })
  expect(reasonOf({ status: '0x0', returnData: data })).toBe('no selling')
})
test('does not unwrap nested refusals without end', async () => {
  const { encodeErrorResult, parseAbi } = await import('viem')
  let data: `0x${string}` = '0x'
  for (let i = 0; i < 40; i++)
    data = encodeErrorResult({ abi: parseAbi(['error PayFailed(bytes)']), args: [data] })
  expect(reasonOf({ status: '0x0', returnData: data })).toBe('token refused with an unreadable reason')
})

type Sent = {
  blockStateCalls: {
    blockOverrides: { baseFeePerGas: string; time?: string }
    calls: { gasPrice?: string }[]
  }[]
}
async function record(waitSeconds: number): Promise<{ sent: Sent; tag: string }> {
  let seen: [Sent, string] | undefined
  const client = {
    getBlock: async () => ({ number: 500n, timestamp: 1_000n, baseFeePerGas: 1_237_471n }),
    request: async ({ params }: { params: [Sent, string] }) => {
      seen = params
      return params[0].blockStateCalls.map((b) => ({
        calls: b.calls.map(() => ({ status: '0x1', returnData: '0x' })),
      }))
    },
  } as unknown as PublicClient
  const from = randomAddress()
  const call = { from, to: randomAddress(), data: '0x' as const }
  await simulate(client, [{ address: from, balance: gasMoney() }], [[call], [call]], waitSeconds)
  return { sent: seen![0], tag: seen![1] }
}
test('the gas price follows the latest block and is never constant', async () => {
  const runs = await Promise.all(Array.from({ length: 8 }, () => record(0)))
  const prices = runs.map((r) => BigInt(r.sent.blockStateCalls[0]!.calls[0]!.gasPrice!))
  expect(
    runs.every((r) => BigInt(r.sent.blockStateCalls[0]!.blockOverrides.baseFeePerGas) === 1_237_471n),
  ).toBe(true)
  expect(prices.every((p) => p > 1_237_471n)).toBe(true)
  expect(new Set(prices).size).toBeGreaterThan(1)
  expect(new Set(Array.from({ length: 8 }, gasMoney)).size).toBeGreaterThan(1)
})
test('a short wait runs one block per second, as on Ink', async () => {
  const { sent, tag } = await record(240)
  const times = sent.blockStateCalls.map((b) => Number(b.blockOverrides.time))
  expect(tag).toBe('0x1f4')
  expect(times).toEqual(Array.from({ length: 242 }, (_, i) => 1_001 + i))
})
