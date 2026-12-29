import { type Address, type PublicClient } from 'viem'
import { randomAddress } from '../bite/simulate.ts'
import { askMany, ethQuestion, numberIn } from '../wallet/calls.ts'
import { oneTime, type Keys } from './oneTime.ts'
import { balanceData } from '../wallet/balance.ts'

/** `active` means that it has ETH or sent something. That stays visible forever, unlike tokens, which depend on our list. */
export type Used = {
  index: number
  address: Address
  eth: bigint
  tokens: { token: Address; amount: bigint }[]
  active: boolean
}

/** The search ends after this many unused addresses in a row, like in other wallets. */
const GAP = 20
/** Nobody waits for more, and an answer can never keep the search running. */
const MOST = 400

const balanceQuestion = (token: Address, who: Address) => ({
  to: token,
  data: balanceData(who),
})

const lastActive = (used: Used[]): number => used.findLast((u) => u.active)?.index ?? -1

/**
 * Finds the addresses that were paid. Throws if the node does not answer, so that money never
 * seems to be gone. `complete` is false if there may be more. The node sees all these addresses together, and the screen must say so.
 */
export async function findOneTime(
  client: PublicClient,
  keys: Keys,
  listed: Address[],
  derive: (keys: Keys, index: number) => { address: Address } = oneTime,
): Promise<{ used: Used[]; unread: number; complete: boolean }> {
  // Some fake tokens claim that everybody owns them. A new address can not own anything.
  const nobody = randomAddress(),
    claims = (
      await askMany(
        client,
        listed.map((token) => balanceQuestion(token, nobody)),
      )
    ).map(numberIn)
  const tokens = listed.filter((_, i) => !claims[i])
  const used: Used[] = []
  let unread = 0,
    start = 0
  for (; start < MOST && start <= lastActive(used) + GAP; start += GAP) {
    const addresses = Array.from({ length: GAP }, (_, i) => derive(keys, start + i).address)
    const questions = addresses.flatMap((who) => [
      ethQuestion(who),
      ...tokens.map((token) => balanceQuestion(token, who)),
    ])
    const [answers, sent] = await Promise.all([
      askMany(client, questions),
      Promise.all(addresses.map((address) => client.getTransactionCount({ address }))),
    ])
    addresses.forEach((address, i) => {
      const [eth, ...amounts] = answers
        .slice(i * (tokens.length + 1), (i + 1) * (tokens.length + 1))
        .map(numberIn)
      if (eth === null || eth === undefined) throw new Error('the balance can not be read')
      unread += amounts.filter((amount) => amount === null).length
      const held = tokens.flatMap((token, k) => (amounts[k] ? [{ token, amount: amounts[k]! }] : []))
      const active = eth > 0n || sent[i]! > 0
      if (active || held.length) used.push({ index: start + i, address, eth, tokens: held, active })
    })
  }
  return { used, unread, complete: start > lastActive(used) + GAP }
}

/**
 * The next address to give out. `handedOut` counts the ones that were shown before, because an
 * unpaid one looks unused. Null if the search could miss it on another device. The user then has
 * to use an earlier address that was not paid yet.
 */
export function nextIndex(used: Used[], handedOut: number): number | null {
  const next = Math.max(handedOut, (used.at(-1)?.index ?? -1) + 1)
  return next < MOST && next <= lastActive(used) + GAP ? next : null
}
