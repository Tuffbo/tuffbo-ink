import type { Address } from 'viem'
import { findTwin } from '../src/bite/twins.ts'

const REAL: Address = '0xECFEF29306BFC7b8d4cE714A289a54f251e06338'
const COPY: Address = '0x305D776Ee40209482DbA2c1E27896fb1dFB99D01'
const pair = (address: string, usd: number | undefined, symbol = 'SIPHON', chainId = 'ink') => ({
  chainId,
  baseToken: { address, symbol, name: 'Siphons' },
  ...(usd !== undefined && { liquidity: { usd } }),
})
const found =
  (...pairs: unknown[]): typeof fetch =>
  async () =>
    Response.json({ pairs })

test('a copy is compared with the larger token of the same symbol', async () => {
  expect(
    await findTwin(COPY, 'SIPHON', found(pair(REAL, 168_910), pair(COPY, 1.91), pair(REAL, 123))),
  ).toEqual({ address: REAL, name: 'Siphons', usd: 168_910, ownUsd: 1.91 })
})
test('the largest token has no larger twin', async () => {
  expect(await findTwin(REAL, 'SIPHON', found(pair(REAL, 168_910), pair(COPY, 1.91)))).toBeNull()
})
test('letters that only look the same count as the same symbol', async () => {
  expect(await findTwin(COPY, 'SІPHON', found(pair(REAL, 5000), pair(COPY, 1, 'SІPHON')))).toMatchObject({
    address: REAL,
  }) // Cyrillic І
})
test.each([
  ['another symbol', pair(REAL, 5000, 'SIPHONX')],
  ['another chain', pair(REAL, 5000, 'SIPHON', 'base')],
  ['no known liquidity', pair(REAL, undefined)],
])('%s is not a twin', async (_, other) => {
  expect(await findTwin(COPY, 'SIPHON', found(other, pair(COPY, 1)))).toBeNull()
})
test.each([
  ['an error', async () => new Response('', { status: 429 })],
  ['an odd answer', async () => Response.json([])],
  [
    'a broken connection',
    async () => {
      throw new Error('down')
    },
  ],
  ['an invalid address', found(pair('javascript:alert(1)', 5000))],
] as [string, typeof fetch][])('%s is unknown, not "no twin"', async (_, fetchFn) => {
  expect(await findTwin(COPY, 'SIPHON', fetchFn)).toBe('unknown')
})
// The search only knows the spelling of the genuine token, so asking for the disguised one finds nothing.
test.each(['SІPHON', 'S1PHON', 'SIP\u200BHON', 'ＳＩＰＨＯＮ'])(
  'the disguised symbol %j still leads to the genuine token',
  async (symbol) => {
    const search: typeof fetch = async (url) =>
      Response.json({
        pairs: new URL(String(url)).searchParams.get('q') === 'SIPHON' ? [pair(REAL, 5000)] : [],
      })
    expect(await findTwin(COPY, symbol, search)).toMatchObject({ address: REAL })
  },
)
test('one failed search is unknown, unless the other one already found a twin', async () => {
  const search =
    (good: unknown[]): typeof fetch =>
    async (url) =>
      new URL(String(url)).searchParams.get('q') === 'SIPHON'
        ? Response.json({ pairs: good })
        : new Response('', { status: 429 })
  expect(await findTwin(COPY, 'S1PHON', search([]))).toBe('unknown')
  expect(await findTwin(COPY, 'S1PHON', search([pair(REAL, 5000)]))).toMatchObject({ address: REAL })
})
test('the symbol can not change the request', async () => {
  const asked: string[] = []
  await findTwin(COPY, 'A&q=B#c', async (url) => {
    asked.push(String(url))
    return Response.json({ pairs: [] })
  })
  expect(asked).toContain('https://api.dexscreener.com/latest/dex/search?q=A%26q%3DB%23c')
})
