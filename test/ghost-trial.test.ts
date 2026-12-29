import { createRequire } from 'node:module'
import { join } from 'node:path'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import { isOurs, riddleOf, scalarOf } from '../src/ghost/trial.ts'
import { sortOut } from '../src/ghost/kit.ts'

// The kit's own code seals the entries here, so the test fails if ours opens them in another way.
const require = createRequire(import.meta.url),
  engine = (part: string) =>
    require(join(import.meta.dirname, '../node_modules/@railgun-community/engine/dist/utils', part)),
  { AES } = engine('encryption/aes.js'),
  { getSharedSymmetricKey, getPublicViewingKey } = engine('keys-utils.js'),
  { scalarMultiplyWasmFallbackToJavascript: slow } = engine('scalar-multiply.js')
const multiply = (point: Uint8Array, scalar: Uint8Array) =>
    slow(point, BigInt(`0x${bytesToHex(scalar)}`)) as Uint8Array,
  ME = randomBytes(32),
  OTHER = randomBytes(32),
  hex = bytesToHex
const transact = async (mine: 'sender' | 'receiver' | 'nobody', memo = '0x') => {
  const them = await getPublicViewingKey(OTHER),
    stranger = await getPublicViewingKey(randomBytes(32)),
    key = await getSharedSymmetricKey(mine === 'nobody' ? OTHER : ME, them),
    { iv, tag, data } = AES.encryptGCM(
      [hex(randomBytes(32)), hex(randomBytes(32)), hex(randomBytes(32)), memo.slice(2)],
      key,
    )
  return {
    commitmentType: 'TransactCommitmentV2',
    ciphertext: {
      ciphertext: { iv, tag, data: data.slice(0, 3) },
      blindedSenderViewingKey: hex(mine === 'receiver' ? them : stranger),
      blindedReceiverViewingKey: hex(mine === 'sender' ? them : stranger),
      memo: `0x${data[3]}`,
    },
  }
}
const shield = async (mine: boolean) => {
  const { iv, tag, data } = AES.encryptGCM(
    [hex(randomBytes(16))],
    await getSharedSymmetricKey(mine ? ME : OTHER, await getPublicViewingKey(OTHER)),
  )
  return {
    commitmentType: 'ShieldCommitment',
    encryptedBundle: [`0x${iv}${tag}`, `0x${data[0]}${hex(randomBytes(16))}`, `0x${hex(randomBytes(32))}`],
    shieldKey: `0x${hex(await getPublicViewingKey(OTHER))}`,
  }
}
const ours = (leaf: unknown) => isOurs(riddleOf(leaf)!, scalarOf(ME), multiply)

test('it finds what we got, what we sent and what we put in', async () => {
  expect(ours(await transact('receiver'))).toBe(true)
  expect(ours(await transact('sender'))).toBe(true)
  expect(ours(await transact('receiver', '0xaabbcc'))).toBe(true)
  expect(ours(await shield(true))).toBe(true)
})
test('it leaves out what belongs to others', async () => {
  expect(ours(await transact('nobody'))).toBe(false)
  expect(ours(await shield(false))).toBe(false)
})
test('an entry with an unknown shape is left to the kit', async () => {
  expect(riddleOf({ commitmentType: 'LegacyGeneratedCommitment' })).toBeNull()
  expect(riddleOf({ commitmentType: 'ShieldCommitment' })).toBeNull()
  const odd = await transact('receiver')
  odd.ciphertext.ciphertext.iv = 'aabb'
  expect(riddleOf(odd)).toBeNull()
})

const wallet = (find?: (key: Uint8Array, leaves: unknown[]) => Promise<boolean[]>) => {
  const seen: [number, unknown[]][] = []
  class Wallet {
    getViewingKeyPair() {
      return { privateKey: ME }
    }
    async scanLeaves(_: unknown, leaves: unknown[], __: unknown, ___: unknown, at: number) {
      seen.push([at, leaves])
    }
  }
  sortOut(Wallet, find)
  return { seen, scan: (leaves: unknown[]) => new Wallet().scanLeaves('V2', leaves, 5, {}, 100) }
}
const many = Array.from({ length: 100 }, (_, i) => `leaf ${i}`)

test('the kit looks only at what can be ours, at the same place', async () => {
  const w = wallet(async (_, leaves) => leaves.map((l) => l === 'leaf 7'))
  await w.scan(many)
  expect(w.seen).toHaveLength(1)
  expect(w.seen[0]![0]).toBe(100)
  expect(w.seen[0]![1]).toHaveLength(100)
  expect(w.seen[0]![1].flatMap((l, i) => (l ? [i] : []))).toEqual([7])
})
test('without a worker the kit looks at everything, in small parts', async () => {
  const w = wallet(async () => {
    throw new Error('no worker')
  })
  await w.scan(many)
  expect(w.seen.length).toBeGreaterThan(3)
  expect(w.seen.flatMap(([, l]) => l)).toEqual(many)
  expect(w.seen.map(([at]) => at)).toEqual(w.seen.map((_, i) => 100 + i * w.seen[0]![1].length))
})
test('a few entries are not worth a worker, and a second start changes nothing', async () => {
  const find = vi.fn(async (_: Uint8Array, l: unknown[]) => l.map(() => false)),
    w = wallet(find)
  await w.scan(many.slice(0, 5))
  expect(find).not.toHaveBeenCalled()
  expect(w.seen.flatMap(([, l]) => l)).toEqual(many.slice(0, 5))
})
