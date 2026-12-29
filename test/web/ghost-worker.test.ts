import { startKit } from '../../src/ghost/kit.ts'
import { caller } from '../../web/beside.ts'

vi.mock('@railgun-community/wallet', () => ({}))
vi.mock('@railgun-community/shared-models', () => ({}))
vi.mock('@railgun-community/engine', () => ({}))
vi.mock('snarkjs', () => ({}))
vi.mock('memdown', () => ({ default: {} }))
vi.mock('../../src/ghost/railgunFile.ts', () => ({ readGhostFile: (x: unknown) => x }))
vi.mock('../../src/ghost/kit.ts', () => ({ startKit: vi.fn(), WETH: '0x' }))

const HISTORY = { tree: 1, from: 2, head: 3, crowd: [['0x1', '5', 6]], events: 'six megabytes', edge: [] }
let page: ReturnType<typeof caller>, ports: MessagePort[]
beforeEach(async () => {
  vi.resetModules()
  const { port1, port2 } = new MessageChannel()
  ports = [port1, port2]
  vi.stubGlobal('self', port1)
  vi.mocked(startKit).mockResolvedValue({
    open: async () => ({
      address: '0zk',
      adapt: '0xa',
      balance: async (news: (x: bigint) => void) => {
        news(4n)
        return { spendable: 4n }
      },
      close: async () => {},
    }),
  } as never)
  page = caller(Object.assign(port2, { terminate() {}, onerror: null }) as never)
  await import('../../web/ghost.worker.ts')
})
afterEach(() => {
  ports.forEach((p) => p.close())
  vi.unstubAllGlobals()
})

test('the history stays in the worker, the page gets only what the screen shows', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(HISTORY)),
  )
  expect(await page.ask('start', ['https://node.example'])).toEqual({
    tree: 1,
    from: 2,
    head: 3,
    crowd: HISTORY.crowd,
  })
  expect(vi.mocked(startKit).mock.lastCall![1]).toMatchObject({ file: HISTORY, node: 'https://node.example' })
  expect(await page.ask('open', [{ spend: '0x1', view: '0x2' }])).toEqual({ address: '0zk', adapt: '0xa' })
  const heard: unknown[] = []
  expect(await page.ask('balance', [], (x) => heard.push(x))).toEqual({ spendable: 4n })
  expect(heard).toEqual([4n])
})
test('without a history it says so, and nothing opens', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 503 })),
  )
  await expect(page.ask('start', ['x'])).rejects.toThrow('the history is not ready')
  await expect(page.ask('balance')).rejects.toThrow()
})
