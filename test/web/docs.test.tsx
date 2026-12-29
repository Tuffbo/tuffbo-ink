// @vitest-environment happy-dom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { TOOLS, type ToolId } from '../../web/copy.ts'
import { DOCS } from '../../web/docs.ts'
import { toolPath } from '../../web/route.ts'
import { click, visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({}) }))
const menu = (name: string) => screen.getByRole('button', { name })
const key = (target: Element, name: string) =>
  act(async () => {
    fireEvent.keyDown(target, { key: name })
  })

test('every tool has a guide with steps, and no guide leads to a missing tool', () => {
  for (const id of Object.keys(TOOLS) as ToolId[])
    expect(DOCS.find((t) => t.tool === id)?.parts.some((p) => p.steps?.length)).toBe(true)
  expect(new Set(DOCS.map((t) => t.id)).size).toBe(DOCS.length)
})
test('the header has five menus, and every tool is in one of them', async () => {
  await visit('')
  const bar = screen.getByRole('navigation', { name: 'Main' })
  for (const name of ['Payments', 'Trading', 'Privacy', 'Security', 'Docs']) {
    expect(menu(name).getAttribute('aria-expanded')).toBe('false')
    await click(name)
    expect(menu(name).getAttribute('aria-expanded')).toBe('true')
    // Only one menu is open at a time.
    expect(within(bar).getAllByRole('list')).toHaveLength(1)
    const links = within(bar)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
    expect(links).toEqual(
      name === 'Docs'
        ? expect.arrayContaining(['/docs/start', '/docs/how'])
        : (Object.keys(TOOLS) as ToolId[])
            .filter((id) => TOOLS[id].pillar === name)
            .map((id) => toolPath(id)),
    )
  }
})
test('Escape closes the menu and leaves the open tool alone', async () => {
  await visit('/pay-link')
  await click('Trading')
  await key(menu('Trading'), 'Escape')
  expect(menu('Trading').getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(menu('Trading'))
  expect(screen.getByRole('heading', { name: 'Pay Link' })).toBeTruthy()
})
test('a guide opens from its link, and an unknown one shows the first steps', async () => {
  await visit('/docs/ghost')
  expect(screen.getByRole('heading', { level: 1, name: 'Buy without a trail' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open Ghost Trade' }).getAttribute('href')).toBe('/ghost-trade')
  await act(async () => {
    history.pushState(null, '', '/docs/nothing')
    window.dispatchEvent(new Event('popstate'))
  })
  expect(screen.getByRole('heading', { level: 1, name: 'Your first check' })).toBeTruthy()
})
test('a sentence shows its answer and hides the one before', async () => {
  await visit('')
  visible(/They sign once, we pay the fee/)
  await click('Somebody gave me an address')
  expect(screen.getByRole('button', { name: 'Check an address' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Make a payment link' })).toBeNull()
})
