import { getAddress, parseEther, type Address, type PublicClient } from 'viem'
import { ghostAddress } from '../src/ghost/address.ts'
import { pickOffers, sendInTurn, type Announced } from '../src/ghost/broadcaster.ts'
import { BRIDGE, type Offer, type Proven, type Quote } from '../src/ghost/kit.ts'
import type { Lock } from '../src/ghost/lock.ts'
import { RAILGUN } from '../src/ghost/places.ts'
import { putIn, takeBack, takeOut } from '../src/ghost/steps.ts'
import type { Provider } from '../src/wallet/provider.ts'

const ADAPT = getAddress('0x00000000000000000000000000000000000000ad'),
  NEW = getAddress('0x00000000000000000000000000000000000000b2'),
  ME = getAddress('0x00000000000000000000000000000000000000a1'),
  HASH = `0x${'ab'.repeat(32)}` as const,
  OTHER = `0x${'cd'.repeat(32)}` as const
const said = (price: string, more: object = {}): Announced => ({
  railgunAddress: `0zk${price}`,
  tokenFee: {
    feePerUnitGas: price,
    feesID: 'f',
    relayAdapt: ADAPT,
    reliability: 1,
    availableWallets: 1,
    ...more,
  },
})
const proven = {
  to: ADAPT,
  data: '0x',
  value: 0n,
  nullifiers: [`0x${'01'.repeat(32)}`],
  approvals: {},
  lowestGasPrice: 1n,
  offer: { railgunAddress: '0zk', feesID: 'f', feePerUnitGas: 1n },
} as Proven
const MARK = `0x${'01'.repeat(32)}` as const
/** A chain on which our part of the balance is spent or not, and the money did or did not reach the bridge. */
const chain = (spent: () => boolean, bridged: { to?: string; amount?: bigint; hash?: string } | null = {}) =>
  ({
    getBlockNumber: async () => 7n,
    getLogs: async () => [
      {
        eventName: 'Nullified',
        address: RAILGUN,
        transactionHash: OTHER,
        args: { treeNumber: 5, nullifier: [`0x${'09'.repeat(32)}`] },
      },
      ...(spent()
        ? [
            {
              eventName: 'Nullified',
              address: RAILGUN,
              transactionHash: HASH,
              args: { treeNumber: 5, nullifier: [MARK] },
            },
          ]
        : []),
      ...(bridged
        ? [
            {
              eventName: 'ETHDepositInitiated',
              address: BRIDGE,
              transactionHash: bridged.hash ?? HASH,
              args: { to: bridged.to ?? NEW, amount: bridged.amount ?? 9n },
            },
          ]
        : []),
    ],
  }) as unknown as PublicClient
const fast = { waitMs: 60, stepMs: 5 }

