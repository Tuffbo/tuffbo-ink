// @vitest-environment happy-dom
import { act, screen } from '@testing-library/react'
import { getAddress, type Address } from 'viem'
import { tasteAgain } from '../../src/bite/again.ts'
import { bite } from '../../src/bite/bite.ts'
import type { BiteReport, Finding } from '../../src/bite/types.ts'
import { readKind } from '../../src/wallet/address.ts'
import { readApprovals, type Approval } from '../../src/wallet/approvals.ts'
import { saveContact } from '../../src/wallet/contacts.ts'
import { revoke } from '../../src/wallet/revoke.ts'
import { click, type, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({ getBlockNumber: async () => 500n }) }))
vi.mock('../../src/bite/bite.ts', { spy: true })
vi.mock('../../src/bite/again.ts', { spy: true })
vi.mock('../../src/wallet/address.ts', { spy: true })
vi.mock('../../src/wallet/approvals.ts', { spy: true })
vi.mock('../../src/wallet/revoke.ts', { spy: true })
const A: Address = '0x00000000000000000000000000000000000000A1',
  B: Address = '0x00000000000000000000000000000000000000b2'
const clear = (check: Finding['check']): Finding => ({
  check,
  status: 'clear',
  evidence: `${check} evidence`,
})
const report = (more: Partial<BiteReport> = {}): BiteReport => ({
  token: A,
  verdict: 'no-danger-found',
  findings: [clear('sell'), clear('theft'), clear('impostor')],
  ...more,
})
const status = () => screen.getByRole('status').textContent
beforeEach(() => {
  vi.mocked(bite).mockReset().mockResolvedValue(report())
  vi.mocked(revoke).mockReset().mockResolvedValue('revoked')
  vi.mocked(readKind).mockReset().mockResolvedValue({ kind: 'wallet', sent: 3 })
  vi.mocked(readApprovals).mockReset().mockResolvedValue({ approvals: [], builtIn: [], unread: 0 })
  window.dispatchEvent(new Event('focus'))
})
const taste = async (token: string = A) => {
  type(/token address/i, token)
  await click('Taste')
}
const checked = async (more: Partial<BiteReport>) => {
  vi.mocked(bite).mockResolvedValue(report(more))
  await visit('/bite-first')
  await taste()
}

test.each<[BiteReport['verdict'], string]>([
  ['danger', 'Danger found'],
  ['no-danger-found', 'No danger found among the things we check'],
  ['cannot-check', 'Can’t be checked'],
])('%s reads "%s"', async (verdict, text) => {
  await checked({ verdict })
  expect(status()).toContain(text)
})
test('a clean result says what can still go wrong', async () => {
  await checked({})
  visible(/can wait, recognise our check, or change later/)
})
test('the exit notice says whom it concerns', async () => {
  await checked({ exit: 'code-runs' })
  visible(/only if you add liquidity/)
})
test('gaps and a larger twin are named', async () => {
  await checked({
    notChecked: ['who owns the pool'],
    twin: { address: B, name: 'Real One', usd: 90_000, ownUsd: 100 },
  })
  visible(/who owns the pool/)
  visible(/Real One/)
  visible(B)
})
test('a twin search that failed is named', async () => {
  await checked({ twin: 'unknown' })
  visible(/could not look for a larger token/i)
})
test('an older check that finishes late does not replace a newer one', async () => {
  const done: Record<string, (r: BiteReport) => void> = {}
  vi.mocked(bite).mockImplementation(
    (_, token) =>
      new Promise((resolve) => {
        done[token] = resolve
      }),
  )
  await visit('/bite-first')
  await taste(A)
  await taste(B)
  await act(async () => done[B]!(report({ token: B, verdict: 'danger' })))
  await act(async () => done[A]!(report()))
  expect(status()).toContain('Danger found')
})
test('a crash in the check is not a clean result', async () => {
  vi.mocked(bite).mockRejectedValue(new Error('boom'))
  await visit('/bite-first')
  await taste()
  expect(status()).toContain('Can’t be checked')
})
test('a link to an old check compares it with now, and never believes a result in the link', async () => {
  vi.mocked(tasteAgain).mockResolvedValue({
    then: report(),
    now: report({ verdict: 'danger' }),
    changed: 'worse',
  })
  await visit(`/bite-first/${A}/100?verdict=no-danger-found`)
  expect(status()).toContain('This token has changed. Danger found now.')
})
test.each(['0', '-1', 'abc', '99999999999999999999'])(
  'block %s in a link is refused in plain words',
  async (block) => {
    await visit(`/bite-first/${A}/${block}`)
    expect(status()).toContain('This link has no valid block')
  },
)

const PHRASE = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
const smell = async (address: string) => {
  await visit('/smell-the-address')
  type(/^address/i, address)
  await click('Smell')
}
const MARA: Address = '0xABCDef0000000000000000000000000000012345',
  LOOKALIKE: Address = '0xabcdeF9999999999999999999999999999912345'
test('a lookalike shows both addresses with the difference marked', async () => {
  saveContact({ name: 'Mara', address: MARA })
  await smell(LOOKALIKE)
  expect(status()).toContain('This is not the address of Mara')
  expect(document.querySelectorAll('mark').length).toBeGreaterThan(0)
})
test('a known address is recognised even if Ink does not answer', async () => {
  saveContact({ name: 'Mara', address: MARA })
  vi.mocked(readKind).mockRejectedValue(new Error('down'))
  await smell(MARA)
  expect(status()).toContain('This is the address of Mara')
  visible(/could not read this address/i)
})
test('a new address can be saved and removed', async () => {
  await smell(B)
  type(/name/i, 'Shop')
  await click('Save this address')
  visible('Shop')
  await click('Remove Shop')
  expect(screen.queryByText('Shop')).toBeNull()
})

