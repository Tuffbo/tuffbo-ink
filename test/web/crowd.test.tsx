// @vitest-environment happy-dom
import { screen } from '@testing-library/react'
import type { Address } from 'viem'
import { crowd } from '../../src/crowd/crowd.ts'
import { click, type, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({}) }))
vi.mock('../../src/crowd/crowd.ts', { spy: true })
const TOKEN: Address = '0x00000000000000000000000000000000000000A1',
  facts = {
    trades: 60,
    wallets: 58,
    busiest: 2,
    topThree: 10,
    share: 95,
    door: '0x00000000000000000000000000000000000000d0' as Address,
    seconds: 3_000,
  }
const look = async (text: string = TOKEN) => {
  await visit('/fake-crowd')
  type('Token address', text)
  await click('Look at the crowd')
}

test.each([
  ['staged', /looks staged/],
  ['one-door', /one door/],
  ['no-sign', /No sign of a staged crowd/],
  ['quiet', /Almost nobody/],
] as const)('%s is said in plain words, with the numbers', async (state, text) => {
  vi.mocked(crowd)
    .mockReset()
    .mockResolvedValue({ state, ...facts })
  await look()
  expect(screen.getByRole('status').textContent).toMatch(text)
  expect(screen.getByRole('img', { name: '57 of 60 trades came through one contract' })).toBeTruthy()
  visible(/60 in the last 50 minutes/)
})
test('a check that did not work shows no numbers', async () => {
  vi.mocked(crowd).mockReset().mockResolvedValue({ state: 'cannot-check', why: 'Ink did not answer' })
  await look()
  expect(screen.getByRole('status').textContent).toMatch(/Can’t be checked/)
  expect(screen.queryByText('Different wallets')).toBeNull()
})
test('something else than an address is explained and not looked up', async () => {
  vi.mocked(crowd).mockReset()
  await look('PEN')
  visible(/This is not an address/)
  expect(crowd).not.toHaveBeenCalled()
})
test('the token check leads here', async () => {
  vi.mocked(crowd)
    .mockReset()
    .mockResolvedValue({ state: 'staged', ...facts })
  await visit(`/fake-crowd/${TOKEN}`)
  expect(vi.mocked(crowd).mock.calls[0]![1]).toBe(TOKEN)
  expect(screen.getByRole('link', { name: /whether you can sell/ }).getAttribute('href')).toBe(
    `/bite-first/${TOKEN}`,
  )
})
