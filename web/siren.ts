import { isAddressEqual, type Address } from 'viem'
import type { Case, SirenView } from '../src/siren/case.ts'
import { askServer } from './askServer.ts'

const FRESH_MS = 10_000
let last: { at: number; view: Promise<SirenView | null> } | undefined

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
