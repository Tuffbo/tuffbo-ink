import type { CheckId } from '../bite/types.ts'
import type { News } from './look.ts'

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
