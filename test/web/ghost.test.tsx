// @vitest-environment happy-dom
import { screen } from '@testing-library/react'
import { getAddress, parseEther } from 'viem'
import { ghostAddress } from '../../src/ghost/address.ts'
import { putIn, takeBack, takeOut } from '../../src/ghost/steps.ts'
import { findOneTime } from '../../src/shadow/find.ts'
import { openKeys, type Keys } from '../../src/shadow/oneTime.ts'
import { findOffers, openGhost, warmUp } from '../../web/ghost.ts'
import { findWallets } from '../../web/wallets.ts'
import { click, type, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({}) }))
vi.mock('../../src/shadow/find.ts', { spy: true })
vi.mock('../../src/shadow/oneTime.ts', { spy: true })
vi.mock('../../src/ghost/steps.ts', { spy: true })
vi.mock('../../web/wallets.ts', { spy: true })
vi.mock('../../web/ghost.ts', () => ({
  openGhost: vi.fn(),
  warmUp: vi.fn(),
  findOffers: vi.fn(),
  carry: vi.fn(),
  ghostsGiven: () => 0,
  rememberGhosts: vi.fn(),
  ethereum: { getGasPrice: async () => 10n ** 9n },
}))
const ME = getAddress('0x00000000000000000000000000000000000000a1'),
  KEYS: Keys = { spend: `0x${'11'.repeat(32)}`, view: `0x${'22'.repeat(32)}` },
  NEW = ghostAddress(KEYS, 0).address,
  HASH = `0x${'ab'.repeat(32)}` as const
const wallets = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      [`0x${String(i + 1).padStart(40, '0')}`, String(parseEther('0.05')), 1_500] as [string, string, number],
  )
