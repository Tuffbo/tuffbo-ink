import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Address } from 'viem'
import type { CheckId, Verdict } from '../bite/types.ts'
import { OUR_TOKEN } from '../ourToken.ts'
import type { Market } from './market.ts'

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR
/** Holders of $TUFF see a new entry this much earlier than everybody else. */
export const HEAD_START_MS = HOUR
/** Below this a token is not worth a test, because a few buyers could not sell again. */
export const MIN_MONEY = 1_000
/** A token stays on the list until less than this is left, so that it does not jump on and off. */
const TOO_LITTLE = 300
const TEST_AGAIN_MS = 10 * MINUTE
/** Without a fresh result for this long, an entry says nothing any more. */
const TOO_OLD_MS = HOUR
const MOST_READS = 3_000
const MOST_TESTS = 12
const TESTS_AT_ONCE = 3

export type Tested = { verdict: Verdict; dangers: CheckId[]; usd?: number }
export type Entry = {
  token: Address
  name: string
  usd: number
  volume: number
  made: number
  passedAt: number
  testedAt: number
}
export type TrapEntry = Omit<Entry, 'passedAt'> & { dangers: CheckId[]; wasListed: boolean }
export type Counts = { launched: number; shown: number; funded: number; passed: number }
export type ShortlistView = {
  at: number
  isHolder: boolean
  counts: Counts
  /** The newest first. */ list: Entry[]
  /** How many entries only holders see now. */ early: number
  traps: TrapEntry[]
  /** They passed, and then the money left the pool. */ dry: Entry[]
}
type Seen = Omit<Counts, 'passed'>
type Saved = { kept: Kept[]; isCaughtUp: boolean; at: number; seen: Seen }
type Kept = Omit<Entry, 'passedAt'> & { passedAt?: number; dangers?: CheckId[]; isDry?: true }
type Young = { at: number; market?: Market; readAt: number; triedAt: number; isNew?: true }
type Options = {
  folder: string
  /** The tokens that got a pool since the last call. */
  newTokens(): Promise<{ token: Address; at: number }[]>
  market(tokens: Address[]): Promise<Map<Address, Market>>
  test(token: Address): Promise<Tested>
  /** Says whether people already used this token before the last 24 hours. */
  isOld(token: Address): Promise<boolean>
  /** Says whether this token already robbed somebody. */ isRobber?(token: Address): boolean
  onPass(entries: Entry[]): void
  now?: () => number
  confirmMs?: number
}
export type Shortlist = ReturnType<typeof openShortlist>

