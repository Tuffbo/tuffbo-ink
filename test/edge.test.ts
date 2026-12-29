import { keccak256, stringToHex } from 'viem'
import { poseidon2 } from 'poseidon-lite/poseidon2'
import { DEPTH, edgeOf, FULL, grow, rootWith } from '../src/ghost/edge.ts'

const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n
/** The whole tree, made in the slow and simple way. */
const slowRoot = (leaves: bigint[]) => {
  let row = leaves,
    zero = BigInt(keccak256(stringToHex('Railgun'))) % FIELD
  for (let level = 0; level < DEPTH; level++) {
    const up: bigint[] = []
    for (let i = 0; i < Math.max(row.length, 1); i += 2)
      up.push(poseidon2([row[i] ?? zero, row[i + 1] ?? zero]))
    row = up
    zero = poseidon2([zero, zero])
  }
  return row[0]!
}
const leaves = (n: number) => Array.from({ length: n }, (_, i) => BigInt(i + 1) ** 5n)

test.each([0, 1, 2, 3, 63, 64, 65])(
  'the edge and the newer entries give the root of the whole tree of %i entries, for every cut',
  (n) => {
    const all = leaves(n),
      root = slowRoot(all)
    for (let cut = 0; cut <= n; cut++)
      expect(rootWith(edgeOf(all.slice(0, cut)), cut, all.slice(cut))).toBe(root)
  },
)
test('the edge is small: one hash for each part of the tree that is complete', () => {
  expect(edgeOf(leaves(64)).map(([level, index]) => [level, index])).toEqual([[6, 0]])
  expect(edgeOf(leaves(65)).map(([level, index]) => [level, index])).toEqual([
    [0, 64],
    [6, 0],
  ])
  expect(edgeOf(leaves(3))[0]![2]).toMatch(/^[0-9a-f]{64}$/)
})
test('one wrong hash gives another root', () => {
  const all = leaves(7),
    edge = edgeOf(all.slice(0, 5)),
    wrong = edge.map(
      ([l, i, h], k) =>
        [l, i, k ? h : h.replace(/.$/, (c) => (c === '0' ? '1' : '0'))] as [number, number, string],
    )
  expect(rootWith(wrong, 5, all.slice(5))).not.toBe(slowRoot(all))
})
test('a missing or additional hash, and a tree with too many entries, are refused', () => {
  const edge = edgeOf(leaves(5))
  expect(() => rootWith(edge.slice(1), 5, [])).toThrow('edge')
  expect(() => rootWith(edge, 4, [])).toThrow('edge')
  expect(() => rootWith([[DEPTH, 0, '0'.repeat(64)]], FULL, [1n])).toThrow('full')
})
test('a full tree is its own root', () =>
  expect(rootWith([[DEPTH, 0, 77n.toString(16).padStart(64, '0')]], FULL, [])).toBe(77n))
test('an edge can grow without the entries before it', () => {
  const all = leaves(37)
  for (const cut of [0, 1, 8, 31, 36, 37])
    expect(grow(edgeOf(all.slice(0, cut)), cut, all.slice(cut))).toEqual(edgeOf(all))
})
