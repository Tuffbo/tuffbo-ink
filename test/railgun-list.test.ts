import { edgeOf, FULL, rootWith } from '../src/ghost/edge.ts'
import { advance, leafOf, partOf, type Known, type Listed } from '../src/server/railgunList.ts'
import real from './fixtures-railgun-list.json' with { type: 'json' }

test.each(real)('an entry gets the same hash as in the kit %#', ({ entry, hash }) =>
  expect(leafOf(entry).toString(16).padStart(64, '0')).toBe(hash),
)

const listed = (n: number): Listed =>
  ({
    ...real[0]!.entry,
    id: `0x${n.toString(16).padStart(4, '0')}`,
    blockNumber: String(1000 + n),
    verificationHash: `0x${String(n).repeat(3)}`,
  }) as Listed
const list = Array.from({ length: 12 }, (_, i) => listed(i + 1)),
  hashes = list.map((x) => leafOf(x))
const start: Known = {
  base: { tree: 2, length: 3, edge: edgeOf([1n, 2n, 3n]), after: '0x0000', hash: '0xaa' },
  entries: [],
}
const root = (n: number) => rootWith(edgeOf([1n, 2n, 3n]), 3, hashes.slice(0, n))
const service = (validated: number, answer = root(validated - 3)) => ({
  after: async (id: string) => list.filter((x) => x.id > id),
  validated: async () => ({ index: 2 * FULL + validated - 1, root: answer }),
})

test('new entries are taken only up to the point that the approval server confirms', async () => {
  const known = await advance(service(10), start)
  expect(known.entries).toHaveLength(7)
})
test('a list with another root than the one of the approval server is refused', async () => {
  await expect(advance(service(10, 5n), start)).rejects.toThrow('list')
})
test('a list that is behind the approval server is not used', async () => {
  await expect(advance(service(30, 5n), start)).rejects.toThrow('behind')
})
test('the part before a block becomes an edge, with the hash of the entry before the rest', async () => {
  const known = await advance(service(15), start)
  expect(partOf(known, 1005)).toEqual({
    tree: 2,
    length: 7,
    edge: edgeOf([1n, 2n, 3n, ...hashes.slice(0, 4)]),
    after: list[3]!.id,
    hash: list[3]!.verificationHash,
  })
  expect(partOf(known, 900)).toEqual(start.base)
  expect(partOf(known, 9000)!.length).toBe(15)
})
test('a full tree goes on in the next one', async () => {
  const nearly: Known = { base: { ...start.base, length: FULL - 1, edge: edgeOf([]) }, entries: [] }
  // The edge of such a long tree: every level has one hash.
  nearly.base.edge = Array.from({ length: 16 }, (_, level) => [
    level,
    ((FULL - 1) >> level) - 1,
    5n.toString(16).padStart(64, '0'),
  ])
  const second = rootWith([], 0, hashes.slice(1, 4)),
    known = await advance(
      { after: service(3).after, validated: async () => ({ index: 3 * FULL + 2, root: second }) },
      nearly,
    )
  expect(known.entries).toHaveLength(4)
  expect(partOf(known, 1003)).toMatchObject({ tree: 3, length: 1, edge: edgeOf([hashes[1]!]) })
})
test('old entries move into the base, so that the memory does not grow', async () => {
  const known = await advance(service(15), start, 1008)
  expect(known.entries.every((e) => e.block >= 1008)).toBe(true)
  expect(partOf(known, 1010)).toEqual(partOf(await advance(service(15), start), 1010))
})
