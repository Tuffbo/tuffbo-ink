import { readFileSync } from 'node:fs'
import * as copy from '../../web/copy.ts'
import { DOCS } from '../../web/docs.ts'
import { LEAVES } from '../../web/privacy.ts'

const css = readFileSync('web/styles/tokens.css', 'utf8')
const light = (name: string) => {
  const hex = new RegExp(`--${name}: #([0-9a-f]{6})`, 'i').exec(css)![1]!
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
test.each<[string, string, number]>([
  ['lilac', 'night', 7],
  ['lilac', 'shade', 7],
  ['dusk', 'shade', 7],
  ['night', 'orchid', 7],
  ['coral', 'shade', 4.5],
  ['amber', 'shade', 7],
  ['violet', 'night', 3],
  ['violet', 'shade', 3],
])('%s on %s has enough contrast', (front, back, min) => {
  const [a, b] = [light(front), light(back)].sort((x, y) => y - x)
  expect((a! + 0.05) / (b! + 0.05)).toBeGreaterThanOrEqual(min)
})

const texts = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(texts)
      : []
test('no text promises safety, being first, or a price', () => {
  const all = texts([{ ...copy }, LEAVES, DOCS])
  expect(all.length).toBeGreaterThan(80)
  for (const text of all) expect(text).not.toMatch(/\bsafe\b|first in the world|price will|guarantee/i)
})
