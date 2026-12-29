// Runs the wallet engines on real, busy Ink wallets. Reads only. Prints no address, because these people did not ask us.
import { getAddress, isAddress, type Address } from 'viem'
import spenderFile from '../data/ink-spenders.json' with { type: 'json' }
import tokenFile from '../data/ink-tokens.json' with { type: 'json' }
import { inkClient } from '../src/ink.ts'
import { readKind } from '../src/wallet/address.ts'
import { readApprovals, type Spender } from '../src/wallet/approvals.ts'

const client = inkClient()
const tokens = tokenFile.tokens.map((t) => t.address as Address),
  spenders = spenderFile as Spender[]
const codes = await Promise.all(spenders.map((s) => client.getCode({ address: s.address })))
console.log(
  'spenders without code or with a bad address:',
  spenders
    .filter((s, i) => !codes[i] || !isAddress(s.address))
    .map((s) => s.name)
    .join(', ') || 'none',
)

const block = await client.getBlock({ includeTransactions: true }),
  senders = new Set<Address>()
for (let n = block.number; senders.size < 12 && n > block.number - 12n; n--) {
  for (const tx of (await client.getBlock({ blockNumber: n, includeTransactions: true })).transactions)
    if (!/^0xdead/i.test(tx.from)) senders.add(getAddress(tx.from))
}
let read = 0,
  failed = 0,
  missing = 0,
  found = 0
for (const who of [...senders].slice(0, 10)) {
  const t0 = Date.now(),
    kind = await readKind(client, who).catch(() => null),
    t1 = Date.now()
  const rights = await readApprovals(client, who, tokens, spenders).catch((e: Error) =>
    e.message.slice(0, 80),
  )
  if (!kind || typeof rights === 'string') {
    failed++
    console.log('failed:', kind ? rights : 'no answer about the wallet')
    continue
  }
  read++
  missing += rights.unread
  found += rights.approvals.length
  console.log(
    `${kind.kind}, read in ${t1 - t0} ms; ${rights.approvals.length} rights, ${rights.approvals.filter((a) => a.unlimited).length} unlimited, ${rights.approvals.filter((a) => a.via === 'permit2').length} through Permit2, ${rights.builtIn.length} built into the token, ${rights.unread} unread in ${Date.now() - t1} ms`,
  )
}
console.log(`wallets read ${read}, failed ${failed}, rights found ${found}, answers missing ${missing}`)
console.log('a contract is', (await readKind(client, tokens[0]!)).kind)