const right = (more: Partial<Approval> = {}): Approval => ({
  token: A,
  spender: B,
  name: 'Some Router',
  amount: 5n,
  unlimited: true,
  via: 'token',
  status: 'active',
  ...more,
})
const letGo = async (found: Partial<Awaited<ReturnType<typeof readApprovals>>> = {}) => {
  vi.mocked(readApprovals).mockResolvedValue({ approvals: [], builtIn: [], unread: 0, ...found })
  await visit('/let-go')
  type('Your wallet address', A)
  await click('Look')
}
test('the list says that it is not complete, and nothing found is not called clean', async () => {
  await letGo()
  visible(/this list is not complete/i)
  expect(status()).toContain('No permissions found for the contracts on our list')
})
test('unread permissions are counted, not hidden', async () => {
  await letGo({ unread: 3 })
  expect(status()).toContain('3 permissions could not be read')
})
test('a failed read is not an empty list', async () => {
  await visit('/let-go')
  vi.mocked(readApprovals).mockRejectedValue(new Error('down'))
  type('Your wallet address', A)
  await click('Look')
  expect(status()).toContain('Can’t be checked')
})
test('a warning of Night Watch opens the one permission, also for a contract that nobody knows', async () => {
  const token = getAddress(`0x${'c1'.repeat(20)}`),
    spender = getAddress(`0x${'d2'.repeat(20)}`)
  vi.mocked(readApprovals)
    .mockReset()
    .mockResolvedValue({
      approvals: [right({ token, spender, name: spender, amount: 7n, unlimited: false })],
      builtIn: [],
      unread: 0,
    })
  await visit(`/let-go/${A}/${token}/${spender}`)
  const [, owner, tokens, spenders] = vi.mocked(readApprovals).mock.calls[0]!
  expect(owner).toBe(getAddress(A))
  expect(tokens).toContain(token)
  expect(spenders).toContainEqual({ address: spender, name: spender, status: 'active' })
  visible(/a limited amount of/)
})
test('a broken link asks nothing', async () => {
  vi.mocked(readApprovals).mockReset()
  await visit(`/let-go/${A}/nonsense`)
  expect(readApprovals).not.toHaveBeenCalled()
})
test('a delegation explains when it is normal', async () => {
  vi.mocked(readKind).mockResolvedValue({ kind: 'delegated', to: B, sent: 2 })
  await letGo()
  visible(/normal if you turned on a smart wallet/i)
})
test.each<[Awaited<ReturnType<typeof revoke>>, RegExp, boolean]>([
  ['revoked', /The permission is gone/, true],
  ['refused', /You refused the request/, false],
  ['wrong-wallet', /connected to another address/, false],
  ['failed', /did not confirm/, false],
])('%s is told in plain words', async (result, text, gone) => {
  vi.mocked(revoke).mockResolvedValue(result)
  Object.assign(window, { ethereum: { request: vi.fn() } })
  await letGo({ approvals: [right()] })
  await click(/^Let go of/)
  await screen.findByText(text)
  expect(screen.queryByRole('button', { name: /^Let go of/ }) === null).toBe(gone)
})
test('without a wallet app, the button explains what is missing', async () => {
  delete (window as { ethereum?: unknown }).ethereum
  await letGo({ approvals: [right()] })
  await click(/^Let go of/)
  await screen.findByText(/No wallet app was found/)
  expect(revoke).not.toHaveBeenCalled()
})
test('a well-known token that can’t be tested is recognised by its published address', async () => {
  const USDT0: Address = '0x0200C29006150606B650577BBE7B6248F58470c1'
  await visit('/bite-first')
  vi.mocked(bite).mockResolvedValue(report({ token: USDT0, verdict: 'cannot-check' }))
  await taste(USDT0)
  expect(status()).toContain('Can’t be checked')
  visible(/published address of USD₮0/)
  expect(screen.queryByText(/leave the token alone/)).toBeNull()
  vi.mocked(bite).mockResolvedValue(report({ verdict: 'cannot-check' }))
  await taste(A)
  visible(/leave the token alone/)
})
test('every answer fits its question', async () => {
  await checked({
    verdict: 'danger',
    findings: [
      clear('sell'),
      { check: 'theft', status: 'danger', evidence: 'x' },
      { check: 'drain', status: 'unknown', evidence: 'y' },
    ],
  })
  const rows = [...document.querySelectorAll('.findings li')].map((li) => li.textContent)
  expect(rows[0]).toBe('Can you sell it again? yes, in our test')
  expect(rows[1]).toContain('Can someone take it out of your wallet? yes')
  expect(rows[2]).toContain('Can someone empty the pool? could not be checked')
})
test('an answer for one wallet is not shown for another', async () => {
  let finish!: (r: 'revoked') => void
  vi.mocked(revoke).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  Object.assign(window, { ethereum: { request: vi.fn() } })
  await letGo({ approvals: [right()] })
  await click(/^Let go of/)
  await vi.waitFor(() => expect(revoke).toHaveBeenCalled())
  type('Your wallet address', B)
  await click('Look')
  await act(async () => finish('revoked'))
  expect(screen.getByRole('button', { name: /^Let go of/ })).toBeTruthy()
  expect(status()).toContain('You gave 1 permission')
})
