import spenderList from '../../data/ink-spenders.json' with { type: 'json' }
import tokenList from '../../data/ink-tokens.json' with { type: 'json' }
import type { Address } from 'viem'
import { logsClient } from '../bite/pools.ts'
import { openGuard } from '../guard/guard.ts'
import { openPusher } from '../guard/push.ts'
import { inkClient } from '../ink.ts'
import type { Spender } from '../wallet/approvals.ts'
import { hostname } from 'node:os'
import { openDuty, type Duty } from './duty.ts'
import { openGuardDoor } from './guardDoor.ts'
import { shortlistFrom } from './shortlistFrom.ts'
import type { Till } from './paid.ts'
import { tokenSale } from './shop.ts'

/** Opens Night Watch and the Shortlist when it has a key for messages and a folder for its list. No message repeats the key. */
export function guardFrom(
  { PUSH_KEY, GUARD_FOLDER }: { PUSH_KEY?: string | undefined; GUARD_FOLDER?: string | undefined },
  origin: string | undefined,
  trustProxy = false,
): { door: Till; duty: Duty } | undefined {
  if (!PUSH_KEY || !GUARD_FOLDER) return undefined
  if (!origin) throw new Error('ORIGIN must be set, because the services for messages ask who sends them.')
  const trusted = tokenList.tokens.map((token) => token.address as Address)
  let open: Till | undefined
  const duty = openDuty({
    folder: GUARD_FOLDER,
    id: hostname(),
    begin() {
      // It has its own queue, so that a long round does not slow down the visitors.
      const client = inkClient()
      const guard = openGuard({
        client,
        logs: logsClient(),
        pusher: openPusher(PUSH_KEY, origin),
        folder: GUARD_FOLDER,
        spenders: spenderList as Spender[],
        trusted,
      })
      guard.start()
      const shortlist = shortlistFrom({
        client: inkClient(),
        logs: logsClient(),
        folder: GUARD_FOLDER,
        wellKnown: trusted,
        guard,
      })
      open = openGuardDoor({ guard, sale: tokenSale(inkClient()), shortlist, trustProxy })
      return async () => {
        // The door stays open until the last round is over.
        await guard.close()
        shortlist.close()
        open = undefined
      }
    },
  })
  return { duty, door: (req, res, always) => (open ?? handedOver)(req, res, always) }
}

/** For the seconds in which another server takes over. `retry-after` tells the page to ask again. */
const handedOver: Till = async (req, res, always = {}) => {
  req.resume()
  res
    .writeHead(503, {
      ...always,
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'retry-after': '3',
    })
    .end(req.method === 'HEAD' ? undefined : '{"problem":"no-answer"}')
  return true
}
