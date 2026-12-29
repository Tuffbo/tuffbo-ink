import type { PublicClient } from 'viem'
import type { BiteReport } from '../src/bite/types.ts'
import { servicesFrom, tokenSale } from '../src/server/shop.ts'

const A = '0x4200000000000000000000000000000000000006',
  client = { getBlockNumber: async () => 77n } as unknown as PublicClient
const report = (more: Partial<BiteReport>): BiteReport => ({
  token: A,
  verdict: 'danger',
  findings: [{ check: 'sell', status: 'danger', evidence: 'the sale was refused' }],
  ...more,
})

test('the answer has the verdict, the reasons, the block, and what it does not promise', async () => {
  const answer = await tokenSale(client, async () => ({ ...report({}), pool: { size: 5n } as never })).answer(
    A,
  )
  expect(answer).toMatchObject({
    verdict: 'danger',
    findings: [{ check: 'sell', status: 'danger' }],
    block: '77',
    note: expect.stringContaining('not a promise'),
  })
  // Large numbers of the pool can not be written as JSON.
  expect(JSON.stringify(answer)).not.toContain('pool')
})
test('a token that could not be checked gives no answer to pay for', async () => {
  expect(await tokenSale(client, async () => report({ verdict: 'cannot-check' })).answer(A)).toBeNull()
})
test('only one lone address is taken', () => {
  const { read } = tokenSale(client)
  expect(read(A.toLowerCase())).toBe(A)
  for (const text of ['', 'hello', `${A} ${A}`, `${A}00`]) expect(read(text)).toBeNull()
})
test('without a key nothing opens, and half a setting is a mistake', () => {
  const key = `0x${'11'.repeat(32)}`,
    site = 'https://tuffbo.example'
  expect(servicesFrom({}, site)).toEqual({})
  expect(Object.keys(servicesFrom({ PAY_KEY: key }, site))).toEqual(['courier'])
  expect(Object.keys(servicesFrom({ PAY_KEY: key, PAY_TO: A }, site)).sort()).toEqual(['courier', 'shop'])
  expect(() => servicesFrom({ PAY_TO: A }, site)).toThrow('PAY_KEY')
  expect(() => servicesFrom({ PAY_KEY: key, PAY_TO: 'me' }, site)).toThrow('PAY_TO')
  expect(() => servicesFrom({ PAY_KEY: 'my secret', PAY_TO: A }, site)).toThrow(
    expect.objectContaining({ message: expect.not.stringContaining('my secret') }),
  )
  expect(() => servicesFrom({ PAY_KEY: key }, undefined)).toThrow('ORIGIN')
})
