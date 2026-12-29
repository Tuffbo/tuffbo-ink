import { concatHex, keccak256, numberToHex, parseEther, stringToHex, type Address } from 'viem'

/** Somebody's ETH that went into Railgun. `value` is what is left after its fee. */
export type Deposit = { who: Address; value: bigint; block: number }
/** Our own money there. `secret` never leaves the device. `owners` are all wallets of the user that made deposits. */
export type Note = { value: bigint; secret: bigint; block: number; owners: Address[] }
export type Lock =
  | { open: true; have: number; need: number }
  | { open: false; reason: 'crowd'; have: number; need: number }
  | { open: false; reason: 'time'; blocks: number }
  | { open: false; reason: 'amount' }

/** Blocks of 12 seconds. Railgun holds each deposit for one hour before it can move. */
export const HOUR = 300
/** Amounts that many people take out. An unusual one would point to its owner. */
const AMOUNTS = ['0.005', '0.01', '0.05', '0.1', '0.5', '1'].map((x) => parseEther(x))
/** Deposits up to this many times the amount count as similar. */
const SIMILAR = 10n
const LEAST = 3,
  MOST = 14

/** The amounts that the user may take out. Never the whole deposit, because equal amounts can be matched. */
export const amountsFor = (value: bigint): bigint[] =>
  AMOUNTS.filter((amount) => amount < value && value <= amount * SIMILAR)

/** What stays inside. `onlyInPublic` means that no common amount fits, so it can only go back to the first wallet. */
export const restAfter = (value: bigint, amount: bigint): { rest: bigint; onlyInPublic: boolean } => {
  const rest = value - amount
  return { rest, onlyInPublic: rest > 0n && amountsFor(rest).length === 0 }
}

/**
 * How many other wallets must make a deposit first. The number is secret and different for each deposit, because an
 * observer could count back from a public one. It comes from the secret of the deposit, so nobody can draw again until it is low.
 */
export function neededCrowd(secret: bigint): number {
  const drawn = BigInt(
    keccak256(concatHex([stringToHex('guardian-octopus/crowd/v2'), numberToHex(secret, { size: 32 })])),
  )
  return LEAST + Number(drawn % BigInt(MOST - LEAST + 1))
}

/**
 * Counts the wallets that could also be the source of this amount. Only later deposits count, because the newest one is the
 * first guess of an observer, and only those that Railgun lets out by now. One person can own many wallets, so the real crowd
 * can be smaller. The screen must say so.
 */
export function crowdLock({
  note,
  amount,
  deposits,
  head,
}: {
  note: Note
  amount: bigint
  deposits: Deposit[]
  head: number
}): Lock {
  if (!amountsFor(note.value).includes(amount)) return { open: false, reason: 'amount' }
  const age = head - note.block
  if (age < HOUR) return { open: false, reason: 'time', blocks: HOUR - age }
  const mine = new Set(note.owners.map((a) => a.toLowerCase()))
  const similar = deposits.filter(
    (d) =>
      d.block > note.block &&
      d.block <= head - HOUR &&
      d.value >= amount &&
      d.value <= amount * SIMILAR &&
      !mine.has(d.who.toLowerCase()),
  )
  const have = new Set(similar.map((d) => d.who.toLowerCase())).size,
    need = neededCrowd(note.secret)
  return have >= need ? { open: true, have, need } : { open: false, reason: 'crowd', have, need }
}
