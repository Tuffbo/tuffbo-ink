import { encodeFunctionData, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { randomAddress, simulate, type CallResult } from '../bite/simulate.ts'

const BATCH = 100
const MULTICALL3: Address = '0xcA11bde05977b3631167028862bE2a173976CA11'

/** Asks a contract for the ETH of an address, so that it fits into the same batch as the tokens. */
export const ethQuestion = (who: Address): { to: Address; data: Hex } => ({
  to: MULTICALL3,
  data: encodeFunctionData({
    abi: parseAbi(['function getEthBalance(address) view returns (uint256)']),
    functionName: 'getEthBalance',
    args: [who],
  }),
})

/** Asks many contracts at once. A question that fails is a normal result. Throws if the node does not answer. */
export async function askMany(
  client: PublicClient,
  questions: { to: Address; data: Hex }[],
): Promise<CallResult[]> {
  const from = randomAddress()
  const batches = Array.from({ length: Math.ceil(questions.length / BATCH) }, (_, i) =>
    questions.slice(i * BATCH, (i + 1) * BATCH),
  )
  const answers = await Promise.all(
    batches.map(async (batch) => (await simulate(client, [], [batch.map((q) => ({ from, ...q }))]))[0]!),
  )
  return answers.flat()
}

/** The number in an answer, or null if it is not exactly one number. */
export const numberIn = (r: CallResult | undefined): bigint | null =>
  r?.ok && r.data.length === 66 ? BigInt(r.data) : null
