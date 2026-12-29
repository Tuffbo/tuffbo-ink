import {
  encodeFunctionData,
  erc20Abi,
  hexToBigInt,
  numberToHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { gasMoney, randomAddress } from '../bite/simulate.ts'
import type { Suspect } from './suspects.ts'

type Answer = { calls: { status: Hex; returnData: Hex }[] }[]

/**
 * Plays the same call again, one block before it happened, against a new wallet that never gave anybody permission.
 * The victim hands over the coins first. When they leave the new wallet too, no permission was needed: it is a theft.
 * With a real permission or a signature the call fails here, because those belong to one wallet only.
 * Returns null when it could not be tried.
 */
export async function proveTheft(client: PublicClient, suspect: Suspect): Promise<boolean | null> {
  const { token, victim, amount, block, call } = suspect
  const fresh = randomAddress()
  const plain = (address: Address) => address.slice(2).toLowerCase()
  const balance = {
    from: randomAddress(),
    to: token,
    input: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [fresh] }),
  }
  const handOver = {
    from: victim,
    to: token,
    input: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [fresh, amount] }),
  }
  const again = {
    from: call.from,
    to: call.to,
    input: call.data.toLowerCase().replaceAll(plain(victim), plain(fresh)) as Hex,
    value: numberToHex(call.value),
  }
  const request = client.request as (args: { method: string; params: unknown[] }) => Promise<unknown>
  const answer = (await request({
    method: 'eth_simulateV1',
    params: [
      {
        blockStateCalls: [
          {
            stateOverrides: Object.fromEntries(
              [victim, call.from].map((who) => [who, { balance: numberToHex(gasMoney() + call.value) }]),
            ),
            calls: [handOver, balance, again, balance],
          },
        ],
      },
      numberToHex(block - 1n),
    ],
  }).catch(() => null)) as Answer | null
  const [given, had, , has] = answer?.[0]?.calls ?? []
  const amountIn = (result: { status: Hex; returnData: Hex } | undefined) =>
    result?.status === '0x1' && result.returnData.length === 66 ? hexToBigInt(result.returnData) : null
  const before = amountIn(had),
    after = amountIn(has)
  if (given?.status !== '0x1' || !before || after === null) return null
  // A few coins less can be a fee or a token that shrinks by itself.
  return after <= before / 2n
}
