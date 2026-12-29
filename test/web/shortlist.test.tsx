// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/react'
import { getAddress } from 'viem'
import type { ShortlistView } from '../../src/shortlist/list.ts'
import { click, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({ getBlockNumber: async () => 1n }) }))
const A = getAddress('0x00000000000000000000000000000000000000a1'),
  B = getAddress('0x00000000000000000000000000000000000000b2'),
  C = getAddress('0x00000000000000000000000000000000000000c3')
const NOW = 1_800_000_000_000
const entry = { token: A, name: 'GOOD', usd: 5_210, volume: 900, made: NOW, passedAt: NOW, testedAt: NOW }
const VIEW: ShortlistView = {
  at: NOW + 12 * 60_000,
  isHolder: false,
  counts: { launched: 2_714, shown: 1_389, funded: 18, passed: 4 },
  list: [entry],
  early: 3,
  traps: [
    { ...entry, token: B, name: 'BAD\u202e', volume: 728_847, dangers: ['sell', 'drain'], wasListed: true },
  ],
  dry: [{ ...entry, token: C, name: 'GONE', usd: 0.2 }],
}
let shown: ShortlistView | 'down', state: object, asked: { do: string; [more: string]: unknown }[]
beforeEach(() => {
  shown = VIEW
  asked = []
  state = { pings: false, pushes: false }
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url === '/api/shortlist')
      return shown === 'down' ? new Response('{}', { status: 503 }) : Response.json(shown)
    const request = JSON.parse(options!.body as string) as (typeof asked)[0]
    asked.push(request)
    if (request.do === 'shortlist')
      return Response.json(
        shown === 'down' ? { problem: 'no-answer' } : { ...shown, isHolder: true, early: 0 },
      )
    if (request.do === 'pings') state = { ...state, pings: request['on'] }
    return Response.json(state)
  })
})
afterEach(() => vi.unstubAllGlobals())

test('shows what passed, what was caught, and that holders see more', async () => {
  await visit('/shortlist')
  // The page behind the tool shows the same numbers.
  expect(screen.getAllByText('2,714').length).toBeGreaterThan(0)
  visible('$5,210 in the pool. Passed 12 min ago, last tested 12 min ago.')
  visible('3 more passed in the last hour. Holders can already see them.')
  visible('People traded $728,847 of it in 24 hours. It was on our list before it turned bad.')
  visible('Only less than $1 is left in the pool, so selling brings almost nothing.')
  // The name comes from the maker of the token, so signs that turn the text around are taken out.
  expect(document.body.textContent).not.toContain('\u202e')
  expect(asked).toEqual([])
  await click(`Test it again: ${A}`)
  expect(location.pathname).toBe(`/bite-first/${A}`)
})

test('a holder sees everything at once and can turn on pings', async () => {
  localStorage.setItem('tuffbo.watch', 'secret')
  await visit('/shortlist')
  visible('You see everything right away')
  expect(screen.queryByText(/Holders can already see/)).toBeNull()
  expect(asked[0]).toEqual({ do: 'shortlist', key: 'secret' })
  const box = screen.getByLabelText('Ping me when a new token passes')
  expect(box).toHaveProperty('checked', false)
  const { act } = await import('@testing-library/react')
  await act(async () => box.click())
  expect(asked.at(-1)).toEqual({ do: 'pings', key: 'secret', on: true })
  // A ping without notifications would never arrive.
  visible('Notifications are still off in this browser.')
})

test('without an answer the page says so and shows no zeros', async () => {
  shown = 'down'
  await visit('/shortlist')
  visible(/We can’t get the list right now/)
  cleanup()
  shown = { ...VIEW, at: 0 }
  await visit('/shortlist')
  visible(/We can’t get the list right now/)
})

test('the home page shows the real numbers, or none', async () => {
  await visit('/')
  visible('2,714 tokens launched on Ink in 24 hours. 4 made our list.')
  cleanup()
  shown = 'down'
  await visit('/')
  visible('Thousands of tokens launch on Ink. Only a few make our list.')
})
