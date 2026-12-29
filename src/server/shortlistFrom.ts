import type { Address, PublicClient } from 'viem'
import { bite } from '../bite/bite.ts'
import type { Guard } from '../guard/guard.ts'
import { plainName } from '../guard/look.ts'
import { aboutPassed } from '../guard/words.ts'
import { openShortlist, type Shortlist } from '../shortlist/list.ts'
import { readMarket } from '../shortlist/market.ts'
import { readNewPools, wasUsedBefore } from '../shortlist/newPools.ts'

/** Ink makes one block every second. */
const DAY_IN_BLOCKS = 86_400n
const PAUSE_MS = 60_000

type Options = {
  client: PublicClient
  /** The node that reads old events. */ logs: PublicClient
  folder: string
  wellKnown: Address[]
  guard: Pick<Guard, 'ping'>
  isRobber(token: Address): boolean
}

/** Opens the Shortlist and keeps it fresh for as long as the server runs. */
export function shortlistFrom({ client, logs, folder, wellKnown, guard, isRobber }: Options): Shortlist {
  let last: bigint | undefined,
    isOver = false
  const shortlist = openShortlist({
    folder,
    async newTokens() {
      const head = await logs.getBlockNumber({ cacheTime: 0 }),
        time = Date.now()
      const found = await readNewPools(logs, last ? last + 1n : head - DAY_IN_BLOCKS, head, wellKnown)
      last = head
      return [...found].map(([token, block]) => ({ token, at: time - (Number(head) - block) * 1_000 }))
    },
    market: (tokens) => readMarket(tokens),
    async test(token) {
      const { verdict, findings, pool } = await bite(client, token)
      return {
        verdict,
        dangers: findings.filter(({ status }) => status === 'danger').map(({ check }) => check),
        ...(pool?.usd !== undefined && { usd: pool.usd }),
      }
    },
    isRobber,
    isOld: (token) => wasUsedBefore(logs, token, last! - DAY_IN_BLOCKS),
    onPass(passed) {
      const text = aboutPassed(passed.map(({ name, token, usd }) => ({ name: plainName(name, token), usd })))
      void guard.ping({ text, path: passed.length === 1 ? `/bite-first/${passed[0]!.token}` : '/shortlist' })
    },
  })
  void (async () => {
    while (!isOver) {
      await shortlist
        .round()
        .catch((error: Error) => console.error(`Shortlist: a round failed (${error.name})`))
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
    }
  })()
  return {
    ...shortlist,
    close() {
      isOver = true
      shortlist.close()
    },
  }
}
