import {
  getAddress,
  isAddressEqual,
  numberToHex,
  pad,
  toEventSelector,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { PERMIT2, type Approval } from '../wallet/approvals.ts'

type Log = { address: Address; topics: Hex[] }
export type Right = { owner: Address; token: Address; spender: Address; via: Approval['via'] }

/** The node answers for at most 10,000 blocks at once. */
const PART = 9_000n
const OWNERS_AT_ONCE = 100
const TRANSFER = toEventSelector('Transfer(address,address,uint256)')
const APPROVAL = toEventSelector('Approval(address,address,uint256)')
const PERMIT2_RIGHTS = [
  toEventSelector('Approval(address,address,address,uint160,uint48)'),
  toEventSelector('Permit(address,address,address,uint160,uint48,uint48)'),
]

const addressIn = (topic: Hex): Address => getAddress(`0x${topic.slice(-40)}`)

/** Reads the events of these owners, oldest first. `place` is the position of the owner among the topics. */
async function read(
  old: PublicClient,
  from: bigint,
  to: bigint,
  owners: Address[],
  filter: (who: Hex[]) => { address?: Address; topics: (Hex | Hex[] | null)[] },
): Promise<Log[]> {
  const questions = []
  for (let first = 0; first < owners.length; first += OWNERS_AT_ONCE) {
    const who = owners.slice(first, first + OWNERS_AT_ONCE).map((owner) => pad(owner).toLowerCase() as Hex)
    for (let start = from; start <= to; start += PART) {
      const end = start + PART - 1n < to ? start + PART - 1n : to
      const params = [{ fromBlock: numberToHex(start), toBlock: numberToHex(end), ...filter(who) }]
      questions.push(
        old.request({ method: 'eth_getLogs', params } as never) as Promise<unknown> as Promise<Log[]>,
      )
    }
  }
  return (await Promise.all(questions)).flat()
}

/** The tokens that came into each wallet. NFTs have a fourth topic and are left out. */
export async function readArrivals(
  old: PublicClient,
  owners: Address[],
  from: bigint,
  to: bigint,
): Promise<{ owner: Address; token: Address }[]> {
  const logs = await read(old, from, to, owners, (who) => ({ topics: [TRANSFER, null, who] }))
  const seen = new Map<string, { owner: Address; token: Address }>()
  for (const { address, topics } of logs)
    if (topics.length === 3) {
      const found = { owner: addressIn(topics[2]!), token: getAddress(address) }
      seen.set(`${found.owner}:${found.token}`, found)
    }
  return [...seen.values()]
}

/** The permissions that each wallet gave, in the token itself or through Permit2. They may be used up or taken back by now. */
export async function readRights(
  old: PublicClient,
  owners: Address[],
  from: bigint,
  to: bigint,
): Promise<Right[]> {
  const [inTokens, inPermit2] = await Promise.all([
    read(old, from, to, owners, (who) => ({ topics: [APPROVAL, who] })),
    read(old, from, to, owners, (who) => ({ address: PERMIT2, topics: [PERMIT2_RIGHTS, who] })),
  ])
  const all: Right[] = [
    ...inTokens
      .filter(({ topics }) => topics.length === 3)
      .map(({ address, topics }) => ({
        owner: addressIn(topics[1]!),
        token: getAddress(address),
        spender: addressIn(topics[2]!),
        via: 'token' as const,
      })),
    ...inPermit2
      .filter(({ address, topics }) => topics.length === 4 && isAddressEqual(address, PERMIT2))
      .map(({ topics }) => ({
        owner: addressIn(topics[1]!),
        token: addressIn(topics[2]!),
        spender: addressIn(topics[3]!),
        via: 'permit2' as const,
      })),
  ]
  return [...new Map(all.map((r) => [`${r.owner}:${r.token}:${r.spender}:${r.via}`, r])).values()]
}
