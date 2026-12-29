import { formatUnits, isAddressEqual, zeroAddress, type Address } from 'viem'
import { DECIMALS, DOLLARS } from '../pay/dollars.ts'
import { compareWithContacts } from '../wallet/contacts.ts'
import type { Move } from './history.ts'

const MOST_KNOWN = 200
/** Smaller amounts are mostly dust that strangers send around. */
const PAID_FROM = 10n ** BigInt(DECIMALS)
/** Less can be the fee for a few transactions. */
const ETH_FROM = 2n * 10n ** 15n

export type Trap = { fake: Address; real: Address; isPaid: boolean }
export type Sum = { token: Address | 'ETH'; amount: bigint; others: Address[] }
export type Seen = { known: Address[]; traps: Trap[]; left: Sum[]; paid: Sum[] }

const dollarAt = (token: Address) => DOLLARS.find((d) => isAddressEqual(d.address, token))

/** System contracts and addresses with many zeros look alike without any bad intention. */
const isOrdinary = (address: Address) => !/^0x(0000|420000)/i.test(address)

function add(sums: Map<Address, Sum>, { token, amount, other }: Move): void {
  const sum = sums.get(token) ?? { token, amount: 0n, others: [] }
  sum.amount += amount
  if (!sum.others.includes(other)) sum.others.push(other)
  sums.set(token, sum)
}

/**
 * Goes through the moves of one wallet, oldest first. Any contract can write down a transfer that never
 * happened, so only a token with a value (`isReal`) proves that somebody was paid.
 */
export function readTheMoves(
  owner: Address,
  moves: Move[],
  past: { known: Address[]; traps: Address[] },
  isReal: (token: Address) => boolean,
): Seen {
  const known = [...past.known],
    told = new Set(past.traps),
    traps = new Map<Address, Trap>(),
    left = new Map<Address, Sum>(),
    paid = new Map<Address, Sum>()
  const trades = new Set(moves.filter((m) => m.isOut && m.amount > 0n && isReal(m.token)).map((m) => m.tx))
  for (const move of moves) {
    const { other, token, amount, isOut } = move
    if (isAddressEqual(other, owner)) continue
    const counts = amount > 0n && isReal(token)
    if (counts && isOut) add(left, move)
    if (!isOut && amount >= PAID_FROM && dollarAt(token) && !trades.has(move.tx)) add(paid, move)
    if (isAddressEqual(other, zeroAddress) || !isOrdinary(other)) continue

    const contacts = [owner, ...known].filter(isOrdinary).map((address) => ({ name: '', address }))
    const comparison = compareWithContacts(other, contacts)
    if (comparison.result === 'lookalike') {
      const trap = traps.get(other)
      if (trap) trap.isPaid ||= counts && isOut
      else if (!told.has(other) || (counts && isOut))
        traps.set(other, { fake: other, real: comparison.contact.address, isPaid: counts && isOut })
    } else if (counts && isOut && comparison.result !== 'same') known.unshift(other)
  }
  return {
    known: known.slice(0, MOST_KNOWN),
    traps: [...traps.values()],
    left: [...left.values()],
    paid: [...paid.values()],
  }
}

/** ETH moves without an event, so two balances are compared. */
export function ethThatLeft(before: string | undefined, now: bigint | null): Sum[] {
  const amount = before === undefined || now === null ? 0n : BigInt(before) - now
  return amount >= ETH_FROM ? [{ token: 'ETH', amount, others: [] }] : []
}

/** "25 USDC". Without the decimals of the token only its name. */
export function amountText(
  { token, amount }: Sum,
  names: Map<Address, string>,
  decimals: Map<Address, number>,
): string {
  const dollar = token === 'ETH' ? undefined : dollarAt(token)
  const name = token === 'ETH' ? 'ETH' : (dollar?.symbol ?? names.get(token) ?? token)
  const places = token === 'ETH' ? 18 : dollar ? DECIMALS : decimals.get(token)
  if (places === undefined) return `some ${name}`
  const text = Number(formatUnits(amount, places)).toLocaleString('en-US', { maximumSignificantDigits: 6 })
  return `${text} ${name}`
}
