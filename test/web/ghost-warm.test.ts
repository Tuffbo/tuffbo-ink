import type { Mock } from 'vitest'
import type { Keys } from '../../src/shadow/oneTime.ts'
import { serve, type Side } from '../../web/beside.ts'

const KEYS = { spend: '0x1', view: '0x2' } as Keys,
  FILE = { tree: 1, from: 2, head: 3, crowd: [] }
let ghost: typeof import('../../web/ghost.ts'), workers: FakeWorker[], start: Mock<(node: string) => unknown>

/** Stands for the browser's worker. What runs in it is our own message code with answers of this test. */
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: unknown = null
  terminate = vi.fn()
  opened = vi.fn()
  side: Side = {
    onmessage: null,
    postMessage: (data) => queueMicrotask(() => this.onmessage?.({ data: structuredClone(data) })),
  }
  constructor() {
    workers.push(this)
    serve(this.side, {
      start,
      open: (keys: Keys) => {
        this.opened(keys)
        return { address: '0zk', adapt: '0xa' }
      },
      balance: (news: (x: bigint) => void) => {
        news(7n)
        return { spendable: 7n }
      },
      quote: (...given: unknown[]) => given.slice(0, 2),
    })
  }
  postMessage(data: unknown) {
    queueMicrotask(() => this.side.onmessage?.({ data: structuredClone(data) }))
  }
}
beforeEach(async () => {
  vi.resetModules()
  vi.useRealTimers()
  workers = []
  start = vi.fn(() => FILE)
  vi.stubGlobal('Worker', FakeWorker)
  ghost = await import('../../web/ghost.ts')
})
afterEach(() => vi.unstubAllGlobals())

test('what was started while the user signed is used, not started again', async () => {
  ghost.warmUp()
  ghost.warmUp()
  await ghost.openGhost(KEYS)
  expect(workers).toHaveLength(1)
  expect(workers[0]!.opened).toHaveBeenCalledWith(KEYS)
})
test('it opens without a warm start too, and the kit answers from beside the page', async () => {
  const { file, kit } = await ghost.openGhost(KEYS)
  expect(file).toEqual(FILE)
  expect([kit.address, kit.adapt]).toEqual(['0zk', '0xa'])
  const heard: bigint[] = []
  expect(await kit.balance((all) => heard.push(all))).toEqual({ spendable: 7n })
  expect(heard).toEqual([7n])
  expect(await kit.quote(1n, '0xb', [], 2n)).toEqual([1n, '0xb'])
})
test('a start that failed is ended and not used again', async () => {
  start.mockRejectedValueOnce(new Error('x'))
  ghost.warmUp()
  await expect(ghost.openGhost(KEYS)).rejects.toThrow('x')
  await ghost.openGhost(KEYS)
  expect(workers).toHaveLength(2)
  expect(workers.map((w) => w.terminate.mock.calls.length)).toEqual([1, 0])
})
test('a history from long ago is thrown away', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  ghost.warmUp()
  vi.setSystemTime(Date.now() + 11 * 60_000)
  await ghost.openGhost(KEYS)
  expect(workers.map((w) => w.terminate.mock.calls.length)).toEqual([1, 0])
})
test('closing ends the worker, and the keys go with it', async () => {
  const first = await ghost.openGhost(KEYS)
  await first.kit.close()
  expect(workers[0]!.terminate).toHaveBeenCalled()
  await expect(first.kit.balance()).rejects.toThrow()
  await ghost.openGhost(KEYS)
  expect(workers).toHaveLength(2)
})
