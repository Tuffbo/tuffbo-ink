import { edgeOf, FULL, grow, rootWith } from '../src/ghost/edge.ts'
import {
  cutFile,
  readFile,
  writeFile,
  type Base,
  type Entry,
  type Events,
  type Finished,
} from '../src/ghost/railgunFile.ts'
import { refresh, type Source, type State } from '../src/server/railgunHistory.ts'

const DAY = 7_200,
  ROOTS = Array.from({ length: 5 }, (_, i): Finished => [FULL - (i === 1 ? 2 : 0), String(i).repeat(64)])
const entry = (tree: number, place: number, block: number): Entry => ({
  tree,
  place,
  block,
  hash: BigInt(tree * 100_000 + place + 1),
})
const eventsOf = (list: Entry[]): Events => ({
  commitmentEvents: list.map((e) => ({
    txid: 'aa',
    treeNumber: e.tree,
    startPosition: e.place,
    blockNumber: e.block,
    commitments: [{ hash: e.hash.toString(16).padStart(64, '0') }],
  })),
  nullifierEvents: list.map((e) => ({
    txid: 'aa',
    nullifier: 'bb',
    treeNumber: e.tree,
    blockNumber: e.block,
  })),
  unshieldEvents: [],
})
const hashes = (list: Entry[]) => list.map((e) => e.hash),
  rootOf = (list: Entry[]) => rootWith([], 0, hashes(list)),
  hex = (n: bigint) => n.toString(16).padStart(64, '0')
/** A tree that lacks only `free` entries. Every level that is set has the same hash, so nothing needs to be computed. */
const nearlyFull = (tree: number, free: number, block: number): Base => ({
  tree,
  length: FULL - free,
  block,
  edge: Array.from({ length: 16 }, (_, level) => level)
    .filter((level) => ((FULL - free) >> level) & 1)
    .map((level) => [level, ((FULL - free) >> level) - 1, hex(5n)]),
})

describe('the file for the visitors', () => {
  const all = Array.from({ length: 30 }, (_, i) => entry(3, i, 1000 + i)),
    base: Base = { tree: 3, length: 0, edge: [], block: 1000 }
  test('holds the edge before a block and everything after it', () => {
    const file = cutFile(base, all, eventsOf(all), 1020, ROOTS)!
    expect(file).toMatchObject({
      tree: 3,
      length: 20,
      edge: edgeOf(hashes(all.slice(0, 20))),
      roots: ROOTS.slice(0, 3),
      from: 1020,
    })
    expect(file.events.commitmentEvents).toHaveLength(10)
    expect(file.events.nullifierEvents).toHaveLength(10)
  })
  test('goes on in the next tree when one has ended', () => {
    const start = nearlyFull(3, 4, 9),
      list = [
        ...Array.from({ length: 4 }, (_, i) => entry(3, FULL - 4 + i, 10 + i)),
        entry(4, 0, 14),
        entry(4, 1, 15),
      ]
    const file = cutFile(start, list, eventsOf(list), 12, ROOTS)!
    expect(file).toMatchObject({
      tree: 3,
      length: FULL - 2,
      edge: grow(start.edge, start.length, hashes(list.slice(0, 2))),
    })
    expect(file.events.commitmentEvents.map((e) => e.treeNumber)).toEqual([3, 3, 4, 4])
    expect(cutFile(start, list, eventsOf(list), 14, ROOTS)).toMatchObject({ tree: 4, length: 0, edge: [] })
  })
  test('a cut before the known part gives no file', () =>
    expect(cutFile(base, all, eventsOf(all), 900, ROOTS)).toBeNull())
  test('survives the way through text, also with large numbers', () => {
    const file = {
      ...cutFile(base, all, eventsOf(all), 1020, ROOTS)!,
      events: {
        ...eventsOf(all.slice(20)),
        unshieldEvents: [{ txid: 'a', amount: 5n, blockNumber: 1021 } as never],
      },
    }
    expect(readFile(JSON.parse(writeFile(file)))).toEqual(file)
  })
  const good = () => JSON.parse(writeFile(cutFile(base, all, eventsOf(all), 1020, ROOTS)!))
  test.each([
    ['nothing', () => null],
    ['an empty one', () => ({})],
    ['a missing root', () => ({ ...good(), roots: [] })],
    ['a wrong edge', () => ({ ...good(), edge: [[0, 1, 'zz']] })],
    ['no events', () => ({ ...good(), events: {} })],
    [
      'an entry in the wrong place',
      () => {
        const f = good()
        f.events.commitmentEvents[1].startPosition = 7
        return f
      },
    ],
    [
      'an entry before the cut',
      () => {
        const f = good()
        f.events.commitmentEvents[0].blockNumber = 3
        return f
      },
    ],
    [
      'an entry without a hash',
      () => {
        const f = good()
        f.events.commitmentEvents[0].commitments = [{}]
        return f
      },
    ],
    [
      'a nullifier without its tree',
      () => {
        const f = good()
        f.events.nullifierEvents[0].treeNumber = 'x'
        return f
      },
    ],
  ])('a file with %s is refused', (_, bad) => expect(() => readFile(bad())).toThrow('history'))
})

