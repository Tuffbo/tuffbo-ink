import { encodeFunctionData, erc20Abi, type Address, type PublicClient } from 'viem'
import { bite, textIn } from '../bite/bite.ts'
import type { CheckId, Finding } from '../bite/types.ts'
import { askMany, numberIn } from '../wallet/calls.ts'

export type Look = {
  dangers: CheckId[]
  /** Checks that found nothing. An unfinished check is in neither list. */ cleared: CheckId[]
  /** What sellers can get from the pool, in dollars. */ usd?: number
  /** No pool with money was found, and the search itself worked. */ noPool: boolean
}
/** What we remember about a token in a wallet, so that nothing is said twice. */
export type Known = { told: CheckId[]; usd?: number }
export type News = { dangers: CheckId[]; fell?: { from: number; to: number } }

/** Below this a pool is so small that every trade halves it. */
const SMALL_POOL_USD = 500
const SEARCH_FAILED = new Set(['network request failed', 'pool data unavailable'])

/** Looks at one token with the same check as Bite First. */
export async function lookAt(client: PublicClient, token: Address): Promise<Look> {
  const report = await bite(client, token)
  const having = (status: Finding['status']) =>
    report.findings.filter((f) => f.status === status).map((f) => f.check)
  return {
    dangers: having('danger'),
    cleared: having('clear'),
    ...(report.pool?.usd !== undefined && { usd: report.pool.usd }),
    noPool: !report.pool && !report.findings.some((f) => SEARCH_FAILED.has(f.evidence)),
  }
}

/** Two looks a moment apart. Only what both of them found counts, so that one bad answer wakes nobody up. */
export const both = (first: Look, second: Look): Look => ({
  ...second,
  dangers: second.dangers.filter((d) => first.dangers.includes(d)),
  noPool: first.noPool && second.noPool,
})

/** Compares a look with what the owner already knows. */
export function compare(known: Known, look: Look): { news: News; next: Known } {
  const dangers = look.dangers.filter((d) => !known.told.includes(d))
  const usd = look.usd ?? (look.noPool ? 0 : undefined)
  const fell =
    usd !== undefined && known.usd !== undefined && known.usd >= SMALL_POOL_USD && usd < known.usd / 2
      ? { from: known.usd, to: usd }
      : undefined
  const top = usd === undefined ? known.usd : fell ? usd : Math.max(usd, known.usd ?? 0)
  return {
    news: { dangers, ...(fell && { fell }) },
    // A danger that went away is forgotten, so its return is news again. An unfinished check changes nothing.
    next: {
      told: [...known.told.filter((d) => !look.cleared.includes(d)), ...dangers],
      ...(top !== undefined && { usd: top }),
    },
  }
}

export const isNews = ({ dangers, fell }: News): boolean => dangers.length > 0 || fell !== undefined

/** Anybody can name a token, also with a web address or an insult, so only short plain names get into a message. */
export const plainName = (symbol: string | null, token: Address): string =>
  symbol && /^[\w$.-]{1,12}$/.test(symbol) && !/\.[a-z]{2,}$/i.test(symbol)
    ? symbol
    : `${token.slice(0, 6)}…${token.slice(-4)}`

export async function readDecimals(client: PublicClient, tokens: Address[]): Promise<Map<Address, number>> {
  const data = encodeFunctionData({ abi: erc20Abi, functionName: 'decimals' })
  const answers = await askMany(
    client,
    tokens.map((to) => ({ to, data })),
  )
  const found = new Map<Address, number>()
  tokens.forEach((token, i) => {
    const decimals = numberIn(answers[i])
    if (decimals !== null && decimals <= 36n) found.set(token, Number(decimals))
  })
  return found
}

export async function readNames(client: PublicClient, tokens: Address[]): Promise<Map<Address, string>> {
  const data = encodeFunctionData({ abi: erc20Abi, functionName: 'symbol' })
  const answers = await askMany(
    client,
    tokens.map((to) => ({ to, data })),
  )
  return new Map(tokens.map((token, i) => [token, plainName(textIn(answers[i]), token)]))
}
