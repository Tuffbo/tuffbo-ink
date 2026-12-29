import type { CheckId } from '../bite/types.ts'
import type { News } from './look.ts'
import type { Trap } from './moves.ts'
import type { Address } from 'viem'

const DANGERS: Record<CheckId, string> = {
  sell: 'We couldn’t sell it in our test. You may be stuck with it.',
  theft: 'Its contract can take it out of people’s wallets.',
  drain: 'Someone can take the money out of its pool.',
  impostor: 'It pretends to be another token.',
}
const dollars = (usd: number) => `$${Math.round(usd).toLocaleString('en-US')}`

export const aboutToken = (name: string, { dangers, fell }: News): string[] => [
  ...dangers.map((d) => `${name}: ${DANGERS[d]}`),
  ...(fell
    ? [
        `${name}: The money in its pool fell from ${dollars(fell.from)} to ${dollars(fell.to)}. Selling may bring much less now, or nothing.`,
      ]
    : []),
]

/** One message for all tokens that got on the Shortlist together. */
export function aboutPassed(passed: { name: string; usd: number }[]): string {
  const [first] = passed
  if (passed.length === 1)
    return `${first!.name} just passed our tests. There’s ${dollars(first!.usd)} of real money in its pool. New tokens can still go to zero.`
  const names = passed.slice(0, 5).map(({ name }) => name)
  return `${passed.length} new tokens just passed our tests: ${names.join(', ')}${passed.length > 5 ? ' and more' : ''}. New tokens can still go to zero.`
}

/** For somebody who holds a token that just robbed another wallet. */
export const aboutTheft = (name: string, thief: Address): string =>
  `Somebody was just robbed. ${short(thief)} took ${name} out of a wallet that never allowed it, and you hold ${name} too. The same can happen to you, so sell it now if you still can.`
/** For everybody else who wants to hear about it. */
export const aboutTheftElsewhere = (name: string, thief: Address): string =>
  `Theft on Ink: ${short(thief)} took ${name} out of a wallet that never allowed it. You don’t hold it. Don’t buy it.`

export type Taker = 'wallet' | 'contract' | { name: string; status: 'hacked' | 'closed' }
export function aboutRight(name: string, taker: Taker): string {
  const who =
    taker === 'wallet'
      ? 'An ordinary wallet, not an app,'
      : taker === 'contract'
        ? 'A contract we don’t know'
        : `${taker.name}, which ${taker.status === 'hacked' ? 'was hacked' : 'has closed'},`
  return `${who} can now take your ${name}. If you didn’t mean to allow that, take it back now.`
}

const short = (address: Address) => `${address.slice(0, 6)}…${address.slice(-4)}`
const listed = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
const people = (others: Address[]) => (others.length === 1 ? short(others[0]!) : `${others.length} addresses`)

export function aboutLeft(amounts: string[], others: Address[]): string {
  const what = amounts.length > 3 ? [...amounts.slice(0, 3), `${amounts.length - 3} more`] : amounts
  const where = others.length ? ` to ${people(others)}` : ''
  return `${listed(what)} left this wallet${where}. If that wasn’t you, take back your permissions and move the rest to a new wallet now.`
}
export const aboutPaid = (amounts: string[], others: Address[]): string =>
  `You got paid. ${listed(amounts)} came in from ${people(others)}.`

export function aboutTraps(traps: Trap[]): string[] {
  const paid = traps.filter((trap) => trap.isPaid),
    [first, ...rest] = traps.filter((trap) => !trap.isPaid)
  return [
    ...paid.map(
      ({ fake, real }) =>
        `You just paid ${short(fake)}. It isn’t ${short(real)}, it only looks like it. Compare the whole address before you send anything else.`,
    ),
    ...(first
      ? [
          `Somebody made an address that looks like ${short(first.real)} and put it in your history: ${short(first.fake)}${rest.length ? `, and ${rest.length} more like it` : ''}. Don’t copy addresses from your history.`,
        ]
      : []),
  ]
}

export const SAY = {
  ready: (count: number) =>
    count === 0
      ? 'The first look is done. We found no tokens to test yet. New ones are added as they come in.'
      : `The first look is done. We’re watching ${count} ${count === 1 ? 'token' : 'tokens'}.`,
  paused:
    'Night Watch is paused, because this wallet holds too few $TUFF. You get no warnings until it holds enough again.',
  resumed: 'This wallet holds enough $TUFF again. Night Watch is back on.',
  more: (count: number) => `And ${count} more. Open Night Watch to see all of them.`,
}
