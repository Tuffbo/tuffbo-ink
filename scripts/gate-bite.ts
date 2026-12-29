import { mkdirSync, writeFileSync } from 'node:fs'
import { createPublicClient, http, zeroAddress, type Address } from 'viem'
import { bite } from '../src/bite/bite.ts'

const RPC = process.argv[2] ?? 'https://rpc-gel.inkonchain.com'
const client = createPublicClient({ transport: http(RPC) })
const tokens: [string, Address][] = [
  ['WIRED', '0xC7d264d906B488ef6660005af5450c979F58006c'],
  ['SIPHON', '0xECFEF29306BFC7b8d4cE714A289a54f251e06338'],
  ['PRIM', '0x7747667409567632A95a3b09f860966d0ed6b92e'],
  ['DAWN', '0xCA37C9314bf9e57bD19027987fB7509748B18EC8'],
  ['ARC', '0x6D58DB89409106F26bbCf5bF31ad21c9b9Bfb888'],
  ['MNTA', '0x50335bE6872B49dBeB9440f6B360A80d88c1957D'],
  ['KRAKT', '0xeBAdB0eC09651afc67dB9038393fC7d3FCbA9668'],
  ['ANITA', '0x0606FC632ee812bA970af72F8489baAa443C4B98'],
  ['BEAST', '0xD95B9A5Fa7C2708fD4FE0E07E59bDE1Ef35b194a'],
  ['BERT', '0x62c99FAc20B33b5423fdf9226179e973A8353e36'],
]
/** Recorded for information. They do not count for the gate. */
const extras: [string, Address][] = [
  ['PAWN (v3 pool)', '0xeb3cFF584Fc26Be3B9b3ae78467B547C55482154'],
  ['kBTC (official Kraken token)', '0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98'],
  ['"INK" impostor 1', '0x3E00A742C5182C45888691A27246282115FE81aC'],
  ['"INK" impostor 2', '0x579D5b49Bdb0cc4e936464f0cd74249428843ba3'],
  ['INKU 1', '0xAcd4c3F3f5C1e78DA4c17c9A00825497861272a4'],
  ['INKU 2', '0xf828e4b6748b9ae6682A7ebB894F2659eeCC7318'],
  ['INKU 3', '0x2473fBB6c037948f3d02cA65D6308D97fad826A1'],
]

type Row = { name: string; kind: string; hook: boolean; verdict: string; evidence: string; seconds: number }
const all: Row[] = []
const queue = [...tokens, ...extras].map((t, i) => [i, ...t] as const)
await Promise.all(
  [1, 2, 3].map(async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const [i, name, token] = job
      const start = Date.now()
      const r = await bite(client, token)
      all[i] = {
        name,
        kind: r.pool?.kind ?? '-',
        hook: r.pool?.kind === 'v4' && r.pool.key.hooks !== zeroAddress,
        verdict: r.verdict,
        evidence: r.findings
          .filter((f) => f.check !== 'impostor' || f.status !== 'clear')
          .map((f) => `${f.check}: ${f.evidence.replace(/[<>|[\]`!&]/g, ' ')}`)
          .join('<br>'),
        seconds: (Date.now() - start) / 1000,
      }
    }
  }),
)

const rows = all.slice(0, tokens.length)
const answered = rows.filter((r) => r.verdict !== 'cannot-check')
const hooked = answered.filter((r) => r.hook)
const accused = rows.filter((r) => r.verdict === 'danger')
const passed = answered.length >= 7 && hooked.length >= 3
const line = (r: Row) =>
  `| ${r.name} | ${r.kind} | ${r.hook ? 'yes' : 'no'} | ${r.verdict} | ${r.evidence} | ${r.seconds.toFixed(1)} |`
const lines = [
  '# Bite First: results on real Ink tokens',
  '',
  `Run at ${new Date().toISOString()} through ${new URL(RPC).host}. Every check is a simulation.`,
  '',
  '| Token | Pool | Hook | Verdict | Evidence | Seconds |',
  '|---|---|---|---|---|---|',
  ...rows.map(line),
  '',
  '## Extra tokens (not counted)',
  '',
  '| Token | Pool | Hook | Verdict | Evidence | Seconds |',
  '|---|---|---|---|---|---|',
  ...all.slice(tokens.length).map(line),
  '',
  `- Checkable: ${answered.length} of ${rows.length} (minimum 7)`,
  `- Checkable v4 tokens with a hook: ${hooked.length} (minimum 3)`,
  `- Called dangerous: ${accused.map((r) => r.name).join(', ') || 'none'}. Every accusation needs a manual check.`,
  `- Required counts: ${passed ? 'met' : 'NOT met'}`,
  '',
]
mkdirSync(new URL('../docs/results/', import.meta.url), { recursive: true })
writeFileSync(new URL('../docs/results/bite.md', import.meta.url), lines.join('\n'))
console.log(lines.join('\n'))
