import { parseEther, type Address } from 'viem'
import {
  amountsFor,
  crowdLock,
  HOUR,
  neededCrowd,
  restAfter,
  type Deposit,
  type Note,
} from '../src/ghost/lock.ts'

const who = (n: number): Address => `0x${n.toString(16).padStart(40, '0')}`,
  ME = who(0xabc),
  HEAD = 10_000
const note: Note = { value: parseEther('0.02'), secret: 77n, block: HEAD - 2 * HOUR, owners: [ME] },
  AMOUNT = parseEther('0.01'),
  need = neededCrowd(note.secret)
const others = (n: number, change: Partial<Deposit> = {}): Deposit[] =>
  Array.from({ length: n }, (_, i) => ({
    who: who(i + 1),
    value: parseEther('0.03'),
    block: note.block + 1,
    ...change,
  }))
const lock = (deposits: Deposit[], more: Partial<Parameters<typeof crowdLock>[0]> = {}) =>
  crowdLock({ note, amount: AMOUNT, deposits, head: HEAD, ...more })

test('opens exactly when enough other wallets came after', () => {
  expect(lock(others(need - 1))).toEqual({ open: false, reason: 'crowd', have: need - 1, need })
  expect(lock(others(need))).toEqual({ open: true, have: need, need })
})
test('stays closed in the first hour, whatever the crowd', () => {
  const at = (age: number) =>
    lock(others(50, { block: HEAD - HOUR }), { note: { ...note, block: HEAD - age } })
  expect(at(HOUR - 1)).toEqual({ open: false, reason: 'time', blocks: 1 })
  expect(lock(others(50), { note: { ...note, block: HEAD - HOUR - 1 } })).toMatchObject({ reason: 'crowd' })
})
test('the needed number is secret, stays the same, and spreads over 3 to 14', () => {
  expect(neededCrowd(77n)).toBe(need)
  const seen = new Map<number, number>()
  for (let i = 0n; i < 2400n; i++) seen.set(neededCrowd(i), (seen.get(neededCrowd(i)) ?? 0) + 1)
  expect([...seen.keys()].sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  expect(Math.min(...seen.values())).toBeGreaterThan(140)
})
test.each<[string, Partial<Deposit>]>([
  ['before ours', { block: note.block }],
  ['too young to be the source', { block: HEAD - HOUR + 1 }],
  ['smaller than the amount', { value: AMOUNT - 1n }],
  ['much larger', { value: AMOUNT * 10n + 1n }],
  ['from one wallet', { who: who(5) }],
  ['from us, in other letters', { who: ME.toUpperCase().replace('0X', '0x') as Address }],
])('deposits %s do not make a crowd', (_, change) => expect(lock(others(30, change)).open).toBe(false))
test('only common amounts below the deposit can be taken out', () => {
  expect(amountsFor(parseEther('0.02'))).toEqual(['0.005', '0.01'].map((x) => parseEther(x)))
  expect(amountsFor(parseEther('0.005'))).toEqual([])
  for (const amount of [note.value, parseEther('0.0123')])
    expect(lock(others(50), { amount })).toEqual({ open: false, reason: 'amount' })
})
test('a rest that can only go back in public is named before', () => {
  expect(restAfter(parseEther('0.02'), parseEther('0.01'))).toEqual({
    rest: parseEther('0.01'),
    onlyInPublic: false,
  })
  expect(restAfter(parseEther('0.012'), parseEther('0.01')).onlyInPublic).toBe(true)
})