describe('the server', () => {
  const all = Array.from({ length: 40 }, (_, i) => entry(5, i, 100_000 + i * 3_000)),
    last = all.at(-1)!.block
  const source = (
    list: Entry[],
    valid = (tree: number, root: bigint) => tree === 5 && root === rootOf(list),
  ): Source => ({
    head: async () => ({ chain: last + 100, indexed: last + 90 }),
    newest: async () => list,
    entries: async (from) => list.filter((e) => e.block >= from),
    events: async (from, to) => eventsOf(list.filter((e) => e.block >= from && e.block <= to)),
    knows: async (tree, root) => valid(tree, root),
  })
  test('makes a day and a week after the root was found in the contract', async () => {
    const state = await refresh(source(all), undefined, ROOTS)
    expect(state.head).toBe(last + 90)
    expect(state.day!.events.commitmentEvents.length).toBe(
      all.filter((e) => e.block >= last + 90 - DAY).length,
    )
    expect(state.week!.length).toBeLessThan(state.day!.length)
    expect(state.day!.edge).toEqual(edgeOf(hashes(all.slice(0, state.day!.length))))
  })
  test('a root that the contract does not know is never published', async () => {
    await expect(
      refresh(
        source(all, () => false),
        undefined,
        ROOTS,
      ),
    ).rejects.toThrow('contract')
  })
  test('a gap in the entries is never published', async () => {
    await expect(
      refresh(
        source(
          all.filter((e) => e.place !== 35),
          () => true,
        ),
        undefined,
        ROOTS,
      ),
    ).rejects.toThrow('gap')
    await expect(
      refresh(
        source(
          all.filter((e) => e.place !== 3),
          () => true,
        ),
        undefined,
        ROOTS,
      ),
    ).rejects.toThrow('gap')
  })
  test('a list that is far behind the chain is not published as the present', async () => {
    await expect(
      refresh(
        { ...source(all), head: async () => ({ chain: last + 1000, indexed: last + 90 }) },
        undefined,
        ROOTS,
      ),
    ).rejects.toThrow('behind')
  })
  test('entries after the common block are left for the next round', async () => {
    const list = [...all, entry(5, 40, last + 95)]
    expect(
      (await refresh({ ...source(all), newest: async () => list }, undefined, ROOTS)).entries.at(-1)!.place,
    ).toBe(39)
  })
  test('events that do not fit the entries are never published', async () => {
    const good = source(all),
      spoil = (how: (e: Events) => void): Source => ({
        ...good,
        events: async (from, to) => {
          const e = await good.events(from, to)
          how(e)
          return e
        },
      })
    await expect(
      refresh(
        spoil((e) => {
          e.commitmentEvents.at(-1)!.commitments[0]!.hash = '7'
        }),
        undefined,
        ROOTS,
      ),
    ).rejects.toThrow('events')
    await expect(
      refresh(
        spoil((e) => {
          e.commitmentEvents.splice(2, 1)
        }),
        undefined,
        ROOTS,
      ),
    ).rejects.toThrow('events')
    await expect(
      refresh(
        spoil((e) => {
          e.commitmentEvents.pop()
        }),
        undefined,
        ROOTS,
      ),
    ).rejects.toThrow('events')
  })
  test('without the roots of all earlier trees nothing is published', async () => {
    await expect(refresh(source(all), undefined, ROOTS.slice(0, 4))).rejects.toThrow('earlier')
  })

  const start = nearlyFull(5, 3, 100_000),
    end = (n: number) => [
      ...Array.from({ length: n }, (_, i) => entry(5, FULL - 3 + i, 150_000 + i)),
      entry(6, 0, 160_000),
      entry(6, 1, 160_100),
    ]
  const before = (n: number): [Source, State] => [
    { ...source(end(n), () => true), head: async () => ({ chain: 160_200, indexed: 160_200 }) },
    { head: 149_000, base: start, entries: [], events: eventsOf([]), roots: ROOTS, day: null, week: null },
  ]
  test('a tree counts as finished when the next one starts, also if it ends a little early', async () => {
    const [s, b] = before(2),
      state = await refresh(s, b, ROOTS)
    expect(state.day).toMatchObject({ tree: 6, length: 0, edge: [] })
    expect(state.day!.roots[5]).toEqual([
      FULL - 1,
      hex(rootWith(start.edge, start.length, hashes(end(2).slice(0, 2)))),
    ])
  })
  test('a tree that ends much too early has entries that we did not see', async () => {
    const [s, b] = before(0)
    await expect(refresh(s, { ...b, base: nearlyFull(5, 200, 100_000) }, ROOTS)).rejects.toThrow('early')
  })
  test('the root of a finished tree that we wrote down can not be replaced', async () => {
    const [s, b] = before(3)
    await expect(refresh(s, b, [...ROOTS, [FULL, '9'.repeat(64)]])).rejects.toThrow('another root')
  })
  test('goes on from what it knows, and replaces the newest blocks, which can still change', async () => {
    const early = await refresh(
      {
        ...source(all.slice(0, 38)),
        head: async () => ({ chain: all[37]!.block + 10, indexed: all[37]!.block + 10 }),
      },
      undefined,
      ROOTS,
    )
    const list = [...all.slice(0, 37), { ...all[37]!, hash: 999n }, ...all.slice(38)],
      next = source(list),
      asked: number[] = []
    const state = await refresh(
      {
        ...next,
        newest: async () => {
          throw new Error('not again')
        },
        entries: (from) => {
          asked.push(from)
          return next.entries(from)
        },
      },
      early,
      ROOTS,
    )
    expect(asked[0]).toBeGreaterThan(all[30]!.block)
    expect(state.week).toEqual((await refresh(next, undefined, ROOTS)).week)
  })
})
