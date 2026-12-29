import { createPublicClient, custom, getAddress, numberToHex, pad, toEventSelector, type Address } from 'viem'
import { recentHolders } from '../src/bite/holders.ts'
import type { Pool } from '../src/bite/trade.ts'

const TOKEN = '0x5555555555555555555555555555555555555555',
  PAIR = '0x6666666666666666666666666666666666666666'
const pool: Pool = {
  kind: 'v2',
  token: TOKEN,
  quote: '0x7777777777777777777777777777777777777777',
  quoteReserve: 1n,
  address: PAIR,
}
const wallet = (n: number): Address => getAddress(`0x${n.toString(16).padStart(40, 'a')}`)
const NOW = 100_000

/** A node that refuses long searches, like the public ones. */
function nodeWith(moves: { block: number; from: Address; to: Address }[], broken = (_from: number) => false) {
  return createPublicClient({
    transport: custom(
      {
        async request({ method, params }) {
          if (method === 'eth_blockNumber') return numberToHex(NOW)
          const [from, to] = [Number(params[0].fromBlock), Number(params[0].toBlock)]
          if (to - from > 1000) throw new Error('block range greater than 1000 max')
          if (broken(from)) throw new Error('busy')
          return moves
            .filter((m) => m.block >= from && m.block <= to)
            .map((m, i) => ({
              address: TOKEN,
              topics: [toEventSelector('Transfer(address,address,uint256)'), pad(m.from), pad(m.to)],
              data: pad('0x1'),
              blockNumber: numberToHex(m.block),
              logIndex: numberToHex(i),
              transactionIndex: '0x0',
              transactionHash: pad('0x1'),
              blockHash: pad('0x1'),
              removed: false,
            }))
        },
      },
      { retryCount: 0 },
    ),
  })
}

test('a quiet token is searched up to two hours back', async () => {
  const node = nodeWith([
    { block: NOW - 6_000, from: PAIR, to: wallet(1) },
    { block: NOW - 9_000, from: PAIR, to: wallet(2) },
  ])
  expect(await recentHolders(node, pool)).toEqual([wallet(1)])
})
test('the newest wallets come first, each once, and without the pool', async () => {
  const node = nodeWith([
    { block: NOW - 2_000, from: PAIR, to: wallet(1) },
    { block: NOW - 5, from: wallet(2), to: PAIR },
    { block: NOW - 1, from: PAIR, to: wallet(3) },
    { block: NOW - 3_000, from: PAIR, to: wallet(3) },
  ])
  expect(await recentHolders(node, pool)).toEqual([wallet(3), wallet(2), wallet(1)])
})
test('one failed part does not hide the others', async () => {
  const node = nodeWith([{ block: NOW - 5, from: PAIR, to: wallet(1) }], (from) => from < NOW - 5_000)
  expect(await recentHolders(node, pool)).toEqual([wallet(1)])
})
