import { parseEther, zeroAddress, type Address } from 'viem'
import { readExit } from '../src/bite/exit.ts'
import type { Pool } from '../src/bite/trade.ts'

const base = {
  token: '0x00000000000000000000000000000000000000AA',
  quote: zeroAddress,
  quoteReserve: parseEther('1'),
} as const
const v4 = (hooks: string): Pool => ({
  ...base,
  kind: 'v4',
  manager: zeroAddress,
  key: { currency0: zeroAddress, currency1: base.token, fee: 3000, tickSpacing: 60, hooks: hooks as Address },
})

test.each([
  ['0x0000000000000000000000000000000000000000', 'no-extra-code'], // ETH / USDC
  ['0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc', 'no-extra-code'], // WETH / USD₮0
  ['0xe0F70fE90557FCb6aC163E3A994626Eb834828cC', 'no-extra-code'], // SUMI / ETH
  ['0xBD7E7815C640a67cAbD9a93A15D1f250AAeeaAc8', 'code-runs'], // HKT / ETH, before removal
  ['0x3754F4F47a4f62449A2C57ddF59cd8DB3c430144', 'code-runs'], // LOCKINK / ETH, after removal
  ['0x0000000000000000000000000000000000000101', 'keeps-a-part'], // after removal, and may change the amounts
])('%s is %s', (hooks, exit) => expect(readExit(v4(hooks))).toBe(exit))
test('v2 and v3 pools have no hook', () => {
  const address = '0x00000000000000000000000000000000000000BB'
  expect([
    readExit({ ...base, kind: 'v2', address }),
    readExit({ ...base, kind: 'v3', address, fee: 500 }),
  ]).toEqual(['no-extra-code', 'no-extra-code'])
})
