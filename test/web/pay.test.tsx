// @vitest-environment happy-dom
import { act, render, screen } from '@testing-library/react'
import { getAddress, type Address } from 'viem'
import { readHoldings } from '../../src/account/holdings.ts'
import { checkPayment } from '../../src/account/send.ts'
import { arrivals } from '../../src/pay/arrivals.ts'
import { DOLLARS } from '../../src/pay/dollars.ts'
import { payRequest } from '../../src/pay/pay.ts'
import { loadContacts } from '../../src/wallet/contacts.ts'
import { PayPage } from '../../web/PayPage.tsx'
import { findWallets } from '../../web/wallets.ts'
import { click, type, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({ getBlockNumber: async () => 500n }) }))
vi.mock('../../src/account/holdings.ts', { spy: true })
vi.mock('../../src/account/send.ts', { spy: true })
vi.mock('../../src/pay/arrivals.ts', { spy: true })
vi.mock('../../src/pay/pay.ts', { spy: true })
vi.mock('../../web/wallets.ts', { spy: true })
const ME = getAddress('0x00000000000000000000000000000000000000a1'),
  TO = getAddress('0x52908400098527886e0f7030069857d2e4169ee7'),
  HASH = `0x${'ab'.repeat(32)}` as const
const provider = { request: async () => [ME] as unknown }
const link = `?to=${TO}&amount=1.25&dollar=USDC&id=${'ab'.repeat(8)}`
const clear = { state: 'clear', receiver: { kind: 'wallet' }, known: null } as never
beforeEach(() => {
  vi.mocked(findWallets)
    .mockReset()
    .mockResolvedValue([{ name: 'Test', provider }])
  vi.mocked(checkPayment).mockReset().mockResolvedValue(clear)
  vi.mocked(payRequest).mockReset().mockResolvedValue({ state: 'paid', hash: HASH })
  vi.mocked(arrivals).mockReset().mockResolvedValue({ list: [], complete: true })
  vi.mocked(readHoldings)
    .mockReset()
    .mockResolvedValue({
      eth: 0n,
      tokens: [{ token: DOLLARS[0]!.address, amount: 7_500_000n }],
      unread: 0,
    } as never)
})
const open = (search: string, hash = '') =>
  act(async () => {
    render(<PayPage search={search} hash={hash} />)
  })
const payable = async () => {
  await open(link)
  await click(/connect a wallet/i)
}

test('the payer sees the amount, the whole address, and who wrote the note', async () => {
  await open(link, '#Logo%20design')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('1.25 USDC')
  visible(TO)
  visible('Logo design')
  visible(/Anyone can write anything/)
  expect(checkPayment).not.toHaveBeenCalled()
})
test.each([
  '',
  '?to=x&amount=1&dollar=USDC',
  `?to=${TO}&amount=1,5&dollar=USDC`,
  `?to=${TO}&amount=1&dollar=FAKE`,
])('a broken link "%s" offers nothing to pay', async (search) => {
  await open(search)
  visible('This link does not work')
  expect(screen.queryByRole('button')).toBeNull()
})
test('a checked payment is signed once, and the receipt is shown', async () => {
  await payable()
  expect(vi.mocked(checkPayment).mock.calls[0]![3]).toEqual({ feeIsPaid: true })
  await click('Pay 1.25 USDC')
  visible('You paid 1.25 USDC')
  expect(screen.getByRole('link', { name: /receipt/i }).getAttribute('href')).toContain(HASH)
  expect(vi.mocked(payRequest).mock.calls[0]![3]).toMatchObject({ to: TO, amount: 1_250_000n })
})
test.each(['lookalike', 'token-contract', 'nobody', 'yourself', 'nothing-arrives', 'less-arrives'])(
  'the danger "%s" closes the button',
  async (why) => {
    vi.mocked(checkPayment).mockResolvedValue({
      state: 'danger',
      why,
      contact: { name: 'Ann', address: ME },
    } as never)
    await payable()
    expect(screen.queryByRole('button', { name: /pay/i })).toBeNull()
  },
)
test('a check that did not work closes the button too', async () => {
  vi.mocked(checkPayment).mockResolvedValue({ state: 'unchecked' } as never)
  await payable()
  visible('We could not check this payment')
  expect(screen.queryByRole('button', { name: /pay/i })).toBeNull()
})
test('an unknown end offers to look again, and never to pay again', async () => {
  const again = vi.fn(async () => ({ state: 'already' as const }))
  vi.mocked(payRequest).mockResolvedValue({ state: 'unknown', again })
  await payable()
  await click('Pay 1.25 USDC')
  expect(screen.queryByRole('button', { name: /try again|pay/i })).toBeNull()
  await click('Look again')
  expect(again).toHaveBeenCalledOnce()
  visible('This is paid already')
})
test.each(['closed', 'smart-wallet'] as const)(
  'when we can’t pay the fee (%s), the payer can',
  async (why) => {
    const self = vi.fn(async () => ({ state: 'paid' as const, hash: HASH }))
    vi.mocked(payRequest).mockResolvedValue({ state: 'not-paid', why, self })
    await payable()
    await click('Pay 1.25 USDC')
    await click(/network fee myself/i)
    expect(self).toHaveBeenCalledOnce()
    visible('You paid 1.25 USDC')
  },
)
test('a second press while the wallet app is open does nothing', async () => {
  let done = (_: { state: 'paid'; hash: typeof HASH }) => {}
  const self = vi.fn(
    () =>
      new Promise<{ state: 'paid'; hash: typeof HASH }>((resolve) => {
        done = resolve
      }),
  )
  vi.mocked(payRequest).mockResolvedValue({ state: 'not-paid', why: 'closed', self })
  await payable()
  await click('Pay 1.25 USDC')
  const button = screen.getByRole('button', { name: /network fee myself/i })
  await act(async () => {
    button.click()
    button.click()
  })
  expect(self).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: /look at your wallet app/i })).toHaveProperty('disabled', true)
  await act(async () => {
    done({ state: 'paid', hash: HASH })
  })
})
test('without a wallet app the payer hears what to do', async () => {
  vi.mocked(findWallets).mockResolvedValue([])
  await payable()
  visible(/open this page in the browser inside your wallet app/)
})

