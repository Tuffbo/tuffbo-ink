import { concatHex, keccak256, numberToHex, stringToHex, type Address, type Hex } from 'viem'
import { stealthFor, type Keys } from '../shadow/oneTime.ts'

/** The new address on Ink for take-out number `index`. NEVER change this after launch: people could not find their money any more. */
export function ghostAddress(keys: Keys, index: number): { address: Address; key: Hex } {
  if (!Number.isInteger(index) || index < 0 || index >= 2 ** 32) throw new Error('not a valid number')
  const { address, key } = stealthFor(
    keys,
    keccak256(
      concatHex([
        keys.view,
        stringToHex('ghost address'),
        numberToHex(index, { size: 4 }),
        numberToHex(0, { size: 4 }),
      ]),
    ),
  )
  return { address, key }
}
