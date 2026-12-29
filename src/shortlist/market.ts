import { getAddress, isAddress, type Address } from 'viem'

/** The market data takes 30 tokens in one request. */
const AT_ONCE = 30
const REQUESTS_AT_ONCE = 4

export type Market = {
  /** Written by the maker of the token, so it can say anything. */ name: string
  /** The size of the pool as trading sites show it. It counts the token's own coins as money. */ shown: number
  /** The money on the other side of the pool. Only this can pay a seller. */ usd: number
  volume: number
  /** When its first pool opened. */ made: number
}
type Pair = {
  baseToken?: { address?: string; symbol?: string }
  priceUsd?: string
  priceNative?: string
  liquidity?: { usd?: number; quote?: number }
  volume?: { h24?: number }
  pairCreatedAt?: number
}

/** Reads the market of many tokens. Tokens without an answer are left out. */
export async function readMarket(
  tokens: Address[],
  fetchFn: typeof fetch = fetch,
): Promise<Map<Address, Market>> {
  const found = new Map<Address, Market>(),
    parts: Address[][] = []
  for (let i = 0; i < tokens.length; i += AT_ONCE) parts.push(tokens.slice(i, i + AT_ONCE))
  const readParts = async () => {
    for (let part; (part = parts.shift());)
      for (const pair of await readPairs(part, fetchFn)) add(found, pair)
  }
  await Promise.all(Array.from({ length: REQUESTS_AT_ONCE }, readParts))
  return found
}

async function readPairs(tokens: Address[], fetchFn: typeof fetch): Promise<Pair[]> {
  try {
    const answer = await fetchFn(`https://api.dexscreener.com/tokens/v1/ink/${tokens.join(',')}`, {
      signal: AbortSignal.timeout(10_000),
    })
    const pairs: unknown = answer.ok ? await answer.json() : []
    return Array.isArray(pairs) ? (pairs as Pair[]) : []
  } catch {
    return []
  }
}

function add(found: Map<Address, Market>, pair: Pair): void {
  const address = pair.baseToken?.address
  if (!address || !isAddress(address, { strict: false })) return
  const token = getAddress(address),
    quotePrice = Number(pair.priceUsd) / Number(pair.priceNative),
    usd = (pair.liquidity?.quote ?? 0) * quotePrice,
    before = found.get(token)
  const pool: Market = {
    name: pair.baseToken?.symbol ?? '',
    shown: pair.liquidity?.usd ?? 0,
    usd: Number.isFinite(usd) ? usd : 0,
    volume: pair.volume?.h24 ?? 0,
    made: pair.pairCreatedAt ?? 0,
  }
  if (!before) return void found.set(token, pool)
  // The pool with the most money is the main one. The trades of all pools count.
  found.set(token, {
    ...(pool.usd > before.usd ? pool : before),
    shown: Math.max(pool.shown, before.shown),
    // A token is as old as its oldest pool.
    made: Math.min(pool.made || before.made, before.made || pool.made),
    volume: pool.volume + before.volume,
  })
}