/** Reads every token that starts trading on Ink, tests those with real money, and keeps a list of what passed. */
export function openShortlist({
  folder,
  newTokens,
  market,
  test,
  isOld,
  isRobber = () => false,
  onPass,
  now = Date.now,
  confirmMs = 15_000,
}: Options) {
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'shortlist.json'),
    young = new Map<Address, Young>(),
    kept = new Map<Address, Kept>()
  let at = 0,
    before: Seen = { launched: 0, shown: 0, funded: 0 },
    isReadOnce = false,
    isCaughtUp = false,
    isClosed = false
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Saved
    for (const entry of saved.kept) kept.set(entry.token, entry)
    isCaughtUp = saved.isCaughtUp
    // After a short break the last numbers are still right. They bridge the time until the first round is over.
    if (now() - saved.at < TOO_OLD_MS) ({ at, seen: before } = saved)
  } catch {
    // Everything in this file can be found again, so a missing or damaged one is no reason to stop.
  }
  function seenNow(): Seen {
    if (!isReadOnce) return before
    const pools = [...young.values()].flatMap(({ market: pool }) => pool ?? [])
    return {
      launched: young.size,
      shown: pools.filter(({ shown }) => shown >= MIN_MONEY).length,
      funded: pools.filter(({ usd }) => usd >= MIN_MONEY).length,
    }
  }
  const save = () => {
    writeFileSync(
      `${file}.new`,
      JSON.stringify({ kept: [...kept.values()], isCaughtUp, at, seen: seenNow() } satisfies Saved),
      { mode: 0o600 },
    )
    renameSync(`${file}.new`, file)
  }

  function dropOld(): void {
    const start = now() - DAY
    const isPast = (seen: number, made = seen) => Math.min(seen, made) < start
    for (const [token, { at: seen, market: pool }] of young)
      if (isPast(seen, pool?.made || seen)) young.delete(token)
    for (const [token, { made }] of kept) if (isPast(made)) kept.delete(token)
  }

  async function readMarkets(): Promise<boolean> {
    const time = now()
    const due = [...young]
      .filter(([token, { at: seen, readAt }]) => {
        const isBusy = time - seen < HOUR || kept.has(token)
        return isBusy || time - readAt >= TEST_AGAIN_MS
      })
      .sort(([, a], [, b]) => a.readAt - b.readAt)
    const batch = due.slice(0, MOST_READS).map(([token]) => token)
    const pools = await market(batch)
    for (const token of batch) {
      const pool = pools.get(token)
      Object.assign(young.get(token)!, { readAt: time, ...(pool && { market: pool }) })
    }
    return due.length <= MOST_READS
  }

  /** Only what two tests both found is called a danger, because we show it to everybody. */
  async function testTwice(token: Address): Promise<Tested | null> {
    const first = await test(token)
    if (first.verdict !== 'danger') return first
    await new Promise((resolve) => setTimeout(resolve, confirmMs))
    const second = await test(token)
    const dangers = second.dangers.filter((danger) => first.dangers.includes(danger))
    return second.verdict === 'danger' && dangers.length > 0 ? { ...second, dangers } : null
  }

  function take(token: Address, pool: Market, tested: Tested): Entry | undefined {
    const result: Tested = isRobber(token)
      ? { ...tested, verdict: 'danger', dangers: [...new Set([...tested.dangers, 'theft' as const])] }
      : tested
    const before = kept.get(token),
      time = now()
    const entry = {
      token,
      name: pool.name,
      usd: result.usd ?? pool.usd,
      volume: pool.volume,
      made: pool.made || young.get(token)!.at,
      testedAt: time,
    }
    if (result.verdict === 'danger')
      kept.set(token, {
        ...entry,
        dangers: result.dangers,
        ...(before?.passedAt && { passedAt: before.passedAt }),
      })
    if (result.verdict !== 'no-danger-found') return undefined
    const passed = { ...entry, passedAt: before?.passedAt ?? time }
    kept.set(token, passed)
    return before?.passedAt ? undefined : passed
  }

  async function testFunded(): Promise<{ passed: Entry[]; isDone: boolean }> {
    const time = now(),
      passed: Entry[] = []
    const due = [...young]
      .filter(
        ([, { market: pool, triedAt }]) => pool && pool.usd >= MIN_MONEY && time - triedAt >= TEST_AGAIN_MS,
      )
      .sort(([, a], [, b]) => a.triedAt - b.triedAt || b.at - a.at)
    const batch = due.slice(0, MOST_TESTS)
    const work = async () => {
      for (let next; (next = batch.shift());) {
        const [token, seen] = next
        // An old token with a new pool is not new. Without an answer we ask again in the next round.
        if (!kept.has(token) && !seen.isNew) {
          const old = await isOld(token).catch(() => null)
          if (old) young.delete(token)
          if (old !== false) continue
          seen.isNew = true
        }
        seen.triedAt = time
        // One token without an answer must not end the round for the others.
        const result = await testTwice(token).catch(() => null)
        const entry = result && take(token, seen.market!, result)
        if (entry) passed.push(entry)
      }
    }
    await Promise.all(Array.from({ length: TESTS_AT_ONCE }, work))
    return { passed, isDone: due.length <= MOST_TESTS }
  }

  /** Follows the money of everything that passed. */
  function markDry(): void {
    for (const [token, entry] of kept) {
      const pool = young.get(token)?.market
      if (!pool) continue
      Object.assign(entry, { volume: pool.volume })
      if (pool.usd < TOO_LITTLE) Object.assign(entry, { usd: pool.usd, isDry: true })
      else delete entry.isDry
    }
  }

  async function round(): Promise<void> {
    for (const { token, at: seen } of await newTokens())
      if (token !== OUR_TOKEN && !young.has(token)) young.set(token, { at: seen, readAt: 0, triedAt: 0 })
    dropOld()
    const isRead = await readMarkets()
    dropOld()
    markDry()
    const { passed, isDone } = await testFunded()
    // Half a day in the numbers would look like a quiet day, so nothing is shown before everything was read once.
    isReadOnce ||= isRead
    if (isClosed) return
    if (isReadOnce) at = now()
    // The first look finds a whole day at once. That is no news.
    if (isCaughtUp && passed.length > 0) onPass(passed)
    isCaughtUp ||= isRead && isDone
    save()
  }

  function view(isHolder: boolean): ShortlistView {
    const time = now()
    const all = [...kept.values()].filter((entry) => time - entry.made < DAY),
      newest = [...all].sort((a, b) => (b.passedAt ?? b.testedAt) - (a.passedAt ?? a.testedAt))
    const good = newest.filter(
      (entry): entry is Entry =>
        !!entry.passedAt && !entry.dangers && !entry.isDry && time - entry.testedAt < TOO_OLD_MS,
    )
    const list = isHolder ? good : good.filter(({ passedAt }) => time - passedAt >= HEAD_START_MS)
    return {
      at,
      isHolder,
      counts: {
        ...seenNow(),
        passed: good.length,
      },
      list,
      early: good.length - list.length,
      traps: newest.flatMap(({ dangers, passedAt, isDry: _, ...entry }) =>
        dangers ? [{ ...entry, dangers, wasListed: !!passedAt }] : [],
      ),
      dry: newest.filter((entry): entry is Entry => !!entry.passedAt && !entry.dangers && !!entry.isDry),
    }
  }
  return {
    round,
    view,
    /** Takes a token off the list at once, because it just robbed somebody. */
    condemn(token: Address) {
      const entry = kept.get(token)
      if (entry) entry.dangers = [...new Set([...(entry.dangers ?? []), 'theft' as const])]
    },
    /** From now on nothing is written and nobody is told, also when a round is still running. */
    close() {
      isClosed = true
    },
  }
}
