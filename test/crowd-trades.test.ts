import { zeroAddress, type Address, type Hex } from 'viem'
import type { Pool } from '../src/bite/trade.ts'
import { crowd, judgeCrowd } from '../src/crowd/crowd.ts'
import { readSwaps, withWallets, type Swap, type Trade } from '../src/crowd/trades.ts'

const at = (n: number): Address => `0x${n.toString(16).padStart(40, '0')}`,
  hash = (n: number): Hex => `0x${n.toString(16).padStart(64, '0')}`
const TOKEN = at(0x50),
  MONEY = at(0x20),
  DOOR = at(0xd0)
const trade = (n: number, via = DOOR, wallet = at(1000 + n)): Trade => ({
  hash: hash(n),
  block: 1n,
  buy: true,
  money: 5n,
  wallet,
  via,
  data: '0x',
  value: 0n,
})
const many = (count: number, throughDoor: number) =>
  Array.from({ length: count }, (_, i) => trade(i, i < throughDoor ? DOOR : at(0x200 + i)))
const pool = (kind: 'v2' | 'v3' | 'v4', quote: Address = MONEY): Pool =>
  ({
    token: TOKEN,
    quote,
    quoteReserve: 1n,
    ...(kind === 'v4'
      ? {
          kind,
          manager: at(9),
          key: { currency0: quote, currency1: TOKEN, fee: 0, tickSpacing: 1, hooks: zeroAddress },
        }
      : kind === 'v3'
        ? { kind, address: at(9), fee: 0 }
        : { kind, address: at(9) }),
  }) as Pool

test('one door and a sale that brings nothing back is a staged crowd', () =>
  expect(judgeCrowd(many(60, 57), 0, 'danger')).toMatchObject({
    state: 'staged',
    trades: 60,
    wallets: 60,
    share: 95,
    door: DOOR,
  }))
test.each(['clear', 'unknown'] as const)('one door alone is only a question (sale %s)', (sale) =>
  expect(judgeCrowd(many(60, 60), 0, sale)).toMatchObject({ state: 'one-door', share: 100 }),
)
test('many doors are no sign, also when the sale is dangerous', () =>
  expect(judgeCrowd(many(60, 27), 0, 'danger')).toMatchObject({ state: 'no-sign', share: 45 }))
test('just below the limit is no sign', () =>
  expect(judgeCrowd(many(100, 89), 0, 'danger').state).toBe('no-sign'))
test('a few trades say nothing', () =>
  expect(judgeCrowd(many(19, 19), 0, 'danger')).toMatchObject({ state: 'quiet', trades: 19 }))
test('too many unread trades are not judged', () =>
  expect(judgeCrowd(many(40, 0), 11, 'clear').state).toBe('cannot-check'))
test('one wallet that trades often is named', () =>
  expect(
    judgeCrowd(
      Array.from({ length: 30 }, (_, i) => trade(i, at(0x300 + i), at(7))),
      0,
      'clear',
    ),
  ).toMatchObject({ wallets: 1, busiest: 30 }))

const logs = (list: object[]) =>
  ({
    getLogs: async () => list.map((args, i) => ({ args, transactionHash: hash(i), blockNumber: 5n })),
  }) as never