const ask = async (amount: string, to: string = TO) => {
  await visit('/pay-link')
  type(/how much/i, amount)
  type(/which wallet gets/i, to)
  await click('Make the link')
}
test('a new link carries the amount, the address, and a number', async () => {
  await ask('25')
  const made = new URL(screen.getByText(/\/pay\?/).textContent!)
  expect([
    made.searchParams.get('to'),
    made.searchParams.get('dollar'),
    made.searchParams.get('id')?.length,
  ]).toEqual([TO, 'USDC', 16])
  visible(/Nothing yet/)
})
test('money that arrives is shown', async () => {
  vi.mocked(arrivals).mockResolvedValue({
    list: [{ from: ME, amount: 25_000_000n, hash: HASH, block: 501n }],
    complete: true,
  })
  await ask('25')
  visible('25.00 USDC arrived')
  visible(ME)
})
test.each([
  ['1,250', /with a point/],
  ['0', /at least 0.01/],
  ['abc', /at least 0.01/],
])('the amount "%s" is explained', async (amount, text) => {
  await ask(amount)
  visible(text)
})
test('an address with a wrong letter is refused', async () => {
  await ask(
    '25',
    TO.replace(/[a-f]$|[A-F]/, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())),
  )
  visible(/One letter in this address/)
})
test('a link to this page can’t choose who gets the money', async () => {
  await visit(`/pay-link/${TO}`)
  expect((screen.getByLabelText(/which wallet gets/i) as HTMLInputElement).value).toBe('')
})

const account = async () => {
  await visit('/dollar-account')
  await click('Connect your wallet')
}
test('the account shows the dollars', async () => {
  await account()
  visible('$7.50')
})
test('a balance that could not be read is not called zero', async () => {
  vi.mocked(readHoldings).mockResolvedValue({ eth: 0n, tokens: [], unread: 1 } as never)
  await account()
  visible('Your balance could not be read')
  expect(screen.queryByText('$0.00')).toBeNull()
})
test('a payment from the account is numbered, checked, and can be saved', async () => {
  await account()
  type(/to which address/i, TO)
  type(/how much/i, '2')
  await click('Check this payment')
  await click('Pay 2.00 USDC')
  expect(vi.mocked(payRequest).mock.calls[0]![3]).toMatchObject({
    to: TO as Address,
    amount: 2_000_000n,
    id: expect.any(String),
  })
  type(/give it a name/i, 'Ann')
  await click('Save')
  expect(loadContacts()).toMatchObject([{ name: 'Ann', address: TO }])
})
