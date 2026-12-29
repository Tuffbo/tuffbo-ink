import { createPublicClient, http, type Address } from 'viem'
import { findPool } from '../src/bite/pools.ts'
import { checkSell } from '../src/bite/trade.ts'

const client = createPublicClient({ transport: http('https://rpc-gel.inkonchain.com') })
const tokens: Record<string, Address> = {
  PRIM: '0x7747667409567632A95a3b09f860966d0ed6b92e',
  SIPHON: '0xECFEF29306BFC7b8d4cE714A289a54f251e06338',
  ANITA: '0x0606FC632ee812bA970af72F8489baAa443C4B98',
}

await Promise.all(
  Object.entries(tokens).map(async ([name, token]) => {
    const start = Date.now()
    const found = await findPool(client, token)
    const line =
      'pool' in found
        ? `${found.pool.kind} ${JSON.stringify(await checkSell(client, found.pool).catch((e: Error) => e.message.slice(0, 300)))}`
        : found.reason
    console.log(name, line, `${Date.now() - start}ms`)
  }),
)
