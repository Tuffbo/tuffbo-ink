// @vitest-environment happy-dom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { HOME, SITUATIONS } from '../../web/copy.ts'
import { detect } from '../../web/detect.ts'
import { bite } from '../../src/bite/bite.ts'
import { click, type, visible, visit } from './page.tsx'

const A = '0x4200000000000000000000000000000000000006',
  FIELD = 'What do you want to check?'
vi.mock('../../web/detect.ts', { spy: true })
vi.mock('../../src/bite/bite.ts', { spy: true })
vi.mock('../../src/wallet/address.ts', { spy: true })
vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({ getBlockNumber: async () => 500n }) }))
beforeEach(() => {
  vi.mocked(detect).mockReset()
  vi.mocked(bite).mockReset()
})
const paste = async (text: string) => {
  await visit('')
  type(FIELD, text)
  await click('Check it')
}

test('a pasted token is tested at once', async () => {
  vi.mocked(detect).mockResolvedValue('bite')
  vi.mocked(bite).mockResolvedValue({
    token: A,
    verdict: 'danger',
    findings: [{ check: 'sell', status: 'danger', evidence: 'the sale was refused' }],
  })
  await paste(A)
  expect(screen.getByRole('heading', { name: 'Bite First' })).toBeTruthy()
  expect(bite).toHaveBeenCalled()
  visible('Danger found')
})
test('a pasted wallet address is compared at once', async () => {
  vi.mocked(detect).mockResolvedValue('smell')
  await paste(A)
  expect(screen.getByRole('heading', { name: 'Smell the Address' })).toBeTruthy()
  expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe(A)
})
test('an address that could not be read is asked about, not guessed', async () => {
  vi.mocked(detect).mockResolvedValue('unread')
  await paste(A)
  visible(/could not read this address/)
  vi.mocked(bite).mockResolvedValue({ token: A, verdict: 'cannot-check', findings: [] })
  await click('A token I want to buy')
  expect(screen.getByRole('heading', { name: 'Bite First' })).toBeTruthy()
})
test('what was pasted before does not come back in the next tool', async () => {
  vi.mocked(detect).mockResolvedValue('smell')
  await paste(A)
  await click('Close')
  await click('Somebody gave me an address')
  await click('Check an address')
  expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('')
})
test('an answer that comes after the visitor went on opens nothing', async () => {
  let answer = (_: 'bite') => {}
  vi.mocked(detect).mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  await paste(A)
  await click('I clicked something, and now I’m worried')
  await click('See my permissions')
  await act(async () => {
    answer('bite')
  })
  expect(screen.queryByRole('heading', { name: 'Bite First' })).toBeNull()
})
test('Enter checks, and Shift with Enter makes a new line', async () => {
  vi.mocked(detect).mockResolvedValue('nothing')
  await visit('')
  type(FIELD, 'hello')
  await act(async () => {
    fireEvent.keyDown(screen.getByLabelText(FIELD), { key: 'Enter', shiftKey: true })
  })
  expect(detect).not.toHaveBeenCalled()
  await act(async () => {
    fireEvent.keyDown(screen.getByLabelText(FIELD), { key: 'Enter' })
  })
  expect(detect).toHaveBeenCalledOnce()
})
test('someone who already clicked finds help on the first screen', async () => {
  await visit('')
  await click('I already clicked something')
  expect(screen.getByRole('heading', { name: 'Let Go' })).toBeTruthy()
})
test('every tool has a screen', async () => {
  await visit('')
  expect(screen.getByRole('button', { name: /^Ghost Trade/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Not open yet/ })).toBeNull()
})
test('a recovery phrase is gone from the page, and its owner is warned', async () => {
  vi.mocked(detect).mockResolvedValue('recovery-phrase')
  await paste('test test test test test test test test test test test junk')
  visible(/move your money to a new wallet now/)
  expect(document.body.innerHTML).not.toContain('test junk')
  for (const field of document.querySelectorAll<HTMLInputElement>('input, textarea'))
    expect(field.value).not.toContain('junk')
  expect(location.href).not.toContain('junk')
})
test('something that is not an address is told so and stays in the field', async () => {
  vi.mocked(detect).mockResolvedValue('nothing')
  await paste('hello')
  visible(HOME.nothing)
  expect((screen.getByLabelText(FIELD) as HTMLTextAreaElement).value).toBe('hello')
})
test('Tuffbo keeps showing the danger after the browser reports the new page', async () => {
  vi.mocked(detect).mockResolvedValue('bite')
  vi.mocked(bite).mockResolvedValue({
    token: A,
    verdict: 'danger',
    findings: [{ check: 'sell', status: 'danger', evidence: 'the sale was refused' }],
  })
  await paste(A)
  await act(async () => {
    window.dispatchEvent(new Event('popstate'))
  })
  visible('Danger found')
  expect(screen.getByAltText('Tuffbo is alarmed.')).toBeTruthy()
})

describe('the first page presents the product', () => {
  test('it says what it is and how it works in three steps', async () => {
    await visit('')
    const what = screen.getByRole('region', { name: HOME.what.title })
    expect(
      within(what)
        .getAllByRole('listitem')
        .map((step) => within(step).getByRole('heading').textContent),
    ).toEqual(HOME.what.steps.map((step) => step.title))
  })
  test('every sentence names the problem and what we do about it', async () => {
    await visit('')
    for (const { text, problem, answer } of SITUATIONS) {
      if (screen.getByRole('button', { name: text }).getAttribute('aria-expanded') === 'false')
        await click(text)
      visible(problem)
      visible(answer)
    }
  })
  test('it says where the token stands, promises no discount yet, and warns of fakes', async () => {
    await visit('')
    const token = screen.getByRole('region', { name: HOME.token.title })
    expect(token.textContent).toContain('If the address is different, it isn’t ours')
    expect(token.textContent).toContain('can drop to zero')
    expect(token.textContent).toContain('You’ll never need the token to check something')
    expect(token.textContent).not.toMatch(/fee|discount|pay less/i)
    expect(within(token).getByRole('link', { name: HOME.token.more }).getAttribute('href')).toBe(
      '/docs/token',
    )
  })
  test('it ends with something to do', async () => {
    await visit('')
    await click(HOME.end.check)
    expect(screen.getByRole('heading', { name: 'Bite First' })).toBeTruthy()
  })
})
test('the token has a page in the docs', async () => {
  await visit('/docs/token')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('About $TUFF')
})
test('it shows the same day without and with the tools, line by line', async () => {
  await visit('')
  const why = screen.getByRole('region', { name: HOME.why.title }),
    [alone, together] = within(why).getAllByRole('list')
  expect(within(alone!).getAllByRole('listitem')).toHaveLength(HOME.why.together.list.length)
  expect(
    within(together!)
      .getAllByRole('listitem')
      .map((li) => li.textContent),
  ).toEqual(HOME.why.together.list)
})
