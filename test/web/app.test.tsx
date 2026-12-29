// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TOOLS, type ToolId } from '../../web/copy.ts'
import { Untrusted } from '../../web/arms/Untrusted.tsx'
import { pathOfOldLink, readRoute, toolPath } from '../../web/route.ts'
import { click, visit } from './page.tsx'

test.each([
  ['I want to buy a token', 'Test a token', 'Bite First'],
  ['Somebody gave me an address', 'Check an address', 'Smell the Address'],
  ['Everyone seems to be buying this token', 'Look at the crowd', 'Fake Crowd'],
  ['I want to send dollars', 'Send dollars', 'Dollar Account'],
  ['I clicked something, and now I’m worried', 'See my permissions', 'Let Go'],
])('%s: %s opens %s', async (sentence, situation, arm) => {
  await visit('')
  await click(sentence)
  await click(situation)
  expect(screen.getByRole('heading', { name: arm })).toBeTruthy()
})
test('the first screen names every pillar and every tool', async () => {
  await visit('')
  for (const pillar of ['Payments', 'Trading', 'Privacy', 'Security'])
    expect(screen.getByRole('heading', { name: pillar })).toBeTruthy()
  for (const { name } of Object.values(TOOLS))
    expect(screen.getByRole('button', { name: new RegExp(`^(?:Open the )?${name}`) })).toBeTruthy()
})
test('a sheet takes the focus and gives it back to the button that opened it', async () => {
  await visit('')
  await click(/^Bite First/)
  expect(document.activeElement?.textContent).toBe('Bite First')
  expect(document.activeElement?.tagName).toBe('H2')
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  })
  expect(screen.queryByRole('heading', { name: 'Bite First' })).toBeNull()
  expect(document.activeElement?.tagName).toBe('BUTTON')
  expect(document.activeElement?.textContent).toContain('Bite First')
})
test('hostile text stays text', () => {
  render(<Untrusted text={'<img src=x onerror=alert(1)>\u202Egnp.exe' + 'a'.repeat(500)} max={64} />)
  expect(document.querySelector('img')).toBeNull()
  expect(document.body.textContent).not.toContain('\u202E')
  expect([...document.body.textContent!].length).toBeLessThanOrEqual(65)
})
test.each(Object.keys(TOOLS) as ToolId[])('%s shows what leaves the device', async (tool) => {
  await visit(toolPath(tool))
  expect(screen.getByRole('region', { name: 'What leaves this device' })).toBeTruthy()
})
test.each(['/nothing', '/', '/__proto__', '/constructor', '/%E0%A4%A'])('%s shows the first screen', (path) =>
  expect(readRoute(path)).toEqual({ page: 'home' }),
)
test.each([
  ['#/arm/bite', '/bite-first'],
  ['#/arm/bite/0xabc/100?verdict=no-danger-found', '/bite-first/0xabc/100'],
  ['#/docs/ghost', '/docs/ghost'],
  ['#/how', '/docs/how'],
  ['#/arm/__proto__', '/'],
  ['#Lunch', null],
  ['', null],
])('the old link %s opens %s', (hash, path) => expect(pathOfOldLink(hash)).toBe(path))
test('a link opens its page in place, the back button returns, and the tab carries the name', async () => {
  await visit('/')
  /** Says whether the website took the click. If not, the test browser must not follow the link either. */
  const press = (init: MouseEventInit) => {
    let taken = false
    const last = (event: Event) => {
      taken = event.defaultPrevented
      event.preventDefault()
    }
    window.addEventListener('click', last, { once: true })
    act(() => void fireEvent.click(screen.getByRole('link', { name: 'Test a token' }), init))
    return taken
  }
  expect(press({ ctrlKey: true })).toBe(false)
  expect(location.pathname).toBe('/')
  expect(press({})).toBe(true)
  expect(location.pathname).toBe('/bite-first')
  expect(await screen.findByRole('heading', { name: 'Bite First' })).toBeTruthy()
  expect(document.title).toBe('Bite First | Tuffbo')
  await act(async () => {
    history.replaceState(null, '', '/')
    window.dispatchEvent(new Event('popstate'))
  })
  expect(screen.queryByRole('heading', { name: 'Bite First' })).toBeNull()
  expect(document.title).toBe('Tuffbo')
})
test('a link to an old check carries only the token and the block', () => {
  const token = '0x4200000000000000000000000000000000000006'
  expect(readRoute(toolPath('bite', token, '100'))).toEqual({
    page: 'arm',
    tool: 'bite',
    rest: [token, '100'],
  })
})
test('the limits page tells what the server and the nodes see', async () => {
  await visit('/docs/how')
  for (const text of [
    /not affiliated with Kraken or Ink/,
    /VPN or Tor/,
    /server sees/i,
    /nothing is watched in the background/i,
  ])
    expect(screen.getAllByText(text).length).toBeGreaterThan(0)
})
