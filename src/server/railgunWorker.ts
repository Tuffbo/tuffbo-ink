// Runs beside the server in its own thread, because the hashes would stop the server for seconds.
import { parentPort } from 'node:worker_threads'
import { writeFile, type Finished, type ListPart } from '../ghost/railgunFile.ts'
import { crowdOf } from './railgunCrowd.ts'
import { refresh, type State } from './railgunHistory.ts'
import { advance, partOf, type Known } from './railgunList.ts'
import { openList, openSenders, openSource, openBlocked } from './railgunSource.ts'
import start from './railgunStart.json' with { type: 'json' }

/** The list of approvals that Railgun wallets use. */
const APPROVAL_LIST = 'efc6ddb59c098a13fb2b618fdae94c1c3a807abc8fb1837c93620c9143ee9e88'
const PAUSE = 5 * 60_000,
  SOON = 60_000,
  source = openSource(),
  list = openList(),
  senderOf = openSenders(),
  blocked = openBlocked(APPROVAL_LIST),
  roots = start.roots as Finished[]
const beginning = (): Known => ({ base: start.list as ListPart, entries: [] })
let state: State | undefined,
  known = beginning(),
  failed = 0

for (;;) {
  try {
    const next = await refresh(source, state, roots),
      crowd = await crowdOf(next.events, senderOf, await blocked())
    // The list may only be shortened to the oldest block that a file still needs.
    known = await advance(list, known, next.week!.from)
    state = next
    failed = 0
    for (const name of ['day', 'week'] as const) {
      const file = next[name]!
      parentPort!.postMessage({
        name,
        text: writeFile({
          ...file,
          head: next.head,
          list: partOf(known, file.from),
          crowd: crowd.filter(([, , block]) => block >= file.from),
        }),
      })
    }
  } catch (error) {
    // After several failures everything is read again, in case what we remember does not fit the chain any more.
    if (++failed % 3 === 0) {
      state = undefined
      known = beginning()
    }
    parentPort!.postMessage({ problem: String((error as Error).message).slice(0, 200) })
  }
  await new Promise((resolve) => setTimeout(resolve, failed ? SOON : PAUSE))
}
