// Compares real Ink tokens with their past. Reads only.
import type { Address } from 'viem'
import tokenFile from '../data/ink-tokens.json' with { type: 'json' }
import { inkClient } from '../src/ink.ts'
import { tasteAgain } from '../src/bite/again.ts'

const client = inkClient()
const now = await client.getBlockNumber(),
  DAYS = 3n,
  block = now - DAYS * 86_400n
const skip = /^(WETH|USD|kBTC)/i,
  tokens = tokenFile.tokens.filter((t) => !skip.test(t.symbol))
const codes = await Promise.all(
  tokens.map((t) => client.getCode({ address: t.address as Address, blockNumber: block }).catch(() => null)),
)
const old = tokens.filter((_, i) => codes[i]),
  young = tokens.filter((_, i) => codes[i] === undefined)
console.log(
  `${DAYS} days ago: ${old.length} tokens existed, ${young.length} did not, ${codes.filter((c) => c === null).length} not read`,
)

const jobs = [...old.slice(0, 8), ...young.slice(0, 1)],
  count: Record<string, number> = {},
  end = Date.now() + 45_000
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let job; Date.now() < end && (job = jobs.shift());) {
      const start = Date.now(),
        { then, now: today, changed } = await tasteAgain(client, job.address, block)
      const why = (r: typeof then) =>
        r.findings.find((f) => f.status !== 'clear')?.evidence.slice(0, 60) ?? ''
      count[changed] = (count[changed] ?? 0) + 1
      console.log(
        `${job.symbol}: then ${then.verdict} (${why(then)}) | now ${today.verdict} (${why(today)}) | ${changed} | ${Date.now() - start} ms`,
      )
    }
  }),
)
console.log(count, 'not started', jobs.length)
