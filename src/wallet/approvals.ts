import {
  decodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  isAddressEqual,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { randomAddress, type CallResult } from '../bite/simulate.ts'
import { askMany, numberIn } from './calls.ts'

/** Many apps receive their rights through this contract, so they do not appear in the token itself. */
export const PERMIT2: Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
export const permit2Abi = parseAbi([
  'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
  'struct Pair { address token; address spender; }',
  'function lockdown(Pair[] approvals)',
])

type SpenderStatus = 'active' | 'hacked' | 'closed'
export type Spender = { address: Address; name: string; status: SpenderStatus }
export type Approval = {
  token: Address
  spender: Address
  name: string
  amount: bigint
  unlimited: boolean
  via: 'token' | 'permit2'
  status: SpenderStatus
}

/** Some tokens store "unlimited" as the largest 96-bit number and count it down. */
const UNLIMITED = 2n ** 95n

export const rightQuestion = (
  owner: Address,
  token: Address,
  spender: Address,
  via: Approval['via'],
): { to: Address; data: Hex } =>
  via === 'token'
    ? {
        to: token,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'allowance', args: [owner, spender] }),
      }
    : {
        to: PERMIT2,
        data: encodeFunctionData({
          abi: permit2Abi,
          functionName: 'allowance',
          args: [owner, token, spender],
        }),
      }

/** The amount that can be taken now, or null if the contract gave no usable answer. */
export function rightIn(
  answer: CallResult | undefined,
  via: Approval['via'],
  now = Date.now() / 1000,
): bigint | null {
  if (via === 'token') return numberIn(answer)
  if (!answer?.ok || answer.data.length !== 2 + 3 * 64) return null
  const [amount, expiration] = decodeAbiParameters(
    [{ type: 'uint160' }, { type: 'uint48' }, { type: 'uint48' }],
    answer.data,
  )
  return expiration !== 0 && expiration < now ? 0n : amount
}

/**
 * Reads the rights of known contracts. It can not find contracts outside the list. Throws if the node does not answer.
 * `builtIn` has the rights that the token itself gives over every wallet. The owner did not give them.
 */
export async function readApprovals(
  client: PublicClient,
  owner: Address,
  tokens: Address[],
  spenders: Spender[],
): Promise<{ approvals: Approval[]; builtIn: Approval[]; unread: number }> {
  const pairs = tokens.flatMap((token) =>
    spenders.flatMap((spender) => [
      { token, spender, via: 'token' as const },
      ...(isAddressEqual(spender.address, PERMIT2) ? [] : [{ token, spender, via: 'permit2' as const }]),
    ]),
  )
  const answers = await askMany(
    client,
    pairs.map(({ token, spender, via }) => rightQuestion(owner, token, spender.address, via)),
  )
  const amounts = answers.map((answer, i) => rightIn(answer, pairs[i]!.via))
  const found = pairs.flatMap(({ token, spender: { address, name, status }, via }, i) => {
    const amount = amounts[i]
    return amount
      ? [{ token, spender: address, name, amount, unlimited: amount >= UNLIMITED, via, status }]
      : []
  })
  // A new address has never approved anything, so a right that it also has comes from the token.
  const nobody = randomAddress()
  const compared = await askMany(
    client,
    found.map((a) => rightQuestion(nobody, a.token, a.spender, a.via)),
  ).catch(() => [])
  const isBuiltIn = found.map((a, i) => rightIn(compared[i], a.via) === a.amount)
  return {
    approvals: found.filter((_, i) => !isBuiltIn[i]),
    builtIn: found.filter((_, i) => isBuiltIn[i]),
    unread: amounts.filter((amount) => amount === null).length,
  }
}
