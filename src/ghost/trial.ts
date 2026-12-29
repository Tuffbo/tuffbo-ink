import { gcm } from '@noble/ciphers/aes'
import { concatBytes, hexToBytes } from '@noble/hashes/utils.js'
import { sha256, sha512 } from '@noble/hashes/sha2.js'

/** What it takes to find out if an entry is ours: with one of these points and our key, the text opens. */
export type Riddle = { points: Uint8Array[]; iv: Uint8Array; sealed: Uint8Array }
export type Multiply = (point: Uint8Array, scalar: Uint8Array) => Uint8Array

const ORDER = 2n ** 252n + 27742317777372353535851937790883648493n,
  hex = (text: string) => hexToBytes(text.replace(/^0x/, ''))

/** Null for every entry that does not look as expected. The kit has to look at those itself. */
export function riddleOf(leaf: any): Riddle | null {
  try {
    if (leaf.commitmentType === 'TransactCommitmentV2') {
      const { ciphertext: c, blindedSenderViewingKey, blindedReceiverViewingKey, memo } = leaf.ciphertext
      return shaped({
        points: [hex(blindedSenderViewingKey), hex(blindedReceiverViewingKey)],
        iv: hex(c.iv),
        sealed: concatBytes(...c.data.map(hex), hex(memo), hex(c.tag)),
      })
    }
    if (leaf.commitmentType === 'ShieldCommitment') {
      const [first, second] = leaf.encryptedBundle.map(hex) as [Uint8Array, Uint8Array]
      return shaped({
        points: [hex(leaf.shieldKey)],
        iv: first.slice(0, 16),
        sealed: concatBytes(second.slice(0, 16), first.slice(16, 32)),
      })
    }
  } catch {
    /* Not as expected. */
  }
  return null
}
const shaped = (r: Riddle): Riddle | null =>
  r.iv.length === 16 && r.sealed.length > 16 && r.points.every((p) => p.length === 32) ? r : null

/** The number that belongs to a viewing key, as 32 bytes with the largest first. */
export function scalarOf(viewingKey: Uint8Array): Uint8Array {
  const head = sha512(viewingKey).slice(0, 32)
  head[0]! &= 248
  head[31]! = (head[31]! & 127) | 64
  const number = head.reduceRight((sum, byte) => sum * 256n + BigInt(byte), 0n) % ORDER
  return hexToBytes((number || ORDER).toString(16).padStart(64, '0'))
}

export function isOurs({ points, iv, sealed }: Riddle, scalar: Uint8Array, multiply: Multiply): boolean {
  return points.some((point) => {
    try {
      gcm(sha256(multiply(point, scalar)), iv).decrypt(sealed)
      return true
    } catch {
      return false
    }
  })
}
