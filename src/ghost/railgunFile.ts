import { FULL, grow, type Edge } from './edge.ts'

/** One entry in a tree of Railgun. */
export type Entry = { tree: number; place: number; block: number; hash: bigint }
/** Events in the form of the Railgun kit. Only the fields that we use are named. */
export type Events = {
  commitmentEvents: {
    txid: string
    treeNumber: number
    startPosition: number
    blockNumber: number
    commitments: { hash: string }[]
  }[]
  nullifierEvents: { txid: string; nullifier: string; treeNumber: number; blockNumber: number }[]
  unshieldEvents: { txid: string; blockNumber: number }[]
}
/** A tree that gets no more entries. Some end a little before they are full. */
export type Finished = [length: number, root: string]
/** The list of private transactions up to a point: the edge of its newest tree, and the last entry with its verification hash. */
export type ListPart = { tree: number; length: number; edge: Edge; after: string; hash: string }
/** What the kit needs to go on from a block: the trees before, the edge of the tree at that block, and all events since then. */
export type RailgunFile = {
  tree: number
  length: number
  edge: Edge
  roots: Finished[]
  from: number
  events: Events
}

/** One deposit of ETH: the wallet, what went in after the fee, and the block. */
export type CrowdRow = [who: string, value: string, block: number]
/** What the server hands out. `head` is the block up to which it is complete. */
export type GhostFile = RailgunFile & { head: number; list: ListPart; crowd: CrowdRow[] }

/** The newest tree as it was before `block`. */
export type Base = { tree: number; length: number; edge: Edge; block: number }

/** Moves the base on to a later block. `entries` begin where the base ends. */
export function moveBase(base: Base, entries: Entry[], block: number): Base {
  let { tree, length, edge } = base
  const old = entries.filter((e) => e.block < block),
    next = entries[old.length]
  for (let rest = old; rest.length;) {
    const own = rest.filter((e) => e.tree === rest[0]!.tree)
    if (own[0]!.tree !== tree) {
      tree = own[0]!.tree
      length = 0
      edge = []
    }
    edge = grow(
      edge,
      length,
      own.map((e) => e.hash),
    )
    length += own.length
    rest = rest.slice(own.length)
  }
  return next && next.tree !== tree
    ? { tree: next.tree, length: 0, edge: [], block }
    : { tree, length, edge, block }
}

/** Everything before `block` becomes an edge, and the rest stays whole. Null if we do not know that much. The same for every visitor. */
export function cutFile(
  base: Base,
  entries: Entry[],
  events: Events,
  block: number,
  roots: Finished[],
): RailgunFile | null {
  if (block < base.block) return null
  const { tree, length, edge } = moveBase(base, entries, block),
    since = <T extends { blockNumber: number }>(list: T[]) => list.filter((e) => e.blockNumber >= block)
  return {
    tree,
    length,
    edge,
    roots: roots.slice(0, tree),
    from: block,
    events: {
      commitmentEvents: since(events.commitmentEvents),
      nullifierEvents: since(events.nullifierEvents),
      unshieldEvents: since(events.unshieldEvents),
    },
  }
}

const whole = (n: unknown, most: number): n is number =>
  Number.isInteger(n) && (n as number) >= 0 && (n as number) <= most
const isHash = (h: unknown) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)
const revive = (value: unknown): unknown =>
  typeof value === 'string' && /^BIG\d+$/.test(value)
    ? BigInt(value.slice(3))
    : Array.isArray(value)
      ? value.map(revive)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v)]))
        : value

/**
 * Checks the form, and that no entry is missing between the edge and the end. Whether the hashes are true is decided by the
 * contract, when the kit compares the root. What the hashes do not cover comes from the contract's own events, see railgunSource.ts.
 */
export function readFile(raw: unknown): RailgunFile {
  const f = raw as Partial<RailgunFile> | null,
    e = f?.events
  const good =
    f &&
    whole(f.tree, 10_000) &&
    whole(f.length, FULL) &&
    whole(f.from, 1e9) &&
    Array.isArray(f.roots) &&
    f.roots.length === f.tree &&
    f.roots.every((r) => Array.isArray(r) && whole(r[0], FULL) && isHash(r[1])) &&
    Array.isArray(f.edge) &&
    f.edge.every(
      (x) =>
        Array.isArray(x) &&
        whole(x[0], 16) &&
        ((f.length! >> x[0]) & 1) === 1 &&
        x[1] === (f.length! >> x[0]) - 1 &&
        isHash(x[2]),
    ) &&
    Array.isArray(e?.commitmentEvents) &&
    Array.isArray(e.nullifierEvents) &&
    Array.isArray(e.unshieldEvents)
  if (!good) throw new Error('the history has a wrong form')
  const { from } = f as RailgunFile,
    events = e as Events,
    late = (x: { txid?: unknown; blockNumber?: unknown } | null) =>
      typeof x?.txid === 'string' && whole(x.blockNumber, 1e9) && x.blockNumber >= from
  let tree = f.tree!,
    place = f.length!
  for (const c of events.commitmentEvents) {
    if (c?.treeNumber === tree + 1) {
      tree++
      place = 0
    }
    if (
      !late(c) ||
      c.treeNumber !== tree ||
      c.startPosition !== place ||
      !Array.isArray(c.commitments) ||
      !c.commitments.every((x) => isHash(x?.hash))
    )
      throw new Error('the history has a wrong entry')
    place += c.commitments.length
  }
  if (
    !events.nullifierEvents.every(
      (n) => late(n) && whole(n.treeNumber, 10_000) && typeof n.nullifier === 'string',
    ) ||
    !events.unshieldEvents.every(late)
  )
    throw new Error('the history has a wrong event')
  return revive(f) as RailgunFile
}
/** Reads the whole answer of the server. */
export function readGhostFile(raw: unknown): GhostFile {
  const f = readFile(raw) as GhostFile,
    l = f.list
  if (
    !whole(f.head, 1e9) ||
    f.head < f.from ||
    !l ||
    !whole(l.tree, 10_000) ||
    !whole(l.length, FULL) ||
    !/^0x[0-9a-f]+$/.test(l.after) ||
    !/^0x[0-9a-f]{64}$/.test(l.hash) ||
    !Array.isArray(l.edge) ||
    !l.edge.every((x) => Array.isArray(x) && whole(x[0], 16) && isHash(x[2])) ||
    !Array.isArray(f.crowd) ||
    !f.crowd.every(
      (c) => Array.isArray(c) && /^0x[0-9a-fA-F]{40}$/.test(c[0]) && /^\d+$/.test(c[1]) && whole(c[2], 1e9),
    )
  )
    throw new Error('the history has a wrong form')
  return f
}
/** The kit uses numbers without an upper limit, which JSON does not know. */
export const writeFile = (file: RailgunFile | GhostFile): string =>
  JSON.stringify(file, (_, v) => (typeof v === 'bigint' ? `BIG${v}` : v))
