import { wordlist } from '@scure/bip39/wordlists/english'

const WORDS = new Set(wordlist)
const SHORTEST_PHRASE = 12

export type Secret = 'recovery-phrase' | 'private-key'

/** Looks for something that must never leave the device. Works on text without links. */
export function findSecret(text: string): Secret | undefined {
  let run = 0
  for (const [word] of text.toLowerCase().matchAll(/\p{L}+/gu)) {
    run = WORDS.has(word) ? run + 1 : 0
    if (run === SHORTEST_PHRASE) return 'recovery-phrase'
  }
  return /(?<![\da-z])(?:0x)?[\da-f]{64}(?![\da-z])/i.test(text) ? 'private-key' : undefined
}
