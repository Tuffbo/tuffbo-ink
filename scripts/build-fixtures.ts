// Saves the real code of the Uniswap contracts on Ink, so that the tests can run it on a local chain.
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Address } from 'viem'
import { inkClient } from '../src/ink.ts'

const CONTRACTS: Record<string, Address> = {
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  router: '0x661E93cca42AfacB172121EF892830cA3b70F08d',
  v2Factory: '0xfe57A6BA1951F69aE2Ed4abe23e0f095DF500C04',
  v3Factory: '0x640887A9ba3A9C53Ed27D0F7e8246A4F933f3424',
  poolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
  weth: '0x4200000000000000000000000000000000000006',
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
}
const client = inkClient()
const saved = await Promise.all(
  Object.entries(CONTRACTS).map(async ([name, address]) => {
    const code = await client.getCode({ address })
    if (!code) throw new Error(`${name} has no code`)
    return [name, { address, code }]
  }),
)
mkdirSync('test/fixtures', { recursive: true })
writeFileSync('test/fixtures/uniswap-ink.json', `${JSON.stringify(Object.fromEntries(saved), null, 1)}\n`)
console.log(
  saved.map(([name, x]) => `${name} ${(x as { code: string }).code.length / 2 - 1} bytes`).join(', '),
)
