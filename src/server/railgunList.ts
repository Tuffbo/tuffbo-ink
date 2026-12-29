import { hexToBigInt, type Hex } from 'viem'
import { poseidon13 } from 'poseidon-lite/poseidon13'
import { poseidon3 } from 'poseidon-lite/poseidon3'
import { FULL, grow, rootWith, zeros } from '../ghost/edge.ts'
import type { ListPart } from '../ghost/railgunFile.ts'

/** One private transaction in the public list. The approval server needs this list before a change can be spent again. */
export type Listed = {
  id: string
  nullifiers: string[]
  commitments: string[]
  boundParamsHash: string
  blockNumber: string | number
  utxoTreeIn: string | number
  utxoTreeOut: string | number
  utxoBatchStartPositionOut: string | number
  verificationHash: string
}
type Kept = { id: string; hash: bigint; block: number; verificationHash: string }
/** The edge up to a point that was confirmed before, and every entry since then. */
export type Known = { base: ListPart; entries: Kept[] }
export type ListSource = {
  /** All entries after this one, in their order. */
  after(id: string): Promise<Listed[]>
  /** How far the approval server has confirmed the list, and the root of the tree up to there. */
  validated(): Promise<{ index: number; root: bigint }>
}

/** The hash of an entry, made in the same way as in the kit. */
export function leafOf(x: Omit<Listed, 'id' | 'blockNumber' | 'verificationHash'>): bigint {
  const thirteen = (list: string[]) =>
    poseidon13(
      Array.from({ length: 13 }, (_, i) => (list[i] === undefined ? zeros[0]! : hexToBigInt(list[i] as Hex))),
    )
  const id = poseidon3([
    thirteen(x.nullifiers),
    thirteen(x.commitments),
    hexToBigInt(x.boundParamsHash as Hex),
  ])
  return poseidon3([
    id,
    BigInt(x.utxoTreeIn),
    BigInt(x.utxoTreeOut) * BigInt(FULL) + BigInt(x.utxoBatchStartPositionOut),
  ])
}

/** Puts entries into the edge. A full tree is closed, and the next one starts empty. */
function close(base: ListPart, entries: Kept[]): ListPart {
  let { tree, length, edge, after, hash } = base
  for (let rest = entries; rest.length;) {
    const part = rest.slice(0, FULL - length),
      last = part.at(-1)!
    edge = grow(
      edge,
      length,
      part.map((e) => e.hash),
    )
    length += part.length
    after = last.id
    hash = last.verificationHash
    if (length === FULL) {
      tree++
      length = 0
      edge = []
    }
    rest = rest.slice(part.length)
  }
  return { tree, length, edge, after, hash }
}

/** The edge before this block. The kit reads the rest of the list by itself. */
export const partOf = ({ base, entries }: Known, block: number): ListPart =>
  close(
    base,
    entries.filter((e) => e.block < block),
  )

/** Reads what is new, up to the point that the approval server confirms. Throws if the lists differ. Entries before `keepFrom` move into the edge. */
export async function advance(source: ListSource, known: Known, keepFrom = 0): Promise<Known> {
  const good = await source.validated(),
    have = known.base.tree * FULL + known.base.length + known.entries.length,
    missing = good.index + 1 - have
  if (missing < 0) return known
  const fresh = missing ? await source.after(known.entries.at(-1)?.id ?? known.base.after) : []
  if (fresh.length < missing) throw new Error('the public list is behind the approval server')
  const entries = [
    ...known.entries,
    ...fresh.slice(0, missing).map((x) => ({
      id: x.id,
      hash: leafOf(x),
      block: Number(x.blockNumber),
      verificationHash: x.verificationHash,
    })),
  ]
  const tree = Math.floor(good.index / FULL),
    skipped = (tree - known.base.tree) * FULL - known.base.length
  const root =
    skipped > 0
      ? rootWith(
          [],
          0,
          entries.slice(skipped).map((e) => e.hash),
        )
      : rootWith(
          known.base.edge,
          known.base.length,
          entries.map((e) => e.hash),
        )
  if (root !== good.root) throw new Error('our list is not the one of the approval server')
  const old = entries.filter((e) => e.block < keepFrom)
  return { base: close(known.base, old), entries: entries.slice(old.length) }
}
