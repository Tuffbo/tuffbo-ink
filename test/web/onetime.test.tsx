// @vitest-environment happy-dom
import { screen } from '@testing-library/react'
import { getAddress, parseEther, type Address } from 'viem'
import { emptyOut } from '../../src/shadow/emptyOut.ts'
import { findOneTime } from '../../src/shadow/find.ts'
import { payFee } from '../../src/shadow/moveToken.ts'
import { oneTime, openKeys, type Keys } from '../../src/shadow/oneTime.ts'
import { DOLLARS } from '../../src/pay/dollars.ts'
import { findWallets } from '../../web/wallets.ts'
import { click, type, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({}) }))
vi.mock('../../src/shadow/find.ts', { spy: true })
vi.mock('../../src/shadow/emptyOut.ts', { spy: true })
vi.mock('../../src/shadow/moveToken.ts', { spy: true })
vi.mock('../../src/shadow/oneTime.ts', { spy: true })
vi.mock('../../web/wallets.ts', { spy: true })
const ME = getAddress('0x00000000000000000000000000000000000000a1'),
  HASH = `0x${'ab'.repeat(32)}` as const
const KEYS: Keys = { spend: `0x${'11'.repeat(32)}`, view: `0x${'22'.repeat(32)}` },
  address = (i: number): Address => oneTime(KEYS, i).address
const paid = (index: number, eth = parseEther('0.5'), amount = 0n) => ({
  index,
  address: address(index),
  eth,
  tokens: amount ? [{ token: DOLLARS[0]!.address, amount }] : [],
  active: true,
})
const holds = (...used: ReturnType<typeof paid>[]) =>
  vi.mocked(findOneTime).mockResolvedValue({ used, unread: 0, complete: true })
beforeEach(() => {
  vi.mocked(findWallets)
    .mockReset()
    .mockResolvedValue([{ name: 'Test', provider: { request: async () => [ME] as unknown } }])
  vi.mocked(openKeys).mockReset().mockResolvedValue(KEYS)
  vi.mocked(findOneTime).mockReset()
  holds()
  vi.mocked(emptyOut).mockReset().mockResolvedValue({ state: 'done', stuck: [] })
  vi.mocked(payFee).mockReset().mockResolvedValue({ state: 'done', hash: HASH })
})
const open = async () => {
  await visit('/one-time-address')
  await click(/connect your wallet/i)
  await click('Open my one-time addresses')
}

test('the power of the signature is explained before the wallet is asked', async () => {
  await visit('/one-time-address')
  await click(/connect your wallet/i)
  visible(/Anyone who gets this signature can take the money/)
  expect(openKeys).not.toHaveBeenCalled()
})
test.each([
  ['refused', /You refused/],
  ['unsupported', /can’t be used here/],
  ['wrong-wallet', /another account/],
  ['failed', /did not answer/],
] as const)('a signature that is %s opens nothing', async (answer, text) => {
  vi.mocked(openKeys).mockResolvedValue(answer)
  await open()
  visible(text)
  expect(findOneTime).not.toHaveBeenCalled()
})
test('each press gives another address, and the page remembers after a reload which ones were given out', async () => {
  await open()
  await click('Make a new address')
  visible(address(0))
  await click('Make a new address')
  visible(address(1))
  document.body.innerHTML = ''
  await open()
  await click('Make a new address')
  visible(address(2))
})
test('nothing of the keys is kept in the browser', async () => {
  await open()
  await click('Make a new address')
  const kept = JSON.stringify({ ...localStorage })
  for (const secret of [KEYS.spend, KEYS.view, oneTime(KEYS, 0).key, ME, address(0)])
    expect(kept.toLowerCase()).not.toContain(secret.slice(2).toLowerCase())
})
test('after 20 unpaid addresses an old one must be used', async () => {
  await open()
  for (let i = 0; i < 20; i++) await click('Make a new address')
  await click('Make a new address')
  visible(/20 addresses are waiting/)
})
test('an unread list offers no new address, because it could be one that was paid before', async () => {
  vi.mocked(findOneTime).mockRejectedValue(new Error('no answer'))
  await open()
  visible(/could not be read/)
  expect(screen.queryByRole('button', { name: 'Make a new address' })).toBeNull()
})
test('money is moved only after the warning about the public link', async () => {
  holds(paid(0, parseEther('0.5'), 2_500_000n))
  await open()
  visible(address(0))
  visible(/2\.50 USDC/)
  await click('Move this money')
  visible(/Everybody can then see that this address belongs to the other one/)
  expect(emptyOut).not.toHaveBeenCalled()
  type('To which address?', 'nonsense')
  await click('Move everything now')
  expect(emptyOut).not.toHaveBeenCalled()
  type('To which address?', ME)
  await click('Move everything now')
  expect(vi.mocked(emptyOut).mock.calls[0]!.slice(1, 4)).toEqual([
    oneTime(KEYS, 0).key,
    [DOLLARS[0]!.address],
    ME,
  ])
  visible(/The money arrived at the other address/)
})
test('a missing fee is paid from the wallet only after a press', async () => {
  holds(paid(0, 0n, 2_500_000n))
  vi.mocked(emptyOut).mockResolvedValueOnce({ state: 'needs-eth', missing: 9n })
  await open()
  await click('Move this money')
  type('To which address?', ME)
  await click('Move everything now')
  expect(payFee).not.toHaveBeenCalled()
  visible(/has no ETH for the network fee/)
  await click('Send the fee from my wallet')
  expect(vi.mocked(payFee).mock.calls[0]!.slice(2, 5)).toEqual([ME, address(0), 9n])
  expect(emptyOut).toHaveBeenCalledTimes(2)
})
test('an unknown end offers no second move', async () => {
  holds(paid(0))
  vi.mocked(emptyOut).mockResolvedValue({ state: 'unknown', hash: HASH })
  await open()
  await click('Move this money')
  type('To which address?', ME)
  await click('Move everything now')
  visible(/We do not know yet/)
  expect(screen.queryByRole('button', { name: 'Move everything now' })).toBeNull()
})
