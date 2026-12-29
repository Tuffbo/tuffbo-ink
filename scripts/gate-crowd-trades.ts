// Looks at who trades the busiest tokens on Ink. Reads only. Usage: node scripts/gate-crowd-trades.ts <first> <last>
import { getAddress } from 'viem'
import { crowd } from '../src/crowd/crowd.ts'
import { inkClient } from '../src/ink.ts'

const [first = 0, last = 20] = process.argv.slice(2).map(Number),
  client = inkClient(undefined, { atOnce: 12 }),
  end = Date.now() + 50_000
const pages = await Promise.all(
  [1, 2, 3].map(
    async (p) =>
      (
        (await (
          await fetch(
            `https://api.geckoterminal.com/api/v2/networks/ink/pools?page=${p}&sort=h24_tx_count_desc`,
          )
        ).json()) as { data?: any[] }
      ).data ?? [],
  ),
)
const tokens = [
  ...new Map(
    pages.flat().map((p) => [p.relationships.base_token.data.id.split('_')[1] as string, p.attributes]),
  ).entries(),
]
  .filter(([t]) => !/^0x(0{40}|42000000000000000000000000000000000000060?)$/.test(t))
  .slice(first, last)
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    for (let next = tokens.shift(); next && Date.now() < end; next = tokens.shift()) {
      const [address, info] = next,
        started = Date.now(),
        r = await crowd(client, getAddress(address))
      console.log(
        `${r.state} | ${info.name} | ${address.slice(0, 8)} | volume $${Math.round(info.volume_usd.h24)} | ${r.state === 'cannot-check' ? r.why : `${r.trades} trades, ${r.wallets} wallets, busiest ${r.busiest}, top three ${r.topThree}%, ${r.share}% through ${r.door?.slice(0, 8)}`} | ${Date.now() - started} ms`,
      )
    }
  }),
)
if (!pages.flat().length) {
  console.log('the list of tokens did not arrive, so nothing was measured')
  process.exit(1)
}
if (tokens.length) console.log('not reached:', tokens.length)
process.exit(0)
