import { findSecret } from '../src/secrets.ts'

const phrase = 'test test test test test test test test test test test junk',
  key = 'a1'.repeat(32)
test.each<[string, ReturnType<typeof findSecret>]>([
  [phrase, 'recovery-phrase'],
  [`my words: ${phrase.toUpperCase().replaceAll(' ', ', ')}`, 'recovery-phrase'],
  ['test test test test test test test test test test test', undefined],
  [key, 'private-key'],
  [`0x${key}`, 'private-key'],
  ['0x4200000000000000000000000000000000000006', undefined],
  ['see you at noon', undefined],
])('"%s" is %s', (text, wanted) => {
  expect(findSecret(text)).toBe(wanted)
})
