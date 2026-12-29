// @vitest-environment happy-dom
import { act, fireEvent, screen } from '@testing-library/react'
import { getAddress } from 'viem'
import type { GuardState, Problem } from '../../src/guard/guard.ts'
import { guardMessage } from '../../src/guard/message.ts'
import { OUR_TOKEN } from '../../src/ourToken.ts'
import { findWallets } from '../../web/wallets.ts'
import { click, type, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({ getBlockNumber: async () => 1n }) }))
vi.mock('../../web/wallets.ts', { spy: true })
const ME = getAddress('0x00000000000000000000000000000000000000a1'),
  TOKEN = getAddress('0x00000000000000000000000000000000000000b2'),
  SIGNATURE = `0x${'11'.repeat(65)}`

const state = (more: Partial<GuardState> = {}): GuardState => ({
  owner: ME,
  paused: false,
  wallets: [{ address: ME, looked: true, tokens: [{ address: TOKEN, name: 'Dog Coin', bad: false }] }],
  notes: [],
  pushes: false,
  hasApiKey: false,
  quiet: [],
  pings: false,
  sirens: false,
  ...more,
})
type Asked = { do: string; [more: string]: unknown }
let asked: Asked[] = [],
  answers: Record<string, object> = {}
const signed = vi.fn(async (_request: { method: string; params?: unknown }): Promise<unknown> => SIGNATURE)
beforeEach(() => {
  asked = []
  answers = { connect: { key: 'secret' }, state: state() }
  signed.mockClear()
  vi.mocked(findWallets).mockResolvedValue([
    {
      name: 'Test',
      provider: {
        request: async (request: { method: string }) =>
          request.method === 'eth_requestAccounts' ? [ME] : signed(request),
      },
    },
  ])
  vi.stubGlobal('fetch', async (_url: string, { body }: { body: string }) => {
    const request = JSON.parse(body) as Asked
    asked.push(request)
    return { json: async () => answers[request.do] ?? answers['state'] }
  })
})
afterEach(() => vi.unstubAllGlobals())
const refuse = (problem: Problem) => ({ problem })
const start = async () => {
  await visit('/night-watch')
  await click(/connect your wallet/i)
  await click('Start watching')
}
const signedIn = async (more: Partial<GuardState> = {}) => {
  localStorage.setItem('tuffbo.watch', 'secret')
  answers['state'] = state(more)
  await visit('/night-watch')
}

test('the wallet signs the same text that the server checks, and the browser stays signed in', async () => {
  await start()
  const sent = asked[0]!
  expect(sent).toMatchObject({ do: 'connect', address: ME, signature: SIGNATURE })
  const [hex] = (signed.mock.calls[0]![0] as { params: string[] }).params
  expect(Buffer.from(hex!.slice(2), 'hex').toString()).toBe(guardMessage(ME, sent['issued'] as number))
  visible('Dog Coin')
  expect(localStorage.getItem('tuffbo.watch')).toBe('secret')
})
test('too few $TUFF is said plainly, with a way to our token', async () => {
  answers['connect'] = refuse('too-few')
  await start()
  visible('This wallet holds less than 100,000 $TUFF.')
  await click('Look at $TUFF')
  expect(location.pathname).toBe(`/bite-first/${OUR_TOKEN}`)
})
test('a refused signature asks our server nothing', async () => {
  signed.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 4001 }))
  await start()
  visible(/you refused the request/i)
  expect(asked).toEqual([])
})
test('a code from another browser signs this one in', async () => {
  answers['join'] = { key: 'second' }
  await visit('/night-watch')
  type('Code from the other browser', 'ABCDE-FGHJK')
  await click('Connect this one')
  expect(asked[0]).toEqual({ do: 'join', code: 'ABCDE-FGHJK' })
  visible('Dog Coin')
})
test('a bad token is on top, and a warning about a permission leads to Let Go', async () => {
  const path = `/let-go/${ME}/${TOKEN}/${OUR_TOKEN}`
  await signedIn({
    wallets: [{ address: ME, looked: true, tokens: [{ address: TOKEN, name: 'Dog Coin', bad: true }] }],
    notes: [{ at: Date.now(), wallet: ME, text: 'Something may move your Dog Coin', path }],
  })
  visible('1 token looks bad')
  visible(/^\. Looks bad$/)
  await click('Look at permissions')
  expect(location.pathname).toBe(path)
})
test('a first look that is not done is not called quiet', async () => {
  await signedIn({ wallets: [{ address: ME, looked: false, tokens: [] }] })
  expect(screen.getAllByText(/taking a first look/i).length).toBeGreaterThan(0)
  expect(screen.queryByText(/^On duty/)).toBeNull()
})
test('no answer is not called quiet either', async () => {
  localStorage.setItem('tuffbo.watch', 'secret')
  answers['state'] = refuse('no-answer')
  await visit('/night-watch')
  visible(/no answer right now/i)
  expect(localStorage.getItem('tuffbo.watch')).toBe('secret')
})
test('a paused wallet is told so', async () => {
  await signedIn({ paused: true })
  visible(/you get no warnings/i)
})
test('a browser without notifications gets another way', async () => {
  await signedIn()
  await click('Turn on notifications')
  visible(/Add to Home Screen/)
})
test('a test notification says what to do when nothing pops up', async () => {
  const showNotification = vi.fn(async () => {})
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ showNotification }) },
  })
  await signedIn({ pushes: true })
  await click('Show me a test')
  expect(showNotification).toHaveBeenCalledOnce()
  visible(/your device is hiding notifications/)
  Reflect.deleteProperty(navigator, 'serviceWorker')
})
test('news about money can be turned off', async () => {
  await signedIn({ quiet: ['in'] })
  const out = screen.getByLabelText(/money leaves/) as HTMLInputElement
  expect(out.checked).toBe(true)
  expect((screen.getByLabelText(/I get paid/) as HTMLInputElement).checked).toBe(false)
  await act(async () => fireEvent.click(out))
  expect(asked.at(-1)).toEqual({ do: 'quiet', topic: 'out', on: true, key: 'secret' })
})
test('the key for programs is shown once, together with how to use it', async () => {
  answers['api-key'] = { apiKey: 'api-secret' }
  await signedIn()
  await click('Make a key')
  visible('api-secret')
  visible(/Authorization: Bearer YOUR_KEY/)
})
test('everything is deleted only after a second press', async () => {
  answers['leave'] = { deleted: true }
  await signedIn()
  await click('Stop and delete')
  expect(asked.some((a) => a.do === 'leave')).toBe(false)
  await click('Yes, delete everything')
  await act(async () => {})
  expect(asked.at(-1)).toEqual({ do: 'leave', key: 'secret' })
  expect(localStorage.getItem('tuffbo.watch')).toBeNull()
  visible(/we deleted what we had/i)
})
test('a browser that the server forgot has to sign in again', async () => {
  localStorage.setItem('tuffbo.watch', 'old')
  answers['state'] = refuse('signed-out')
  await visit('/night-watch')
  visible(/isn’t signed in anymore/)
  expect(localStorage.getItem('tuffbo.watch')).toBeNull()
})
