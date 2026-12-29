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
import { sirenFrom } from './sirenFrom.ts'
import type { Till } from './paid.ts'
import { tokenSale } from './shop.ts'

/** Opens Night Watch, the Shortlist and the siren when it has a key for messages and a folder for its list. No message repeats the key. */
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
      const siren = sirenFrom({
        logs: logsClient(),
        folder: GUARD_FOLDER,
        wellKnown: trusted,
        onCase(found) {
          shortlist.condemn(found.token)
          guard
            .warnOfTheft(found)
            .catch((error: Error) => console.error(`Siren: a warning failed (${error.name})`))
        },
      })
      const shortlist = shortlistFrom({
        client: inkClient(),
        logs: logsClient(),
        folder: GUARD_FOLDER,
        wellKnown: trusted,
        guard,
        isRobber: (token) => siren.find(token) !== undefined,
      })
      open = openGuardDoor({ guard, sale: tokenSale(inkClient()), shortlist, siren, trustProxy })
      return async () => {
        // The door stays open until the last round is over.
        await guard.close()
        shortlist.close()
        siren.close()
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