test('the cheapest offer wins, but not one that is too cheap, unreliable, empty, or for another contract', () => {
  const E = String(10n ** 18n),
    offer = pickOffers(
      [
        said(`2${E.slice(1)}`),
        said(E),
        said('1'),
        said('x'),
        said(E, { reliability: 0.5 }),
        said(E, { availableWallets: 0 }),
        said(E, { relayAdapt: ME }),
        said(E, { relayAdapt: undefined }),
      ],
      ADAPT,
    )
  expect(offer[0]).toEqual({ railgunAddress: `0zk${E}`, feesID: 'f', feePerUnitGas: 10n ** 18n })
  expect(pickOffers([said('1')], ADAPT)).toEqual([])
})
test('a take-out is handed over once, also when the broadcaster is silent or fails', async () => {
  for (const carry of [
    vi.fn(() => new Promise<string>(() => {})),
    vi.fn(async () => {
      throw new Error('x')
    }),
  ]) {
    expect(
      await sendInTurn(
        chain(() => false),
        { proven, to: NEW, amount: 9n, carry, ...fast },
      ),
    ).toEqual({ state: 'unknown' })
    expect(carry).toHaveBeenCalledTimes(1)
  }
})
test('offers come from different operators, and none is much dearer than the first', () => {
  const from = (railgunAddress: string, tenths: bigint) => ({
    ...said(String(tenths * 10n ** 17n)),
    railgunAddress,
  })
  const all = [
    from('0zk1aaaaaaaa1', 10n),
    from('0zk1aaaaaaaa2', 11n),
    from('0zk1bbbbbbbb1', 12n),
    from('0zk1cccccccc1', 16n),
  ]
  expect(pickOffers(all, ADAPT).map((o) => o.railgunAddress)).toEqual(['0zk1aaaaaaaa1', '0zk1bbbbbbbb1'])
})
const next: Offer = { railgunAddress: '0zkB', feesID: 'g', feePerUnitGas: 1n }
test('a silent broadcaster is followed by the next one, with the same part of the balance', async () => {
  let spent = false
  const second = { ...proven, offer: next },
    carry = vi.fn(async (p: Proven) => {
      if (p === second) spent = true
    }),
    prove = vi.fn(async () => second)
  expect(
    await sendInTurn(
      chain(() => spent),
      { proven, others: [next, next], prove, to: NEW, amount: 9n, carry, turnMs: 20, ...fast },
    ),
  ).toEqual({ state: 'done', hash: HASH })
  expect(carry.mock.calls.map(([p]) => p)).toEqual([proven, second])
})
test('a proof that spends another part is never handed over, because then both could succeed', async () => {
  const carry = vi.fn(async () => HASH),
    prove = async () => ({ ...proven, nullifiers: [OTHER] })
  expect(
    await sendInTurn(
      chain(() => false),
      { proven, others: [next, next], prove, to: NEW, amount: 9n, carry, turnMs: 20, ...fast },
    ),
  ).toEqual({ state: 'unknown' })
  expect(carry).toHaveBeenCalledOnce()
})
test('the chain decides, not the word of the broadcaster', async () => {
  const run = (eth: PublicClient, answer: unknown = OTHER) =>
    sendInTurn(eth, { proven, to: NEW, amount: 9n, carry: async () => answer, ...fast })
  expect(await run(chain(() => false))).toEqual({ state: 'unknown' })
  for (const answer of [HASH, OTHER, 'nonsense'])
    expect(
      await run(
        chain(() => true),
        answer,
      ),
    ).toEqual({ state: 'done', hash: HASH })
  for (const wrong of [null, { to: ME }, { amount: 8n }, { hash: OTHER }])
    expect(await run(chain(() => true, wrong))).toEqual({ state: 'returned', hash: HASH })
})
test('nothing is sent when the chain can not be read or the new address can not be remembered', async () => {
  const carry = vi.fn(async () => HASH),
    blind = {
      getBlockNumber: async () => {
        throw new Error('x')
      },
    } as unknown as PublicClient
  expect(await sendInTurn(blind, { proven, to: NEW, amount: 9n, carry, ...fast })).toEqual({
    state: 'failed',
  })
  expect(
    await takeOut(
      chain(() => true),
      {
        kit: { prove: async () => proven },
        quote,
        lock: open,
        carry,
        remember: () => false,
        isOpen: yes,
        ...fast,
      },
    ),
  ).toEqual({ state: 'no-memory' })
  expect(carry).not.toHaveBeenCalled()
})
test('the node is never asked about our own marks or transaction', async () => {
  const eth = chain(() => true) as any,
    asked = vi.spyOn(eth, 'getLogs')
  await sendInTurn(eth, { proven, to: NEW, amount: 9n, carry: async () => HASH, ...fast })
  expect(JSON.stringify(asked.mock.calls, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(
    new RegExp(`${MARK}|${HASH}|${NEW}`, 'i'),
  )
})
const quote = { to: NEW, amount: 10n, arrives: 9n, offers: [proven.offer] } as Quote,
  open = { open: true, have: 5, need: 3 } as const,
  yes = async () => true
test('nothing is proven or sent while the crowd is too small or the switch is off', async () => {
  const kit = { prove: vi.fn(async () => proven) },
    carry = vi.fn(async () => HASH),
    remember = vi.fn(() => true),
    all = { kit, quote, carry, remember, ...fast }
  expect(
    await takeOut(
      chain(() => true),
      { ...all, lock: { open: false, reason: 'crowd', have: 1, need: 3 }, isOpen: yes },
    ),
  ).toEqual({ state: 'locked' })
  expect(
    await takeOut(
      chain(() => true),
      {
        ...all,
        lock: open,
        isOpen: async () => {
          throw new Error('x')
        },
      },
    ),
  ).toEqual({ state: 'switched-off' })
  expect(kit.prove).not.toHaveBeenCalled()
  expect(carry).not.toHaveBeenCalled()
  expect(remember).not.toHaveBeenCalled()
})
test('the user may go with a small crowd, but never inside the first hour or with an unusual amount', async () => {
  const kit = { prove: vi.fn(async () => proven) },
    go = (lock: Lock) =>
      takeOut(
        chain(() => true),
        {
          kit,
          quote,
          lock,
          anyway: true,
          carry: async () => HASH,
          remember: () => true,
          isOpen: yes,
          ...fast,
        },
      )
  expect(await go({ open: false, reason: 'time', blocks: 5 })).toEqual({ state: 'locked' })
  expect(await go({ open: false, reason: 'amount' })).toEqual({ state: 'locked' })
  expect(kit.prove).not.toHaveBeenCalled()
  await go({ open: false, reason: 'crowd', have: 1, need: 3 })
  expect(kit.prove).toHaveBeenCalledOnce()
})
test('a proof that never ends does not hold the page, and nothing is sent', async () => {
  const carry = vi.fn(),
    remember = vi.fn(() => true),
    kit = { prove: () => new Promise<never>(() => {}) }
  expect(
    await takeOut(
      chain(() => true),
      { kit, quote, lock: open, carry, remember, isOpen: yes, proveMs: 20, ...fast },
    ),
  ).toEqual({ state: 'failed' })
  expect(carry).not.toHaveBeenCalled()
  expect(remember).not.toHaveBeenCalled()
})
test('the new address is remembered before anything is sent', async () => {
  const order: string[] = []
  await takeOut(
    chain(() => true),
    {
      kit: { prove: async () => (order.push('prove'), proven) },
      quote,
      lock: open,
      carry: async () => (order.push('send'), HASH),
      remember: () => (order.push('remember'), true),
      isOpen: yes,
      ...fast,
    },
  )
  expect(order).toEqual(['prove', 'remember', 'send'])
})
const wallet = (sent: unknown[]): Provider =>
  ({
    request: async ({ method, params }: { method: string; params?: unknown }) => {
      if (method === 'eth_sendTransaction') {
        sent.push((params as unknown[])[0])
        return HASH
      }
      return method === 'eth_chainId' ? '0x1' : [ME]
    },
  }) as unknown as Provider
const eth = {
  call: async () => ({}),
  getBlockNumber: async () => 1n,
  getBlock: async () => ({ number: 1n }),
  getGasPrice: async () => 1n,
  getTransactionReceipt: async () => ({ status: 'success', transactionHash: HASH, blockNumber: 1n }),
  waitForTransactionReceipt: async () => ({ status: 'success', transactionHash: HASH, blockNumber: 1n }),
} as unknown as PublicClient
test('putting in needs the switch and a useful amount', async () => {
  const sent: unknown[] = [],
    kit = { putIn: async (value: bigint) => ({ to: ADAPT as Address, data: '0x01' as const, value }) }
  expect(
    await putIn(wallet(sent), eth, { kit, owner: ME, amount: parseEther('0.001'), isOpen: yes }),
  ).toEqual({ state: 'failed' })
  expect(
    await putIn(wallet(sent), eth, { kit, owner: ME, amount: parseEther('0.02'), isOpen: async () => false }),
  ).toEqual({ state: 'switched-off' })
  expect(sent).toEqual([])
  expect(
    (await putIn(wallet(sent), eth, { kit, owner: ME, amount: parseEther('0.02'), isOpen: yes, waitMs: 500 }))
      .state,
  ).toBe('done')
  expect(sent).toHaveLength(1)
})
test('taking back asks no switch and gives the contract enough gas', async () => {
  const sent: any[] = [],
    kit = {
      takeBack: async () => ({ to: ADAPT as Address, data: '0x02' as const, value: 0n, gas: 3_600_000n }),
    }
  expect((await takeBack(wallet(sent), eth, { kit, owner: ME, amount: 5n, waitMs: 500 })).state).toBe('done')
  expect(BigInt(sent[0].gas)).toBe(3_600_000n)
})
test('the new addresses never change', () => {
  const keys = { spend: `0x${'11'.repeat(32)}`, view: `0x${'22'.repeat(32)}` } as const
  expect(ghostAddress(keys, 0).address).toMatchInlineSnapshot(`"0xad5bf6f9C3f7Fe19B0554089b4f8b15Dd0964f88"`)
  expect(ghostAddress(keys, 1).address).not.toBe(ghostAddress(keys, 0).address)
})
