// @vitest-environment happy-dom
import { screen } from '@testing-library/react'
import { getAddress } from 'viem'
import type { SirenView } from '../../src/siren/case.ts'
import { click, type, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({ getBlockNumber: async () => 1n }) }))
const TOKEN = getAddress('0x00000000000000000000000000000000000000a1'),
  THIEF = getAddress('0x00000000000000000000000000000000000000b2'),
  NOW = 1_800_000_000_000,
  DAY = 24 * 60 * 60_000
const found = {
  token: TOKEN,
  name: 'BAD\u202e',
  thief: THIEF,
  tx: `0x${'1'.repeat(64)}` as const,
  firstAt: NOW - 10 * DAY,
  lastAt: NOW - 5 * DAY,
  victims: 92,
  thefts: 113,
  late: 91,
}
let view: SirenView, state: object, asked: Record<string, unknown>[], time: number
beforeEach(() => {
  view = { at: NOW, since: NOW - 9 * DAY, read: 612_345, cases: [found] }
  state = { paused: false, sirens: false, pushes: true }
  asked = []
  // The page keeps an answer for some seconds, so every test starts later than the last one.
  time = (time || Date.now()) + 60_000
  vi.spyOn(Date, 'now').mockImplementation(() => time)
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url === '/api/siren') return Response.json(view)
    if (url !== '/guard' || !options?.body) return new Response('{}', { status: 503 })
    const request = JSON.parse(options.body as string) as Record<string, unknown>
    asked.push(request)
    if (request['do'] === 'sirens') state = { ...state, sirens: request['on'] }
    return Response.json(state)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test.each([
  [20_000, 'minute'],
  [7 * 60_000, '7 minutes'],
  [80 * 60_000, 'hour'],
  [5.5 * 3_600_000, '5 hours'],
])('claims only the time that it has listened (%i ms)', async (heard, words) => {
  view = { ...view, since: NOW - heard }
  await visit('/siren')
  visible(`All quiet. We’ve seen no theft in the last ${words}.`)
})

test('shows an old theft with its proof, and says that it is quiet now', async () => {
  await visit('/siren')
  visible('All quiet. We’ve seen no theft in the last 24 hours.')
  visible('We read 612,345 coin movements on Ink in the last 24 hours.')
  visible(/92 wallets without permission, over 5 days\. 91 of the 92 got their first coins after/)
  visible(THIEF)
  expect(screen.getByText('BAD')).toBeTruthy()
  expect(screen.getByRole('link', { name: /first theft/ }).getAttribute('href')).toContain(found.tx)
  visible('Turn on Night Watch')
})

test('rings when a token robbed somebody today', async () => {
  view = { ...view, cases: [{ ...found, lastAt: NOW - 60_000 }] }
  await visit('/siren')
  visible(/A token robbed somebody in the last 24 hours/)
})

test('a holder can ask for every theft', async () => {
  localStorage.setItem('tuffbo.watch', 'k'.repeat(43))
  await visit('/siren')
  const box = screen.getByRole('checkbox') as HTMLInputElement
  expect(box.checked).toBe(false)
  const { act, fireEvent } = await import('@testing-library/react')
  await act(async () => void fireEvent.click(box))
  expect(asked.at(-1)).toMatchObject({ do: 'sirens', on: true })
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
})

test('Smell the Address knows who took the coins', async () => {
  await visit('/smell-the-address')
  type('Address', THIEF)
  await click('Smell')
  visible(/Don’t send anything here\. This address took coins out of 92 wallets/)
})
