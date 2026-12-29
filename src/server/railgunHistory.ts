import { FULL, rootWith } from '../ghost/edge.ts'
import {
  cutFile,
  moveBase,
  type Base,
  type Entry,
  type Events,
  type Finished,
  type RailgunFile,
} from '../ghost/railgunFile.ts'

/** The entries may come from anywhere, because the contract has to know their root. The events must come from an Ethereum node, because no root covers their text. */
export type Source = {
  /** The newest block of the chain, and the newest one that the list of entries has reached. */
  head(): Promise<{ chain: number; indexed: number }>
  /** All entries of the newest tree, and of the one before if the newest one began after this block. */
  newest(since: number): Promise<Entry[]>
  entries(from: number): Promise<Entry[]>
  events(from: number, to: number): Promise<Events>
  /** Whether the Railgun contract has ever had this root. */
  knows(tree: number, root: bigint): Promise<boolean>
}
export type State = {
  head: number
  base: Base
  entries: Entry[]
  events: Events
  roots: Finished[]
  day: RailgunFile | null
  week: RailgunFile | null
}

/** Blocks of 12 seconds on Ethereum. */
const DAY = 7_200,
  WEEK = 7 * DAY
/** The newest blocks can still change, so they are read again each time. The list may also be this far behind, which is one hour. */
const AGAIN = 300
/** The contract starts a new tree when a transaction does not fit any more, so a few places stay empty. */
const EMPTY = 64
const hex = (root: bigint) => root.toString(16).padStart(64, '0')

/** Reads what is new and makes the two files. Throws if anything does not fit, and then the files before stay in use. */
export async function refresh(
  source: Source,
  before: State | undefined,
  finished: Finished[],
): Promise<State> {
  const { chain, indexed } = await source.head(),
    head = Math.min(chain, indexed)
  if (chain - indexed > AGAIN) throw new Error('the list is too far behind the chain')
  const since = head - WEEK,
    again = before ? before.head - AGAIN : since
  const [read, fresh] = await Promise.all([
    before ? source.entries(again) : source.newest(since),
    source.events(again, head),
  ])
  let entries = [
    ...(before?.entries.filter((e) => e.block < again) ?? []),
    ...read.filter((e) => e.block <= head),
  ].sort((a, b) => a.tree - b.tree || a.place - b.place)
  // Finished trees that we know already need not be hashed again.
  if (!before) {
    const needed = new Set(entries.filter((e) => e.block >= since || !finished[e.tree]).map((e) => e.tree))
    if (entries.some((e) => needed.has(e.tree))) entries = entries.filter((e) => needed.has(e.tree))
  }
  const base: Base = before?.base ?? { tree: entries[0]?.tree ?? 0, length: 0, edge: [], block: 0 },
    newest = entries.at(-1)?.tree ?? base.tree

  const roots = Array.from({ length: newest }, (_, i) => finished[i] ?? before?.roots[i])
  for (let tree = base.tree; tree <= newest; tree++) {
    const own = entries.filter((e) => e.tree === tree),
      [edge, start] = tree === base.tree ? [base.edge, base.length] : [[], 0],
      length = start + own.length
    if (own.some((e, i) => e.place !== start + i)) throw new Error('there is a gap in the entries')
    if (tree < newest && length < FULL - EMPTY)
      throw new Error('a tree ended too early, so entries are missing')
    const root = rootWith(
        edge,
        start,
        own.map((e) => e.hash),
      ),
      known = roots[tree]
    if (tree < newest && known && (known[0] !== length || known[1] !== hex(root)))
      throw new Error('a finished tree has another root than before')
    if (!(await source.knows(tree, root))) throw new Error('the contract does not know this root')
    if (tree < newest) roots[tree] = [length, hex(root)]
  }
  if (roots.some((r) => !r)) throw new Error('the root of an earlier tree is missing')

  const merge = <T extends { blockNumber: number }>(old: T[] | undefined, now: T[]) => [
    ...(old ?? []).filter((e) => e.blockNumber < again && e.blockNumber >= since),
    ...now,
  ]
  const events: Events = {
    commitmentEvents: merge(before?.events.commitmentEvents, fresh.commitmentEvents).sort(
      (a, b) => a.treeNumber - b.treeNumber || a.startPosition - b.startPosition,
    ),
    nullifierEvents: merge(before?.events.nullifierEvents, fresh.nullifierEvents),
    unshieldEvents: merge(before?.events.unshieldEvents, fresh.unshieldEvents),
  }
  const told = events.commitmentEvents.flatMap((e) =>
    e.commitments.map(
      (c, i) => `${e.treeNumber}/${e.startPosition + i}/${e.blockNumber}/${BigInt(`0x${c.hash}`)}`,
    ),
  )
  // The first round after a pause of more than a week knows fewer events than it needs, and is refused here as well.
  const meant = entries
    .filter((e) => e.block >= since)
    .map((e) => `${e.tree}/${e.place}/${e.block}/${e.hash}`)
  if (told.length !== meant.length || told.some((t, i) => t !== meant[i]))
    throw new Error('the events do not fit the entries')

  const kept = entries.filter((e) => e.block >= since),
    next = moveBase(base, entries, since),
    all = roots as Finished[]
  const make = (block: number) => cutFile(next, kept, events, block, all)
  return { head, base: next, entries: kept, events, roots: all, day: make(head - DAY), week: make(since) }
}
