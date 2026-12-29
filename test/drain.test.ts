import type { Address } from 'viem'
import { judgeDrain, quoteIn, type Position } from '../src/bite/drain.ts'

const A = '0x00000000000000000000000000000000000000Aa' as Address
const B = '0x00000000000000000000000000000000000000bb' as Address
const wallet = (money: number, owner = A): Position => ({ owner, holder: 'wallet', money })
const contract = (money: number): Position => ({ owner: B, holder: 'contract', money })
const nobody = (money: number): Position => ({ owner: B, holder: 'nobody', money })
const UNSEEN = {
  check: 'drain',
  status: 'unknown',
  evidence: 'we could not see who holds most of the money in the pool',
}
const danger = (percent: number) => ({
  check: 'drain',
  status: 'danger',
  evidence: `one wallet can take out ${percent}% of the money in the pool at any time`,
})

test.each([
  ['one wallet holds everything', 100, [wallet(100)], danger(100)],
  ['one wallet holds half in two positions', 100, [wallet(30), wallet(20), contract(50)], danger(50)],
  [
    'it is locked for ever',
    100,
    [nobody(90)],
    { check: 'drain', status: 'clear', evidence: 'nobody can take out most of the money in the pool' },
  ],
  // A thief can hide behind a contract of their own, so this must never read as clear.
  [
    'a contract holds it',
    100,
    [contract(100)],
    { gap: 'a contract holds most of the money in the pool, and we do not know whether it can take it out' },
  ],
  ['two wallets share it', 100, [wallet(40), wallet(40, B)], UNSEEN],
  ['most of it came later', 100, [contract(10)], UNSEEN],
  ['the listed size is too small', 10, [wallet(100)], danger(100)],
] as const)('%s', (_, listed, positions, result) => {
  expect(judgeDrain(listed, [...positions])).toEqual(result)
})
test('a share just under half is not rounded up to an accusation', () => {
  expect(judgeDrain(1000, [wallet(499), nobody(501)])).toMatchObject({ status: 'clear' })
})
test('positions that were not read are never cleared', () => {
  expect(judgeDrain(100, [nobody(100)], { complete: false })).toEqual(UNSEEN)
  expect(judgeDrain(100, [wallet(100)], { complete: false })).toEqual(danger(100))
})
test('a narrow position with much liquidity holds little money', () => {
  const at = { tick: 0, quoteIsFirst: false }
  const wide = quoteIn({ ...at, liquidity: 1_000n, tickLower: -60_000, tickUpper: 60_000 })
  const narrow = quoteIn({ ...at, liquidity: 10_000n, tickLower: -10, tickUpper: 10 })
  expect(wide).toBeGreaterThan(50 * narrow)
})
test.each([
  ['quote is the second token, price above the range', false, 100, true],
  ['quote is the second token, price below the range', false, -100, false],
  ['quote is the first token, price above the range', true, 100, false],
  ['quote is the first token, price below the range', true, -100, true],
])('%s', (_, quoteIsFirst, tick, holdsQuote) => {
  expect(quoteIn({ quoteIsFirst, tick, liquidity: 1_000_000n, tickLower: -50, tickUpper: 50 }) > 0).toBe(
    holdsQuote,
  )
})

test('in an old pool, only money that we did not see is a gap', () => {
  const LATE = {
    gap: 'who holds most of the money in the pool, because it was added long after the pool opened',
  }
  const wallets = (money: number) =>
    [1, 2, 3].map((n): Position => ({
      owner: `0x${String(n).repeat(40)}` as Address,
      holder: 'wallet',
      money,
    }))
  expect(judgeDrain(100, wallets(5), { old: true })).toEqual(LATE)
  // The money was split over three wallets. We saw it, so the warning stays.
  expect(judgeDrain(100, wallets(30), { old: true })).toMatchObject({ status: 'unknown' })
  expect(judgeDrain(100, wallets(5), { old: true, complete: false })).toMatchObject({ status: 'unknown' })
  expect(judgeDrain(100, wallets(5))).toMatchObject({ status: 'unknown' })
})
