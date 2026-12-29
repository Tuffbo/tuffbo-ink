import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Address } from 'viem'
import type { Case, SirenView } from './case.ts'
import type { Suspect } from './suspects.ts'

const HOUR = 60 * 60_000
const SAVE_EVERY_MS = 60_000
/** The node gives about ten moves per block, so this stays far below its limit. */
const BLOCKS_AT_ONCE = 60n
/** After a long break we start again from here, because old news helps nobody. Ink makes one block every second. */
const LONGEST_LOOK_BACK = 2n * 60n * 60n
const MOST_PROOFS = 40
const MOST_CASES = 200
/** Only used to count every wallet once. */
const MOST_VICTIMS = 5_000

type Kept = Case & { robbed: Address[] }
type Saved = { seenTo: string; since?: number; hours: [hour: number, moves: number][]; cases: Kept[] }
type Options = {
  folder: string
  /** Cases from before the siren was built. */ past?: Case[]
  head(): Promise<bigint>
  read(from: bigint, to: bigint): Promise<{ moves: number; suspects: Suspect[] }>
  prove(suspect: Suspect): Promise<boolean | null>
  /** The name of a token that people can trade, or nothing. */ nameOf(
    token: Address,
  ): Promise<string | undefined>
  onCase(found: Case): void
  now?: () => number
}
export type Siren = ReturnType<typeof openSiren>

/** Reads every coin movement on Ink. When a wallet is robbed for the first time by a token, everybody else hears about it. */
export function openSiren({ folder, past = [], head, read, prove, nameOf, onCase, now = Date.now }: Options) {
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'siren.json'),
    cases = new Map<Address, Kept>(past.map((old) => [old.token, { ...old, robbed: [] }])),
    hours = new Map<number, number>()
  let seenTo: bigint | undefined,
    at = 0,
    since = 0,
    savedAt = 0,
    isClosed = false
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Saved
    seenTo = BigInt(saved.seenTo)
    for (const [hour, moves] of saved.hours) hours.set(hour, moves)
    // Files from before December 30, 2026 have no `since`. The end of their first hour never claims too much.
    since = saved.since ?? Math.min(now(), (Math.min(...hours.keys()) + 1) * HOUR)
    for (const found of saved.cases) cases.set(found.token, found)
  } catch (error) {
    // The cases can't all be found again, so a damaged file must not be overwritten.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const save = () => {
    if (seenTo === undefined) return
    const newest = [...cases.values()].sort((a, b) => b.firstAt - a.firstAt).slice(0, MOST_CASES)
    const saved: Saved = { seenTo: String(seenTo), since, hours: [...hours], cases: newest }
    writeFileSync(`${file}.new`, JSON.stringify(saved), { mode: 0o600 })
    renameSync(`${file}.new`, file)
    savedAt = now()
  }
  const shown = ({ robbed: _, ...found }: Kept): Case => found

  function count(found: Kept, { victim }: Suspect, time: number): void {
    found.thefts++
    found.lastAt = Math.max(found.lastAt, time)
    if (found.robbed.includes(victim)) return
    found.victims++
    if (found.robbed.length < MOST_VICTIMS) found.robbed.push(victim)
  }

  async function follow(suspects: Suspect[], timeOf: (block: bigint) => number): Promise<boolean> {
    let proofs = 0,
      isNews = false
    for (const suspect of suspects) {
      const { token, call, tx, block } = suspect
      const known = cases.get(token)
      if (known?.thief === call.from) {
        count(known, suspect, timeOf(block))
        isNews = true
        continue
      }
      if (known || ++proofs > MOST_PROOFS || !(await prove(suspect))) continue
      // Nobody can buy a token without a market, and anybody can make one that robs its own maker.
      const name = await nameOf(token)
      if (name === undefined || isClosed) continue
      const time = timeOf(block)
      const found: Kept = {
        token,
        name,
        thief: call.from,
        tx,
        firstAt: time,
        lastAt: time,
        victims: 0,
        thefts: 0,
        robbed: [],
      }
      count(found, suspect, time)
      cases.set(token, found)
      isNews = true
      onCase(shown(found))
    }
    return isNews
  }

  /** Reads the blocks since the last time. */
  async function round(): Promise<void> {
    const newest = await head(),
      time = now()
    const oldest = newest > LONGEST_LOOK_BACK ? newest - LONGEST_LOOK_BACK : 0n
    let from = seenTo === undefined ? newest : seenTo + 1n
    const isMissingBlocks = from < oldest
    if (isMissingBlocks) from = oldest
    if (seenTo === undefined || isMissingBlocks) since = time - Number(newest - from) * 1_000
    for (; from <= newest && !isClosed; from += BLOCKS_AT_ONCE) {
      const to = from + BLOCKS_AT_ONCE - 1n < newest ? from + BLOCKS_AT_ONCE - 1n : newest
      const { moves, suspects } = await read(from, to)
      const isNews = await follow(suspects, (block) => time - Number(newest - block) * 1_000)
      if (isClosed) return
      const hour = Math.floor(time / HOUR)
      hours.set(hour, (hours.get(hour) ?? 0) + moves)
      for (const old of hours.keys()) if (old <= hour - 24) hours.delete(old)
      seenTo = to
      at = time
      // What was counted is saved at once, so that it is not counted again after a restart.
      if (isNews || time - savedAt >= SAVE_EVERY_MS) save()
    }
  }
  return {
    round,
    view: (): SirenView => ({
      at,
      since,
      read: [...hours.values()].reduce((sum, moves) => sum + moves, 0),
      cases: [...cases.values()].map(shown).sort((a, b) => b.firstAt - a.firstAt),
    }),
    find: (token: Address): Case | undefined => {
      const found = cases.get(token)
      return found && shown(found)
    },
    close() {
      if (!isClosed) save()
      isClosed = true
    },
  }
}
