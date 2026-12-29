// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { visit } from './page.tsx'

const X = 'https://x.com/tuffboAI'
test('the footer leads to our X account', async () => {
  await visit('/')
  const link = within(screen.getByRole('contentinfo')).getByRole('link', { name: /@tuffboAI on X/ })
  expect(link.getAttribute('href')).toBe(X)
  expect(link.getAttribute('rel')).toContain('noopener')
})
test('the page about the token names the account, so that a fake one can be told apart', async () => {
  await visit('/docs/token')
  expect(document.body.textContent).toContain('Our X account is @tuffboAI')
})
test.each([
  ['Tuffbo on X', X],
  ['Our code on GitHub', 'https://github.com/Tuffbo/tuffbo-ink'],
])('the header leads to %s on every page', async (name, href) => {
  for (const path of ['/', '/docs', '/bite-first']) {
    await visit(path)
    const link = within(screen.getAllByRole('banner')[0]!).getByRole('link', { name })
    expect(link.getAttribute('href')).toBe(href)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    cleanup()
  }
})
