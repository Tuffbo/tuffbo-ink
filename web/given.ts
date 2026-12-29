import { keccak256, slice } from 'viem'
import { metaOf, type Keys } from '../src/shadow/oneTime.ts'

/** The name of the entry is a hash, so that this browser does not store which wallet owns the addresses. */
const nameOf = (keys: Keys) => `octopus.given.${slice(keccak256(metaOf(keys)), 0, 8)}`

/** How many one-time addresses were given out on this device. */
export function givenOut(keys: Keys): number {
  try {
    const n = Number(localStorage.getItem(nameOf(keys)) ?? 0)
    return Number.isInteger(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}
export function rememberGiven(keys: Keys, count: number): void {
  try {
    localStorage.setItem(nameOf(keys), String(count))
  } catch {
    /* This visit still remembers it. */
  }
}
