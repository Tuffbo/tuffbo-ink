import { getAddress, isAddressEqual, type Address } from 'viem'
import { toLatin } from '../lookalikes.ts'
import { skeleton } from './impostor.ts'

export type Twin = { address: Address; name: string; usd: number; ownUsd: number }
type Listed = {
  chainId: string
  baseToken: { address: string; symbol: string; name: string }
  liquidity?: { usd?: number }
}

/** The search knows the genuine spelling, so a disguised symbol is also searched in plain letters. */
const spellings = (symbol: string) =>
  new Set(
    [
      symbol,
      toLatin(symbol.normalize('NFKC').replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')),
      skeleton(symbol),
    ].filter(Boolean),
  )

async function search(text: string, fetchFn: typeof fetch): Promise<Listed[]> {
  const res = await fetchFn(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(text)}`, {
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return ((await res.json()) as { pairs: Listed[] }).pairs.filter((p) => p.chainId === 'ink')
}

/**
 * Finds the largest other token on Ink with the same symbol, if its pool is larger than the pool of `token`.
 * Which one is genuine can not be known from this, so it is a notice and not a danger.
 */
export async function findTwin(
  token: Address,
  symbol: string,
  fetchFn: typeof fetch = fetch,
): Promise<Twin | null | 'unknown'> {
  const searches = await Promise.allSettled([...spellings(symbol)].map((text) => search(text, fetchFn)))
  const nothing = searches.some((s) => s.status === 'rejected') ? 'unknown' : null
  try {
    let ownUsd = 0
    let largest: Omit<Twin, 'ownUsd'> | null = null
    for (const { baseToken, liquidity } of searches.flatMap((s) =>
      s.status === 'fulfilled' ? s.value : [],
    )) {
      if (skeleton(baseToken.symbol) !== skeleton(symbol)) continue
      const address = getAddress(baseToken.address)
      const usd = liquidity?.usd ?? 0
      if (isAddressEqual(address, token)) ownUsd = Math.max(ownUsd, usd)
      else if (usd > (largest?.usd ?? 0)) largest = { address, name: baseToken.name, usd }
    }
    return largest && largest.usd > ownUsd ? { ...largest, ownUsd } : nothing
  } catch {
    return 'unknown'
  }
}
