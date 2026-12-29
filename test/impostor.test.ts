import type { Address } from 'viem'
import { OUR_TOKEN } from '../src/ourToken.ts'
import { checkImpostor } from '../src/bite/impostor.ts'

test.each([
  ['Ink', 'INK'],
  ['x', '$INK'],
  ['x', '\u0406NK'],
  ['Ink Token', 'X'],
])('%s / %s is flagged', (n, s) => {
  expect(checkImpostor(n, s).status).toBe('danger')
})
test.each([
  ['INK ROUTER', 'ROUTER'],
  ['inkat', 'INKAT'],
  ['Hookit', 'HKT'],
])('%s / %s is not flagged', (n, s) => {
  expect(checkImpostor(n, s).status).toBe('clear')
})
test.each(['lNK', '1NK', 'ÍNK', 'I\u200bNK', 'ＩＮＫ'])('lookalike letters %s are flagged', (s) => {
  expect(checkImpostor('x', s).status).toBe('danger')
})
test('the symbol is compared with every fake name too', () => {
  expect(checkImpostor('x', 'INKTOKEN').status).toBe('danger')
})
test.each([
  ['Official INK', 'INK2'],
  ['INK Airdrop', 'INKDROP'],
  ['INK Coin', 'INKCOIN'],
  ['Ink Foundation', 'INKF'],
  ['Wrapped INK', 'WINK'],
  ['Kraken Ink', 'KINK'],
  ['x', 'INK2'],
  ['The Official lnk Token', 'X'],
])('official claim %s / %s is flagged', (n, s) => {
  expect(checkImpostor(n, s).status).toBe('danger')
})
test.each([
  ['Wink', 'WINK'],
  ['Pink Coin', 'PINK'],
  ['Inkubator', 'INKUBATOR'],
  ['Inku Le Cat', 'INKU'],
  ['Drink Token', 'DRINK'],
])('ordinary name %s / %s is not flagged', (n, s) => {
  expect(checkImpostor(n, s).status).toBe('clear')
})
test.each([
  ['x', 'INK1'],
  ['x', 'INK10'],
  ['x', 'INK2021'],
  ['Official INK1', 'X'],
  ['Official I\u2060NK', 'X'],
  ['Official I\u00adNK', 'X'],
  ['\u041efficial INK', 'X'],
  ['INK \u0410ird\u0433op', 'X'],
  ['INK T\u03bfken', 'X'],
  ['x', '\u026a\u0274\u1d0b'],
])('digits and disguised letters %s / %s are flagged', (n, s) => {
  expect(checkImpostor(n, s).status).toBe('danger')
})
test('a huge name is not cleared and does not hang', () => {
  const start = Date.now()
  expect(checkImpostor('1'.repeat(200_000) + 'a', 'X').status).toBe('unknown')
  expect(Date.now() - start).toBeLessThan(500)
})
test('a long field does not hide a fake one', () => {
  expect(checkImpostor('a'.repeat(200), 'INK').status).toBe('danger')
  expect(checkImpostor('INK', 'a'.repeat(200)).status).toBe('danger')
  expect(checkImpostor(`INK${' '.repeat(200)}`, 'X').status).toBe('danger')
})

test.each(['\ua4f2\ua4e0\ua4d7', 'IN\u049c', 'IN\u0198', '\ua7aeNK', '\u2c92\u2c9a\u2c94'])(
  'letters of rare scripts in %s are seen through',
  (s) => {
    expect(checkImpostor('x', s).status).toBe('danger')
  },
)
test('an unknown letter in place of one of INK is not called clear', () => {
  expect(checkImpostor('x', 'IN\u16b2').status).toBe('unknown')
  for (const honest of ['\u6f22\u5b57\u4eba', 'PNK', 'I\u2764', 'KIN', '\u20bfTC'])
    expect(checkImpostor('x', honest).status).toBe('clear')
})
test('our own token is named as ours, and a copy of our name is a danger', () => {
  expect(checkImpostor('Tuffbo', 'TUFF', OUR_TOKEN.toLowerCase() as Address)).toMatchObject({
    status: 'clear',
    evidence: 'this is our own token, $TUFF',
  })
  const other = '0x1111111111111111111111111111111111111111'
  for (const [name, symbol] of [
    ['Tuffbo', 'TUFF'],
    ['TUFFBO', 'X'],
    ['x', '$tuffbo'],
    ['Tuff\u200bbo', 'TUFF'],
    ['Tuffbо', 'TUFF'],
    ['Tuffbo V2', 'TUFF2'],
  ])
    expect(checkImpostor(name!, symbol!, other)).toMatchObject({ status: 'danger' })
  // Other projects may use these letters without pretending to be us.
  expect(checkImpostor('Tuff Guy', 'TUFF', other).status).toBe('clear')
})
