import type { Address, PublicClient } from 'viem'
import { findPool, logsClient } from '../bite/pools.ts'
import { checkSell, type Pool } from '../bite/trade.ts'
import type { Finding } from '../bite/types.ts'
import { readSwaps, withWallets, type Swap, type Trade } from './trades.ts'

/** Of the newest trades, how many are looked at. More need more time and changed nothing in our measurement. */
const SAMPLE = 60
/** Fewer trades say nothing about a crowd. */
const FEWEST = 20
/**
 * Percent of the trades that go through one contract. Measured on December 29, 2026 on Ink: four staged tokens had 95 to 100, and none of 26
 * others had more than 51.
 */
const ONE_DOOR = 90
/** Percent of the trades that the three busiest wallets make. A crowd is more than three people. */
const FEW_WALLETS = 80
/** One block takes one second. The longer range is read only for a token that trades rarely. */
const SHORT = 3_000n,
  PART = 7_000n,
  PARTS = 3n

type CrowdFacts = {
  trades: number
  wallets: number
  /** Trades of the wallet that trades most. */ busiest: number
  /** Percent of the trades that the three busiest wallets made. */ topThree: number
  /** Percent through `door`. */ share: number
  door: Address | null
  seconds?: number
}
export type Crowd =
  /** `staged`: one door, and an ordinary buyer gets nothing back. `one-door`: the first sign only. */
  | ({ state: 'staged' | 'one-door' | 'few-wallets' | 'no-sign' | 'quiet' } & CrowdFacts)
  | { state: 'cannot-check'; why: string }

export function judgeCrowd(trades: Trade[], unread: number, sale: Finding['status']): Crowd {
  if (unread * 5 > trades.length + unread)
    return { state: 'cannot-check', why: 'too many trades could not be read' }
  const count = (keys: (string | null)[]) => {
    const n = new Map<string | null, number>()
    for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1])
  }
  const doors = count(trades.map((t) => t.via)),
    people = count(trades.map((t) => t.wallet)),
    [door = null, through = 0] = doors[0] ?? []
  const percent = (part: number) => (trades.length ? Math.floor((part * 100) / trades.length) : 0)
  const facts: CrowdFacts = {
    trades: trades.length,
    wallets: people.length,
    busiest: people[0]?.[1] ?? 0,
    topThree: percent(people.slice(0, 3).reduce((sum, [, n]) => sum + n, 0)),
    share: percent(through),
    door: door as Address | null,
  }
  if (trades.length < FEWEST) return { state: 'quiet', ...facts }
  if (facts.share >= ONE_DOOR) return { state: sale === 'danger' ? 'staged' : 'one-door', ...facts }
  return { state: facts.topThree >= FEW_WALLETS ? 'few-wallets' : 'no-sign', ...facts }
}

type Deps = {
  find?: (
    client: PublicClient,
    token: Address,
  ) => Promise<{ pool: Pool; skipped?: string } | { reason: string }>
  logs?: PublicClient
  sell?: (client: PublicClient, pool: Pool) => Promise<Pick<Finding, 'status'>>
}

/** Looks at who made the newest trades of a token. Never throws. */
export async function crowd(
  client: PublicClient,
  token: Address,
  { find = findPool, logs = logsClient(), sell = checkSell }: Deps = {},
): Promise<Crowd> {
  try {
    const found = await find(client, token)
    if ('reason' in found) return { state: 'cannot-check', why: found.reason }
    const { pool } = found,
      now = await client.getBlockNumber({ cacheTime: 0 })
    // The sale is only needed for a suspicion, but it takes as long as the rest, so both start together.
    const sale = sell(client, pool).then(
      ({ status }) => status,
      () => 'unknown' as const,
    )
    let seconds = SHORT,
      swaps: Swap[] = await readSwaps(logs, pool, now > SHORT ? now - SHORT : 0n, now)
    if (new Set(swaps.map((s) => s.hash)).size < FEWEST) {
      seconds = PART * PARTS
      swaps = (
        await Promise.all(
          Array.from({ length: Number(PARTS) }, (_, i) => {
            const to = now - BigInt(i) * PART
            return to < 0n ? [] : readSwaps(logs, pool, to >= PART ? to - PART + 1n : 0n, to)
          }),
        )
      ).flat()
    }
    const { trades, unread } = await withWallets(client, swaps, SAMPLE),
      result = judgeCrowd(trades, unread, await sale)
    // A warning about a smaller pool still counts. A calm answer does not, because the main market was not seen.
    if (found.skipped && (result.state === 'no-sign' || result.state === 'quiet'))
      return { state: 'cannot-check', why: `the largest pool could not be read: ${found.skipped}` }
    return result.state === 'cannot-check' ? result : { ...result, seconds: Number(seconds) }
  } catch {
    return { state: 'cannot-check', why: 'Ink did not answer' }
  }
}
