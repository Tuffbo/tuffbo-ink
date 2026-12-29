import { type Address, type PublicClient } from 'viem'
import { askMany, ethQuestion, numberIn } from '../wallet/calls.ts'
import { balanceData } from '../wallet/balance.ts'

/** What a wallet holds, from a list of tokens. `eth` is null and `unread` counts tokens if Ink gave no usable answer for them. */
export type Holdings = { eth: bigint | null; tokens: { token: Address; amount: bigint }[]; unread: number }

/** Throws if the node does not answer, so that an empty wallet and a missing answer never look the same. */
export async function readHoldings(
  client: PublicClient,
  owner: Address,
  listed: Address[],
): Promise<Holdings> {
  const data = balanceData(owner)
  const [eth, ...amounts] = (
    await askMany(client, [ethQuestion(owner), ...listed.map((to) => ({ to, data }))])
  ).map(numberIn)
  return {
    eth: eth ?? null,
    tokens: listed.flatMap((token, i) => {
      const amount = amounts[i]
      return amount ? [{ token, amount }] : []
    }),
    unread: amounts.filter((n) => n === null).length,
  }
}
