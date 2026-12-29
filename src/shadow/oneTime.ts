import { secp256k1 } from '@noble/curves/secp256k1.js'
import {
  bytesToHex,
  concatHex,
  hexToBytes,
  isAddressEqual,
  isHex,
  keccak256,
  numberToHex,
  recoverMessageAddress,
  size,
  slice,
  stringToHex,
  type Address,
  type Hex,
} from 'viem'
import { publicKeyToAddress } from 'viem/accounts'
import { codeOf, type Provider } from '../wallet/provider.ts'

export type Keys = { spend: Hex; view: Hex }

/**
 * Every address comes from the signature of this text. NEVER change it after launch: a changed
 * text gives other addresses, and people could not find their money any more.
 */
export const KEY_MESSAGE = [
  'Open my one-time addresses.',
  '',
  'Sign this only on tuffbo.com.',
  'Anyone who gets this signature can take the money in all your one-time addresses and Ghost Trades.',
  '',
  'Version 1',
].join('\n')

const { Point } = secp256k1
const publicKey = (key: Hex) => secp256k1.getPublicKey(hexToBytes(key), true)

/** The two keys of ERC-5564, made from a signature in the same way as in the ScopeLift library. */
export function keysFrom(signature: Hex): Keys {
  if (size(signature) !== 65) throw new Error('not the signature of an ordinary wallet')
  return { spend: keccak256(slice(signature, 0, 32)), view: keccak256(slice(signature, 32, 64)) }
}

/** What others need to make addresses for this person. */
export const metaOf = (keys: Keys): Hex =>
  concatHex([bytesToHex(publicKey(keys.spend)), bytesToHex(publicKey(keys.view))])

/** Scheme 1 of ERC-5564: secp256k1 with a view tag. */
export function stealthFor(
  keys: Keys,
  ephemeral: Hex,
): { address: Address; key: Hex; ephemeralPublicKey: Hex; viewTag: Hex } {
  const secret = keccak256(secp256k1.getSharedSecret(hexToBytes(ephemeral), publicKey(keys.view), true))
  const { Fn } = Point,
    key = Fn.create(BigInt(keys.spend) + Fn.create(BigInt(secret)))
  if (key === 0n) throw new Error('no key for this address')
  return {
    address: publicKeyToAddress(bytesToHex(Point.BASE.multiply(key).toBytes(false))),
    key: numberToHex(key, { size: 32 }),
    ephemeralPublicKey: bytesToHex(publicKey(ephemeral)),
    viewTag: slice(secret, 0, 1),
  }
}

/**
 * The address with this number. The owner makes it alone, so nothing is announced in public and
 * anyone can pay it from any wallet or exchange. It is found again by counting.
 */
export function oneTime(keys: Keys, index: number): { address: Address; key: Hex } {
  if (!Number.isInteger(index) || index < 0 || index >= 2 ** 32) throw new Error('not a valid number')
  const { address, key } = stealthFor(
    keys,
    keccak256(concatHex([keys.view, stringToHex('one-time address'), numberToHex(index, { size: 4 })])),
  )
  return { address, key }
}

/** Asks for the signature twice, because a wallet that signs differently each time could not find the money again. */
export async function openKeys(
  wallet: Provider,
  owner: Address,
): Promise<Keys | 'refused' | 'unsupported' | 'wrong-wallet' | 'failed'> {
  try {
    const accounts = (await wallet.request({ method: 'eth_requestAccounts' })) as Address[]
    if (!accounts.some((account) => isAddressEqual(account, owner))) return 'wrong-wallet'
    const sign = () => wallet.request({ method: 'personal_sign', params: [stringToHex(KEY_MESSAGE), owner] })
    const [first, second] = [await sign(), await sign()]
    if (first !== second || !isHex(first) || size(first) !== 65) return 'unsupported'
    const by = await recoverMessageAddress({ message: KEY_MESSAGE, signature: first }).catch(() => null)
    return by && isAddressEqual(by, owner) ? keysFrom(first) : 'unsupported'
  } catch (error) {
    return codeOf(error) === 4001 ? 'refused' : 'failed'
  }
}