const kit = {
  adapt: ME,
  balance: vi.fn(),
  lastDeposit: vi.fn(async () => 1_000),
  quote: vi.fn(),
  close: vi.fn(async () => {}),
}
const inside = (spendable: string, crowd = 20, waiting = '0') => {
  kit.balance.mockResolvedValue({
    spendable: parseEther(spendable),
    waiting: parseEther(waiting),
    change: 0n,
    checked: true,
  })
  vi.mocked(openGhost).mockResolvedValue({
    kit,
    file: { tree: 5, from: 900, head: 2_000, crowd: wallets(crowd) },
  } as never)
}
beforeEach(() => {
  vi.mocked(findWallets)
    .mockReset()
    .mockResolvedValue([{ name: 'Test', provider: { request: async () => [ME] as unknown } }])
  vi.mocked(openKeys).mockReset().mockResolvedValue(KEYS)
  vi.mocked(findOneTime).mockReset().mockResolvedValue({ used: [], unread: 0, complete: true })
  vi.mocked(findOffers)
    .mockReset()
    .mockResolvedValue([{ railgunAddress: '0zk', feesID: 'f', feePerUnitGas: 10n ** 18n }])
  kit.quote.mockReset().mockImplementation((amount: bigint, to: string) => ({
    amount,
    to,
    fee: parseEther('0.002'),
    arrives: amount,
    gasPrice: 1n,
  }))
  vi.mocked(putIn).mockReset().mockResolvedValue({ state: 'done', hash: HASH })
  vi.mocked(takeBack).mockReset().mockResolvedValue({ state: 'done', hash: HASH })
  vi.mocked(takeOut).mockReset().mockResolvedValue({ state: 'done', hash: HASH })
  inside('0')
})
test('the money inside is shown before the approval server has answered', async () => {
  let answer = (_: unknown) => {}
  kit.balance.mockImplementation((found: (total: bigint) => void) => {
    found(parseEther('0.02'))
    return new Promise((r) => (answer = r))
  })
  await open()
  expect(await screen.findByText('0.02 ETH')).toBeTruthy()
  visible(/Checking what can leave now/)
  expect(screen.queryByRole('button', { name: 'Put it in' })).toBeNull()
  answer({ spendable: 0n, waiting: parseEther('0.02'), change: 0n, checked: true })
  expect(await screen.findByRole('button', { name: 'Put it in' })).toBeTruthy()
  expect(screen.queryByText(/approval server did not answer/)).toBeNull()
})
test('with a small crowd the user reads the risk first and decides', async () => {
  inside('0.05', 0)
  await open()
  await screen.findByText(/can guess that it’s yours/)
  expect(screen.queryByRole('button', { name: 'Show me the cost' })).toBeNull()
  await click('Take it out now anyway')
  await click('Send it now')
  expect(vi.mocked(takeOut).mock.calls[0]![1]).toMatchObject({ anyway: true, lock: { reason: 'crowd' } })
})
test('it says so when the approval server did not answer', async () => {
  kit.balance.mockResolvedValue({ spendable: 0n, waiting: parseEther('0.02'), change: 0n, checked: false })
  await open()
  expect(await screen.findByText(/approval server did not answer/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Put it in' })).toBeTruthy()
})
const open = async () => {
  await visit('/ghost-trade')
  await click(/connect your wallet/i)
  await click('Open my private balance')
}

test('the private part loads while the user signs, and opens only with the signature', async () => {
  vi.mocked(warmUp).mockClear()
  await visit('/ghost-trade')
  expect(warmUp).not.toHaveBeenCalled()
  await click(/connect your wallet/i)
  visible(/Anyone who gets it can take that money/)
  expect(warmUp).toHaveBeenCalled()
  expect(openGhost).not.toHaveBeenCalled()
})
test('a private part that does not load never looks like an empty balance', async () => {
  vi.mocked(openGhost).mockRejectedValue(new Error('x'))
  await open()
  visible(/could not be loaded. Your money is still there/)
  expect(screen.queryByText('Ready to use')).toBeNull()
})
test('a balance that can’t be read never looks empty', async () => {
  kit.balance.mockRejectedValue(new Error('x'))
  await open()
  visible(/could not be read. Your money is still there/)
})
test('ETH goes in once, and too little is refused', async () => {
  await open()
  await type(/How much ETH/, '0.001')
  await click('Put it in')
  visible(/at least 0.01 ETH/)
  expect(putIn).not.toHaveBeenCalled()
  await type(/How much ETH/, '0.05')
  await click('Put it in')
  visible(/Your ETH is in/)
  expect(vi.mocked(putIn).mock.calls.map((c) => c[2].amount)).toEqual([parseEther('0.05')])
})
test('without enough other people the page warns, and the money can always go back in public', async () => {
  inside('0.06', 0)
  await open()
  visible(/can guess that it’s yours/)
  expect(screen.queryByText('Show me the cost')).toBeNull()
  await click(/back to my wallet, visible to everybody/)
  visible('Your ETH is back in your wallet.')
  expect(vi.mocked(takeBack).mock.calls[0]![2].amount).toBe(parseEther('0.06'))
})
test('the cost and the new address are shown before anything is sent', async () => {
  inside('0.06')
  await open()
  await click('Show me the cost')
  visible(NEW)
  visible('0.002 ETH')
  expect(takeOut).not.toHaveBeenCalled()
  await click('Send it now')
  visible(/It is on its way/)
  expect(vi.mocked(takeOut).mock.calls[0]![1].quote.to).toBe(NEW)
  expect(takeOut).toHaveBeenCalledTimes(1)
})
test.each([
  ['unknown', /We do not know yet whether it was sent/],
  ['returned', /back in your private balance/],
  ['switched-off', /paused/],
  ['no-memory', /could be used twice/],
] as const)('a take-out that ends as %s says so', async (state, text) => {
  vi.mocked(takeOut).mockResolvedValue({ state } as never)
  inside('0.06')
  await open()
  await click('Show me the cost')
  await click('Send it now')
  visible(text)
})
test('a fee that is higher than what is left is refused before the send button', async () => {
  kit.quote.mockImplementation((amount: bigint, to: string) => ({
    amount,
    to,
    fee: parseEther('0.05'),
    arrives: amount,
    gasPrice: 1n,
  }))
  inside('0.06')
  await open()
  await click('Show me the cost')
  visible(/more than what is left/)
  expect(screen.queryByText('Send it now')).toBeNull()
})
test('money on Ink can be used although the private part does not load', async () => {
  vi.mocked(openGhost).mockRejectedValue(new Error('x'))
  vi.mocked(findOneTime).mockResolvedValue({
    used: [{ index: 0, address: NEW, eth: parseEther('0.05'), tokens: [], active: true }],
    unread: 0,
    complete: true,
  })
  await open()
  visible(NEW)
  await click('Buy or sell from here')
  visible(/bought and sold by your new address/)
})
test('the recovery words are hidden until somebody asks', async () => {
  await open()
  expect(document.body.textContent).not.toMatch(/Whoever sees them/)
  await click('Show my recovery words')
  visible(/Whoever sees them can take the money/)
})
