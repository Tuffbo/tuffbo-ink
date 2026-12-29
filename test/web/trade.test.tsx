// @vitest-environment happy-dom
import { act, screen } from '@testing-library/react'
import { getAddress, zeroAddress } from 'viem'
import { bite } from '../../src/bite/bite.ts'
import type { Verdict } from '../../src/bite/types.ts'
import { isTradingOpen } from '../../src/trade/open.ts'
import { runTrade } from '../../src/trade/run.ts'
import { tasteTrade } from '../../src/trade/taste.ts'
import { findWallets } from '../../web/wallets.ts'
import { click, type, visible, visit } from './page.tsx'

const ME = getAddress('0x00000000000000000000000000000000000000a1'),
  TOKEN = getAddress('0x00000000000000000000000000000000000000c3'),
  HASH = `0x${'ab'.repeat(32)}` as const,
  ETH = 10n ** 18n
let node: (functionName: string) => unknown
vi.mock('../../src/ink.ts', () => ({
  inkClient: () => ({
    getBlockNumber: async () => 500n,
    getBalance: async () => 10n ** 18n,
    readContract: async ({ functionName }: { functionName: string }) => node(functionName),
  }),
}))
vi.mock('../../src/bite/bite.ts', { spy: true })
vi.mock('../../src/trade/open.ts', { spy: true })
vi.mock('../../src/trade/run.ts', { spy: true })
vi.mock('../../src/trade/taste.ts', { spy: true })
vi.mock('../../web/wallets.ts', { spy: true })
const pool = { kind: 'v2', token: TOKEN, quote: zeroAddress } as never
const good = { receive: 200n * ETH, back: (99n * ETH) / 10_000n, lossBps: 100 }
beforeEach(() => {
  node = (name) => ({ symbol: 'HKT', decimals: 18, balanceOf: 50n * ETH })[name]
  vi.mocked(findWallets)
    .mockReset()
    .mockResolvedValue([{ name: 'Test', provider: { request: async () => [ME] } }])
  vi.mocked(isTradingOpen).mockReset().mockResolvedValue(true)
  vi.mocked(tasteTrade).mockReset().mockResolvedValue(good)
  vi.mocked(runTrade).mockReset().mockResolvedValue({ state: 'done', hash: HASH })
})
afterEach(() => {
  vi.useRealTimers()
})
const checked = async (verdict: Verdict = 'no-danger-found') => {
  vi.mocked(bite).mockReset().mockResolvedValue({ token: TOKEN, verdict, findings: [], pool })
  await visit('/bite-first')
  type(/token address/i, TOKEN)
  await click('Taste')
}
const desk = async (verdict?: Verdict) => {
  await checked(verdict)
  await click('Connect your wallet')
}
const tryOut = async (amount = '0.01') => {
  type(/how much eth/i, amount)
  await click('Try it out first')
}
const buttons = () => screen.getAllByRole('button').map((b) => b.textContent)

test('a purchase shows what a sale would bring, and then happens with a limit', async () => {
  await desk()
  await tryOut()
  visible(/0.0099 ETH, 1.0% less/)
  expect(runTrade).not.toHaveBeenCalled()
  await click('Buy now')
  expect(vi.mocked(runTrade).mock.calls[0]![2]).toMatchObject({
    pool,
    side: 'buy',
    owner: ME,
    amount: ETH / 100n,
    minimum: 198n * ETH,
  })
  visible('Done')
  expect(screen.getByRole('link', { name: /receipt/i }).getAttribute('href')).toContain(HASH)
})
test.each<Verdict>(['danger', 'cannot-check'])('after "%s" only selling is offered', async (verdict) => {
  await desk(verdict)
  expect(buttons()).not.toContain('Buy')
  visible(/how many tokens/i)
})
test('a trap that closed after the look is found before the wallet is asked', async () => {
  await desk()
  await tryOut()
  vi.mocked(tasteTrade).mockResolvedValue({
    receive: 200n * ETH,
    back: 0n,
    lossBps: 10_000,
    saleError: 'locked',
  })
  await click('Buy now')
  expect(runTrade).not.toHaveBeenCalled()
  visible(/selling back loses more than 40%/)
  expect(buttons()).not.toContain('Buy now')
})
test('a price that moved is shown again instead of traded', async () => {
  await desk()
  await tryOut()
  vi.mocked(tasteTrade).mockResolvedValue({ ...good, receive: 150n * ETH })
  await click('Buy now')
  expect(runTrade).not.toHaveBeenCalled()
  visible(/price has moved since you looked/)
})
test('a sale that would bring less than the buyer saw is shown again', async () => {
  await desk()
  await tryOut()
  vi.mocked(tasteTrade).mockResolvedValue({ ...good, back: (61n * ETH) / 10_000n, lossBps: 3_900 })
  await click('Buy now')
  expect(runTrade).not.toHaveBeenCalled()
  visible(/price has moved since you looked/)
  visible(/39.0% less/)
})
test('an old check does not count for a purchase', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  await desk()
  vi.setSystemTime(Date.now() + 11 * 60_000)
  await tryOut()
  visible(/older than ten minutes/)
  expect(tasteTrade).not.toHaveBeenCalled()
})
test('a high loss is named before the purchase', async () => {
  vi.mocked(tasteTrade).mockResolvedValue({ ...good, lossBps: 1_200 })
  await desk()
  await tryOut()
  visible(/lose more than 5% at once/)
})
test('everything can be sold', async () => {
  vi.mocked(tasteTrade).mockResolvedValue({ receive: ETH / 400n })
  await desk('danger')
  await click('Sell all')
  await click('Try it out first')
  await click('Sell now')
  expect(vi.mocked(runTrade).mock.calls[0]![2]).toMatchObject({ side: 'sell', amount: 50n * ETH })
})
test('two presses trade once', async () => {
  await desk()
  await tryOut()
  const button = screen.getByRole('button', { name: 'Buy now' })
  await act(async () => {
    button.click()
    button.click()
  })
  expect(runTrade).toHaveBeenCalledOnce()
})
test('an unknown end does not offer another trade', async () => {
  vi.mocked(runTrade).mockResolvedValue({ state: 'unknown', hash: HASH })
  await desk()
  await tryOut()
  await click('Buy now')
  visible(/We do not know yet/)
  expect(buttons()).not.toContain('Start again')
})
test('the switch closes the desk, and an unread wallet offers no trade', async () => {
  vi.mocked(isTradingOpen).mockResolvedValue(false)
  await checked()
  visible(/switched off at the moment/)
  expect(buttons()).not.toContain('Connect your wallet')
})
test('an unread wallet offers no trade', async () => {
  node = () => {
    throw new Error('no answer')
  }
  await desk()
  visible(/could not be read/)
})
test('without a checked pool there is no desk', async () => {
  vi.mocked(bite).mockReset().mockResolvedValue({ token: TOKEN, verdict: 'cannot-check', findings: [] })
  await visit('/bite-first')
  type(/token address/i, TOKEN)
  await click('Taste')
  expect(isTradingOpen).not.toHaveBeenCalled()
})
