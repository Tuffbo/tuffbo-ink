import { getAddress, type Address, type PublicClient } from 'viem'
import past from '../../data/siren-past.json' with { type: 'json' }
import { inkClient } from '../ink.ts'
import { plainName } from '../guard/look.ts'
import { readMarket } from '../shortlist/market.ts'
import type { Case } from '../siren/case.ts'
import { proveTheft } from '../siren/prove.ts'
import { openSiren, type Siren } from '../siren/siren.ts'
import { openPeople, readSuspects } from '../siren/suspects.ts'

const PAUSE_MS = 4_000

type Options = {
  /** The node that reads old events. */ logs: PublicClient
  folder: string
  wellKnown: Address[]
  onCase(found: Case): void
}

/** Opens the siren and lets it listen for as long as the server runs. */
export function sirenFrom({ logs, folder, wellKnown, onCase }: Options): Siren {
  // It has its own queue, because it must never wait for the slow tests of the others.
  const client = inkClient(),
    people = openPeople(client),
    trusted = new Set(wellKnown.map((token) => getAddress(token)))
  let isOver = false
  const siren = openSiren({
    folder,
    past: past as Case[],
    head: () => logs.getBlockNumber({ cacheTime: 0 }),
    read: (from, to) => readSuspects({ client, logs }, people, trusted, from, to),
    prove: (suspect) => proveTheft(client, suspect),
    async nameOf(token) {
      const market = (await readMarket([token])).get(token)
      return market && plainName(market.name, token)
    },
    onCase,
  })
  void (async () => {
    while (!isOver) {
      await siren.round().catch((error: Error) => console.error(`Siren: a round failed (${error.name})`))
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
    }
  })()
  return {
    ...siren,
    close() {
      isOver = true
      siren.close()
    },
  }
}
