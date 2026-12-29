import type { ShortlistView } from '../src/shortlist/list.ts'
import { askServer } from './askServer.ts'
import { ask, savedKey } from './watch.ts'

/** Reads the list. A browser that is signed in to Night Watch gets it without the wait. */
export async function readShortlist(): Promise<ShortlistView | null> {
  const key = savedKey()
  if (key) {
    const answer = await ask<ShortlistView>({ do: 'shortlist', key })
    if (!('problem' in answer)) return answer
  }
  return readPublicShortlist()
}

export async function readPublicShortlist(): Promise<ShortlistView | null> {
  try {
    const answer = await askServer('/api/shortlist')
    const view = (await answer.json()) as ShortlistView
    // Until the first round is over the numbers are all zero, and that would say something wrong.
    return answer.ok && view.at > 0 ? view : null
  } catch {
    return null
  }
}
