// @vitest-environment happy-dom
import { ghostsGiven, rememberGhosts } from '../../web/ghost.ts'
const keys = (n: string) => ({ spend: `0x${n.repeat(32)}`, view: `0x${'22'.repeat(32)}` }) as const
test('a browser that stores nothing says so, and this visit still never gives an address twice', () => {
  const broken = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full')
  })
  expect(rememberGhosts(keys('11'), 3)).toBe(false)
  expect(ghostsGiven(keys('11'))).toBe(3)
  broken.mockRestore()
})
test('the count never goes down', () => {
  expect(rememberGhosts(keys('12'), 4)).toBe(true)
  expect(rememberGhosts(keys('12'), 2)).toBe(true)
  expect(ghostsGiven(keys('12'))).toBe(4)
  expect(ghostsGiven(keys('13'))).toBe(0)
})
