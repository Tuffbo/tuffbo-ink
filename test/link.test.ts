import { DOLLARS } from '../src/pay/dollars.ts'
import { nonceFor, readNote, readRequest, writeLink, type PayRequest } from '../src/pay/link.ts'

const TO = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
  [usdc, usdt0] = DOLLARS as [(typeof DOLLARS)[0], (typeof DOLLARS)[1]]
const ask = (more: Partial<PayRequest> = {}): PayRequest => ({
  to: TO,
  amount: 12_500_000n,
  dollar: usdc!,
  id: '00112233445566ff',
  ...more,
})
const read = (query: string) => readRequest(new URLSearchParams(query))
const good = `to=${TO}&amount=12.5&dollar=USDC&id=00112233445566ff`

test('a link gives back what was asked for, and the note stays behind the #', () => {
  const link = new URL(writeLink('https://tuffbo.example', ask(), 'Lunch & 100% café #2'))
  expect(link.pathname).toBe('/pay')
  expect(readRequest(link.searchParams)).toEqual(ask())
  expect(link.search).not.toContain('Lunch')
  expect(readNote(link.hash)).toBe('Lunch & 100% café #2')
})
test('both dollars work, and a link without a number can be used again and again', () => {
  expect(read(`to=${TO}&amount=3&dollar=USDT0`)).toEqual({ to: TO, amount: 3_000_000n, dollar: usdt0 })
})
test.each([
  ['a changed letter in the address', good.replace('5aAeb', '5aaeb')],
  ['no receiver', good.replace(TO, '')],
  ['nobody', good.replace(TO, `0x${'0'.repeat(40)}`)],
  ['the dollar itself', good.replace(TO, usdc!.address)],
  ['two amounts', `${good}&amount=1`],
  ['a comma', good.replace('12.5', '1,000')],
  ['less than a cent', good.replace('12.5', '0.009')],
  ['too many decimals', good.replace('12.5', '1.0000001')],
  ['a negative amount', good.replace('12.5', '-1')],
  ['another dollar', good.replace('USDC', 'USDX')],
  ['a strange number', good.replace('00112233445566ff', 'x')],
  ['something unknown', `${good}&verdict=clear`],
])('a link with %s is refused', (_, query) => {
  expect(read(query)).toBeNull()
})
test('a broken note is no note', () => {
  expect(readNote('#%E0%A4%A')).toBe('')
  expect(readNote('')).toBe('')
})
test('one person can not pay the same numbered link twice, but every other link is another payment', () => {
  expect(nonceFor(ask())).toBe(nonceFor(ask()))
  expect(
    new Set(
      [ask(), ask({ amount: 1n }), ask({ id: '10112233445566ff' }), ask({ dollar: usdt0! })].map(nonceFor),
    ).size,
  ).toBe(4)
  const { id: _, ...open } = ask()
  expect(nonceFor(open)).not.toBe(nonceFor(open))
})
