import { parseEther } from 'viem'
import { startKit, WETH } from '../src/ghost/kit.ts'
import type { Keys } from '../src/shadow/oneTime.ts'

const KEYS: Keys = { spend: `0x${'11'.repeat(32)}`, view: `0x${'22'.repeat(32)}` },
  FILE = {
    tree: 2,
    from: 900,
    length: 4,
    edge: [],
    events: {},
    roots: [
      [65_536, 'aa'],
      [65_536, 'bb'],
    ],
    list: { tree: 0, length: 1, edge: [], hash: 'cc', after: 'dd' },
  } as never
type Money = Record<string, bigint>

/** Plays the Railgun packages. `sorted` says what the balance looks like before and after the approval server was asked. */
function packages({
  before = {},
  after = before,
  silent = false,
}: {
  before?: Money
  after?: Money
  silent?: boolean
}) {
  const calls: string[] = [],
    rootsAsked: string[] = []
  let onScan = (_: unknown) => {},
    onList = (_: unknown) => {},
    onBalance = (_: unknown) => {},
    money = before
  class RailgunEngine {
    static async validateMerkleroot(_: unknown, __: unknown, tree: number, ___: number, root: string) {
      rootsAsked.push(`${tree}:${root}`)
      return true
    }
  }
  const engine = {
    getUTXOMerkletree: () => ({ isScanning: false }),
    getTXIDMerkletree: () => ({}),
    handleNewRailgunTransactionsV2() {},
    quickSyncRailgunTransactionsV2: async () => [],
    scanUTXOHistory: async (_: unknown, __: unknown, ids: string[]) => {
      calls.push(ids.length ? 'scan' : 'first scan')
      if (ids.length) await tellAll()
      onScan({ scanStatus: 'Complete' })
    },
    scanTXIDHistoryV2: async () => {
      calls.push('list')
      onList({ scanStatus: 'Complete' })
    },
  }
  const tellAll = async () => {
    for (const name of [
      'Spendable',
      'ShieldPending',
      'ProofSubmitted',
      'MissingInternalPOI',
      'MissingExternalPOI',
      'Spent',
    ])
      onBalance({
        railgunWalletID: 'me',
        balanceBucket: name,
        erc20Amounts: money[name] ? [{ tokenAddress: WETH, amount: money[name] }] : [],
      })
  }
  const ask = (name: string) => async () => {
    calls.push(name)
    if (silent) throw new Error('no answer')
    money = after
  }
  const wallet = {
    setLoggers() {},
    ArtifactStore: class {},
    startRailgunEngine: async () => void calls.push('start'),
    stopRailgunEngine: async () => void calls.push('stop'),
    getEngine: () => engine,
    getProver: () => ({ setSnarkJSGroth16() {} }),
    setOnUTXOMerkletreeScanCallback: (f: typeof onScan) => (onScan = f),
    setOnTXIDMerkletreeScanCallback: (f: typeof onList) => (onList = f),
    setOnBalanceUpdateCallback: (f: typeof onBalance) => (onBalance = f),
    loadProvider: async () => void calls.push('provider'),
    createRailgunWallet: async () => (calls.push('wallet'), { id: 'me', railgunAddress: '0zk' }),
    walletForID: () => ({}),
    onBalancesUpdate: tellAll,
    generatePOIsForWallet: ask('make approvals'),
    refreshReceivePOIsForWallet: ask('ask for approval'),
    refreshSpentPOIsForWallet: ask('ask for spent'),
  }
  const shared = {
    TXIDVersion: { V2_PoseidonMerkle: 'V2' },
    NetworkName: { Ethereum: 'Ethereum' },
    NETWORK_CONFIG: { Ethereum: { relayAdaptContract: WETH } },
  }
  const modules = {
    wallet,
    shared,
    engine: {
      POI: { nodeInterface: {} },
      AbstractWallet: class {
        async scanLeaves() {}
      },
      RailgunEngine,
    },
    snarkjs: {},
    memdown: () => ({}),
  }
  return { modules, engine, calls, rootsAsked, RailgunEngine }
}
const start = (p: ReturnType<typeof packages>) =>
  startKit(p.modules, { file: FILE, node: 'http://node', files: {} as never })
const count = (calls: string[], name: string) => calls.filter((c) => c === name).length

test('the slow start needs no keys, and the private wallet is made only when it opens', async () => {
  const p = packages({}),
    ready = await start(p)
  await vi.waitFor(() => expect(p.calls).toEqual(['start', 'provider', 'first scan']))
  await ready.open(KEYS)
  expect(p.calls).toContain('wallet')
})
test('an empty balance is known after one scan, and nobody is asked for an approval', async () => {
  const p = packages({}),
    kit = await (await start(p)).open(KEYS)
  expect(await kit.balance()).toEqual({ spendable: 0n, waiting: 0n, change: 0n, checked: true })
  expect(count(p.calls, 'scan')).toBe(1)
  expect(p.calls.filter((c) => /ask|make/.test(c))).toEqual([])
})
test('a deposit that was approved is ready after one scan and one question', async () => {
  const p = packages({ before: { ShieldPending: parseEther('1') }, after: { Spendable: parseEther('1') } }),
    kit = await (await start(p)).open(KEYS)
  expect(await kit.balance()).toMatchObject({ spendable: parseEther('1'), waiting: 0n, checked: true })
  expect(p.calls.slice(-2)).toEqual(['scan', 'ask for approval'])
})
test('change that still has no approval gets one made', async () => {
  const p = packages({ before: { MissingExternalPOI: 5n, Spent: 9n } }),
    kit = await (await start(p)).open(KEYS)
  expect(await kit.balance()).toMatchObject({ change: 5n, checked: true })
  expect(p.calls.indexOf('list')).toBeLessThan(p.calls.indexOf('make approvals'))
  expect(p.calls).toContain('list')
  expect(count(p.calls, 'scan')).toBe(1)
})
test('a silent approval server is asked once, and the page learns that nothing was checked', async () => {
  const p = packages({ before: { ShieldPending: 7n }, silent: true }),
    kit = await (await start(p)).open(KEYS)
  expect(await kit.balance()).toMatchObject({ waiting: 7n, checked: false })
  expect(p.calls.slice(-1)).toEqual(['ask for approval'])
})
test('a balance that the kit never reported is not an empty one', async () => {
  const p = packages({}),
    kit = await (await start(p)).open(KEYS)
  p.engine.scanUTXOHistory = async () => {}
  p.modules.wallet.onBalancesUpdate = async () => {}
  vi.useFakeTimers()
  const read = expect(kit.balance()).rejects.toThrow('could not be read')
  await vi.advanceTimersByTimeAsync(120_000)
  await read
  vi.useRealTimers()
})
test('the contract is asked once for the root of a full tree, and every time for the newest one', async () => {
  const p = packages({}),
    check = (tree: number, root: string) => p.RailgunEngine.validateMerkleroot(0, 0, tree, 0, root)
  await start(p)
  for (let i = 0; i < 2; i++)
    for (const [tree, root] of [
      [0, 'aa'],
      [1, 'bb'],
      [2, 'ee'],
    ] as const)
      await check(tree, root)
  expect(p.rootsAsked.toSorted()).toEqual(['0:aa', '1:bb', '2:ee', '2:ee'])
})
test('a start that fails stops the engine, so that the next one can begin', async () => {
  const p = packages({})
  p.modules.wallet.loadProvider = async () => {
    throw new Error('no node')
  }
  await expect(start(p)).rejects.toThrow('no node')
  expect(p.calls.at(-1)).toBe('stop')
})
