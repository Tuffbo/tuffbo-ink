import { keccak256, stringToHex } from 'viem'
import { poseidon2 } from 'poseidon-lite/poseidon2'

/** The size of one Railgun tree. When it is full, the contract starts a new one. */
export const DEPTH = 16,
  FULL = 2 ** DEPTH
const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n

/** One hash of a tree: its level (0 is the entries), its place there, and 64 hexadecimal characters. */
export type Edge = [level: number, index: number, hash: string][]

/** Hashes of parts of the tree in which nothing was entered yet, one for each level. */
export const zeros = [BigInt(keccak256(stringToHex('Railgun'))) % FIELD]
for (let level = 0; level < DEPTH; level++) zeros.push(poseidon2([zeros[level]!, zeros[level]!]))

/** The few hashes that are needed to add entries after these ones, instead of all entries. */
export function edgeOf(leaves: bigint[]): Edge {
  if (leaves.length > FULL) throw new Error('more entries than a full tree can hold')
  const edge: Edge = []
  for (let level = 0, row = leaves; row.length; level++) {
    if (row.length % 2) edge.push([level, row.length - 1, row.at(-1)!.toString(16).padStart(64, '0')])
    row = Array.from({ length: row.length >> 1 }, (_, i) => poseidon2([row[2 * i]!, row[2 * i + 1]!]))
  }
  return edge
}

/** The left neighbours on each level after `newer` was added to a tree of which only the edge is known. */
function extend(edge: Edge, length: number, newer: bigint[]): (bigint | undefined)[] {
  const left: (bigint | undefined)[] = []
  for (const [level, index, hash] of edge) {
    if (left[level] !== undefined || !((length >> level) & 1) || index !== (length >> level) - 1)
      throw new Error('this edge does not belong to a tree of that length')
    left[level] = BigInt(`0x${hash}`)
  }
  for (let level = 0; level <= DEPTH; level++)
    if ((length >> level) & 1 && left[level] === undefined) throw new Error('the edge is not complete')
  if (length + newer.length > FULL) throw new Error('the tree is full')
  let count = length
  for (const leaf of newer) {
    let node = leaf,
      level = 0
    for (; (count >> level) & 1; level++) node = poseidon2([left[level]!, node])
    left[level] = node
    count++
  }
  return left
}

/** The edge after more entries were added. */
export function grow(edge: Edge, length: number, newer: bigint[]): Edge {
  const left = extend(edge, length, newer),
    count = length + newer.length
  return left.flatMap((hash, level): Edge =>
    (count >> level) & 1 ? [[level, (count >> level) - 1, hash!.toString(16).padStart(64, '0')]] : [],
  )
}

/** The root of a tree with `length` entries, of which only the edge is known, after `newer` was added. */
export function rootWith(edge: Edge, length: number, newer: bigint[]): bigint {
  const left = extend(edge, length, newer),
    count = length + newer.length
  if (count === FULL) return left[DEPTH]!
  let root = zeros[0]!
  for (let level = 0; level < DEPTH; level++)
    root = (count >> level) & 1 ? poseidon2([left[level]!, root]) : poseidon2([root, zeros[level]!])
  return root
}