test('each kind of pool counts purchases from the side of the trader', async () => {
  expect(
    (
      await readSwaps(
        logs([
          { amount0: -7n, amount1: 90n },
          { amount0: 6n, amount1: -80n },
        ]),
        pool('v4'),
        0n,
        9n,
      )
    ).map(({ buy, money }) => [buy, money]),
  ).toEqual([
    [false, 6n],
    [true, 7n],
  ])
  expect(
    (await readSwaps(logs([{ amount0: 7n, amount1: -90n }]), pool('v3'), 0n, 9n)).map(({ buy, money }) => [
      buy,
      money,
    ]),
  ).toEqual([[true, 7n]])
  expect(
    (
      await readSwaps(
        logs([{ amount0In: 0n, amount1In: 90n, amount0Out: 7n, amount1Out: 0n }]),
        pool('v2'),
        0n,
        9n,
      )
    ).map(({ buy, money }) => [buy, money]),
  ).toEqual([[false, 7n]])
})
test('the money can also be the second token of a pool', async () => {
  expect(
    (await readSwaps(logs([{ amount0: -90n, amount1: 7n }]), pool('v3', at(0x90)), 0n, 9n)).map(
      ({ buy, money }) => [buy, money],
    ),
  ).toEqual([[true, 7n]])
})
test('swaps of one transaction are one trade, and unread ones are counted', async () => {
  const swap = (n: number, buy: boolean, money: bigint): Swap => ({ hash: hash(n), block: 1n, buy, money })
  const client = {
    getTransaction: async ({ hash: h }: { hash: Hex }) => {
      if (h === hash(3)) throw new Error('no answer')
      return { from: at(1), to: DOOR, input: '0x', value: 0n }
    },
  } as never
  const { trades, unread } = await withWallets(
    client,
    [swap(1, true, 5n), swap(1, false, 2n), swap(2, false, 4n), swap(3, true, 1n), swap(4, true, 1n)],
    3,
  )
  expect(trades.map(({ buy, money }) => [buy, money])).toEqual([
    [true, 3n],
    [false, 4n],
  ])
  expect(unread).toBe(1)
})
test('a node that does not answer is not a quiet market', async () => {
  const dead = {
    getBlockNumber: async () => {
      throw new Error('no answer')
    },
  } as never
  expect(await crowd(dead, TOKEN, { find: async () => ({ pool: pool('v3') }), logs: dead })).toEqual({
    state: 'cannot-check',
    why: 'Ink did not answer',
  })
})
test('a token without a pool is told as that', async () =>
  expect(await crowd({} as never, TOKEN, { find: async () => ({ reason: 'no pool found' }) })).toEqual({
    state: 'cannot-check',
    why: 'no pool found',
  }))

const by = (counts: number[]) =>
  counts
    .flatMap((n, w) => Array.from({ length: n }, () => at(7000 + w)))
    .map((wallet, i) => trade(i, at(0x300 + i), wallet))
test('three wallets that make most of the trades are no crowd, whatever contract they use', () => {
  expect(judgeCrowd(by([30, 10, 8, ...Array(12).fill(1)]), 0, 'clear')).toMatchObject({
    state: 'few-wallets',
    topThree: 80,
    wallets: 15,
  })
  expect(judgeCrowd(by([30, 10, 7, ...Array(13).fill(1)]), 0, 'clear')).toMatchObject({
    state: 'no-sign',
    topThree: 78,
  })
})
test('one door is the stronger sign when both are there', () =>
  expect(
    judgeCrowd(
      many(60, 60).map((t) => ({ ...t, wallet: at(7) })),
      0,
      'danger',
    ).state,
  ).toBe('staged'))

const busy = (doors: number) => ({
  logs: {
    getLogs: async () =>
      Array.from({ length: 30 }, (_, i) => ({
        args: { sender: at(1), to: at(1), amount0In: 5n, amount1In: 0n, amount0Out: 0n, amount1Out: 5n },
        transactionHash: hash(i),
        blockNumber: 5n,
      })),
  } as never,
  client: {
    getBlockNumber: async () => 100n,
    getTransaction: async ({ hash: h }: { hash: Hex }) => ({
      hash: h,
      from: at(1000 + Number(h)),
      to: at(0x300 + (Number(h) % doors)),
      input: '0x',
      value: 0n,
    }),
  } as never,
})
test('a calm answer about a smaller pool is not given when the largest one could not be read', async () => {
  const find = (skipped?: string) => async () => ({ pool: pool('v2'), ...(skipped && { skipped }) }),
    sell = async () => ({ status: 'clear' as const })
  const calm = busy(30),
    door = busy(1)
  expect((await crowd(calm.client, TOKEN, { find: find(), logs: calm.logs, sell })).state).toBe('no-sign')
  expect(await crowd(calm.client, TOKEN, { find: find('runs own code'), logs: calm.logs, sell })).toEqual({
    state: 'cannot-check',
    why: 'the largest pool could not be read: runs own code',
  })
  expect(
    (await crowd(door.client, TOKEN, { find: find('runs own code'), logs: door.logs, sell })).state,
  ).toBe('one-door')
})
