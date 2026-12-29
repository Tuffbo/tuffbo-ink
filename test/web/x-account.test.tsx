// @vitest-environment happy-dom
import { screen, within } from '@testing-library/react'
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
