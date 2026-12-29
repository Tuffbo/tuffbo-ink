import { caller, serve, type Side } from '../../web/beside.ts'

/** A page and a worker that are joined by a real message channel, so everything is copied as in a browser. */
function joined(handlers: Parameters<typeof serve>[1]) {
  const { port1, port2 } = new MessageChannel()
  serve(port1 as unknown as Side, handlers)
  const worker = Object.assign(port2, { terminate: vi.fn(() => port2.close()), onerror: null })
  opened.push(port1, port2)
  return { worker, page: caller(worker as never) }
}
const opened: MessagePort[] = []
afterEach(() => opened.splice(0).forEach((p) => p.close()))

test('each answer reaches its own question, also when a later one is ready first', async () => {
  const { page } = joined({
    wait: async (ms: number) => {
      await new Promise((r) => setTimeout(r, ms))
      return BigInt(ms)
    },
  })
  expect(await Promise.all([page.ask('wait', [30]), page.ask('wait', [1])])).toEqual([30n, 1n])
})
test('news arrives before the answer', async () => {
  const { page } = joined({
    read: async (_: number, news: (x: unknown) => void) => {
      news(5n)
      return 'done'
    },
  })
  const heard: unknown[] = []
  expect(await page.ask('read', [1], (x) => heard.push(x))).toBe('done')
  expect(heard).toEqual([5n])
})
test('an error comes back with its message', async () => {
  const { page } = joined({
    fail: () => {
      throw new Error('no luck')
    },
  })
  await expect(page.ask('fail')).rejects.toThrow('no luck')
})
test('an answer that can’t be copied is an error, not silence', async () => {
  const { page } = joined({ odd: () => () => {} })
  await expect(page.ask('odd')).rejects.toThrow()
})
test('a question that nobody knows is an error', async () => {
  const { page } = joined({})
  await expect(page.ask('toString')).rejects.toThrow('toString')
})
test('nobody waits for a worker that was ended or that broke', async () => {
  const never = { never: () => new Promise(() => {}) },
    a = joined(never),
    b = joined(never)
  const first = a.page.ask('never'),
    second = b.page.ask('never')
  a.page.end()
  ;(b.worker as any).onerror(new Event('error'))
  await expect(first).rejects.toThrow()
  await expect(second).rejects.toThrow()
  await expect(a.page.ask('never')).rejects.toThrow()
  await expect(b.page.ask('never')).rejects.toThrow()
  expect(a.worker.terminate).toHaveBeenCalled()
  expect(b.worker.terminate).toHaveBeenCalled()
})
