import { isAddressEqual, type Address } from 'viem'
import type { Case, SirenView } from '../src/siren/case.ts'
import { askServer } from './askServer.ts'

const FRESH_MS = 10_000
let last: { at: number; view: Promise<SirenView | null> } | undefined

/** How long we have listened without a gap, for a sentence such as "in the last 5 hours". */
export function heardFor({ at, since }: SirenView): string {
  const minutes = Math.max(1, Math.floor((at - since) / 60_000)),
    hours = Math.min(24, Math.floor(minutes / 60))
  if (hours === 0) return minutes === 1 ? 'minute' : `${minutes} minutes`
  return hours === 1 ? 'hour' : `${hours} hours`
}

/** Reads all known thefts. The page gets the whole list, so our server never learns which token somebody looks at. */
export function readSiren(): Promise<SirenView | null> {
  if (!last || Date.now() - last.at > FRESH_MS) last = { at: Date.now(), view: load() }
  return last.view
}
async function load(): Promise<SirenView | null> {
  try {
    const answer = await askServer('/api/siren')
    const view = (await answer.json()) as SirenView
    if (answer.ok && Array.isArray(view.cases)) return view
  } catch {
    // Handled below, like every other missing answer.
  }
  last = undefined
  return null
}
export const caseOf = async (token: Address): Promise<Case | undefined> =>
  (await readSiren())?.cases.find((found) => isAddressEqual(found.token, token))
export const casesBy = async (thief: Address): Promise<Case[]> =>
  (await readSiren())?.cases.filter((found) => isAddressEqual(found.thief, thief)) ?? []
