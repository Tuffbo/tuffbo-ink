// Builds data/ink-tokens.json from the busiest pools on Ink. Names come from the chain, not from the list.
import { writeFileSync } from 'node:fs'
import { encodeFunctionData, erc20Abi, getAddress, type Address } from 'viem'
import { inkClient } from '../src/ink.ts'
import { checkImpostor } from '../src/bite/impostor.ts'
import { cleanReason } from '../src/bite/simulate.ts'
import { askMany, numberIn } from '../src/wallet/calls.ts'
import { textIn } from '../src/bite/bite.ts'

const MAX_TOKENS = 100
const client = inkClient()
type Page = {
  data: { relationships: { base_token: { data: { id: string } }; quote_token: { data: { id: string } } } }[]
}

const found = new Set<Address>()
for (let page = 1; page <= 10 && found.size < MAX_TOKENS * 1.3; page++) {
  const url = `https://api.geckoterminal.com/api/v2/networks/ink/pools?page=${page}&sort=h24_volume_usd_desc`
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) {
    console.log(`page ${page}: ${res.status}`)
    break
  }
  for (const { relationships: r } of ((await res.json()) as Page).data) {
    for (const { data } of [r.base_token, r.quote_token]) found.add(getAddress(data.id.split('_').at(-1)!))
  }
  await new Promise((resolve) => setTimeout(resolve, 2_200)) // the free limit is 30 requests a minute
}
const list = [...found].filter((address) => !/^0x(0{40}|e{40})$/i.test(address))
const ask = (functionName: 'name' | 'symbol' | 'decimals') =>
  askMany(
    client,
    list.map((to) => ({ to, data: encodeFunctionData({ abi: erc20Abi, functionName }) })),
  )
const [names, symbols, decimals] = await Promise.all([ask('name'), ask('symbol'), ask('decimals')])
const tokens = list
  .flatMap((address, i) => {
    const [name, symbol, digits] = [textIn(names[i]), textIn(symbols[i]), numberIn(decimals[i])]
    if (name === null || symbol === null || digits === null || digits > 36n) return []
    if (checkImpostor(name, symbol).status === 'danger') {
      console.log('left out, imitates INK:', address)
      return []
    }
    return [
      {
        address,
        symbol: cleanReason(symbol).slice(0, 20),
        name: cleanReason(name).slice(0, 40),
        decimals: Number(digits),
      },
    ]
  })
  .slice(0, MAX_TOKENS)
if (tokens.length < 30) throw new Error(`only ${tokens.length} tokens, so the old list stays`)
writeFileSync(
  'data/ink-tokens.json',
  `${JSON.stringify({ builtAt: new Date().toISOString(), tokens }, null, 1)}\n`,
)
console.log(
  tokens.length,
  'tokens:',
  tokens
    .slice(0, 14)
    .map((t) => t.symbol)
    .join(' '),
)
