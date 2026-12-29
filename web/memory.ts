import { isAddress, type Address } from 'viem'

/** Remembers in this browser which tokens were checked, at which block, and which of them were dangerous. */
export type Taste = { token: Address; block: string; danger: boolean }
const KEY = 'tastes',
  MOST = 50

function tastes(): Taste[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved)
      ? saved.filter(
          (t): t is Taste =>
            isAddress(t?.token) && /^[1-9]\d{0,11}$/.test(t.block) && typeof t.danger === 'boolean',
        )
      : []
  } catch {
    return []
  }
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const lastTaste = (token: string): Taste | undefined => tastes().find((t) => same(t.token, token))
export function rememberTaste(taste: Taste): void {
  // A full or closed storage only means that the comparison is not offered later.
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify([taste, ...tastes().filter((t) => !same(t.token, taste.token))].slice(0, MOST)),
    )
  } catch {
    /* nothing to do */
  }
}
