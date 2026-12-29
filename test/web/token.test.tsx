// @vitest-environment happy-dom
import { getAddress } from 'viem'
import { screen, within } from '@testing-library/react'
import { HOME } from '../../web/copy.ts'
import { click, visit } from './page.tsx'

/** Written out here on purpose: a typing error in the source must not go unnoticed. */
const ADDRESS = '0x5b2b5ff510b7a72acb8ecddb5037d9fcbb0dde08'
test.each([
  ['/', HOME.token.title],
  ['/docs/token', 'The address'],
])('%s shows the whole address of our token, with a copy button and links', async (path, title) => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  await visit(path)
  const part = screen.getByRole('heading', { name: title }).closest('section')!,
    link = (name: RegExp) => within(part).getByRole('link', { name }).getAttribute('href')
  expect(part.querySelector('code')!.textContent).toBe(getAddress(ADDRESS))
  await click('Copy the address')
  expect(writeText).toHaveBeenCalledWith(getAddress(ADDRESS))
  expect(screen.getByRole('button', { name: 'Address copied' })).toBeTruthy()
  expect(link(/Test it/)).toBe(`/bite-first/${getAddress(ADDRESS)}`)
  expect(link(/chart/)).toBe(`https://dexscreener.com/ink/${getAddress(ADDRESS)}`)
  expect(link(/explorer/)).toBe(`https://explorer.inkonchain.com/token/${getAddress(ADDRESS)}`)
})
