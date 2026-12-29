import type { Address, Hex } from 'viem'
import { emptyOut } from '../src/shadow/emptyOut.ts'

const at = (n: number): Address => `0x${n.toString(16).padStart(40, '0')}`,
  HASH: Hex = `0x${'ab'.repeat(32)}`,
  KEY: Hex = `0x${'11'.repeat(32)}`
const A = at(0xa),
  B = at(0xb),
  TO = at(0x70)
const world = (tokens: Record<Address, object>, eth: object = { state: 'done', hash: HASH, moved: 5n }) => {
  const order: string[] = []
  return {
    order,
    deps: {
      token: async (_: unknown, __: unknown, t: Address) => {
        order.push(t)
        return tokens[t]
      },
      eth: async () => {
        order.push('eth')
        return eth
      },
    } as never,
  }
}
const done = { state: 'done', hash: HASH, arrives: 1n }

test('tokens leave before the ETH that pays for them', async () => {
  const w = world({ [A]: done, [B]: done })
  expect(await emptyOut({} as never, KEY, [A, B], TO, w.deps)).toEqual({ state: 'done', stuck: [] })
  expect(w.order).toEqual([A, B, 'eth'])
})
test.each([
  [
    { state: 'needs-eth', missing: 7n },
    { state: 'needs-eth', missing: 7n },
  ],
  [{ state: 'failed' }, { state: 'failed' }],
  [{ state: 'fee-too-high' }, { state: 'fee-too-high' }],
  [
    { state: 'unknown', hash: HASH, arrives: 1n },
    { state: 'unknown', hash: HASH },
  ],
])('the ETH stays while a token is not moved: %o', async (token, answer) => {
  const w = world({ [A]: token })
  expect(await emptyOut({} as never, KEY, [A, B], TO, w.deps)).toEqual(answer)
  expect(w.order).toEqual([A])
})
test('a token that can not be moved does not hold back the rest, and is named', async () => {
  const w = world({ [A]: { state: 'token-refuses' }, [B]: { state: 'empty' } })
  expect(await emptyOut({} as never, KEY, [A, B], TO, w.deps)).toEqual({ state: 'done', stuck: [A] })
})
test('a rest of ETH that is smaller than the fee is no failure after tokens were moved, but is one alone', async () => {
  expect(
    await emptyOut({} as never, KEY, [A], TO, world({ [A]: done }, { state: 'too-little' }).deps),
  ).toEqual({ state: 'done', stuck: [] })
  expect(await emptyOut({} as never, KEY, [], TO, world({}, { state: 'too-little' }).deps)).toEqual({
    state: 'too-little',
  })
  expect(
    await emptyOut(
      {} as never,
      KEY,
      [A],
      TO,
      world({ [A]: { state: 'token-refuses' } }, { state: 'too-little' }).deps,
    ),
  ).toEqual({ state: 'too-little' })
})
test('an unknown end of the ETH move is told as unknown', async () =>
  expect(
    await emptyOut({} as never, KEY, [], TO, world({}, { state: 'unknown', hash: HASH, moved: 1n }).deps),
  ).toEqual({ state: 'unknown', hash: HASH }))
