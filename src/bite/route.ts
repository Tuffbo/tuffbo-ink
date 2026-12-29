import type { PublicClient } from 'viem'
import { tradesAgainstEth } from '../trade/plan.ts'
import { tasteTrade } from '../trade/taste.ts'
import { PERMIT2 } from '../wallet/approvals.ts'
import { LARGE, lossEvidence, MAX_LOSS_BPS, partOf, sellThrough, SMALL, type Pool } from './trade.ts'
import type { Finding } from './types.ts'

/** `untested` means that the purchase failed. `short` means that the sale worked only in part. */
export type Trip = { untested: string } | { refused: string } | { short: string } | { lossBps: number }

async function trade(client: PublicClient, pool: Pool, divisor: bigint, waitSeconds: number): Promise<Trip> {
  if (tradesAgainstEth(pool)) {
    const taste = await tasteTrade(client, { pool, side: 'buy', amount: partOf(pool, divisor) }, waitSeconds)
    if ('refused' in taste) return { untested: taste.refused }
    return taste.saleError !== undefined ? { refused: taste.saleError } : { lossBps: taste.lossBps! }
  }
  // We plan complete trades only against ETH. Here the test contract takes the place of Permit2, which moves the tokens in every sale.
  const trip = await sellThrough(client, pool, PERMIT2, divisor, waitSeconds)
  if ('sellError' in trip) return { refused: trip.sellError }
  if ('shortSale' in trip) return { short: trip.shortSale }
  return 'lossBps' in trip ? { lossBps: trip.lossBps } : { untested: trip.buyError }
}

/** From large to small, because honest tokens often limit the size of one purchase. Any other problem is final. */
export async function largestTrip(attempt: (divisor: bigint) => Promise<Trip>): Promise<Trip> {
  let trip: Trip = { untested: 'no size worked' }
  for (const divisor of LARGE) {
    trip = await attempt(divisor)
    if (!('untested' in trip)) break
  }
  return trip
}

/** Null means that nothing is wrong. */
export function judgeTrips(
  pool: Pool,
  small: Trip,
  large: Trip,
): Pick<Finding, 'status' | 'evidence'> | null {
  if ('refused' in small)
    return {
      status: 'danger',
      evidence: `a direct sale works, but a sale on Uniswap fails: ${small.refused}`,
    }
  if ('refused' in large)
    return {
      status: 'danger',
      evidence: `on Uniswap a small amount sells, but a larger amount fails: ${large.refused}`,
    }
  const lossBps = Math.max(...[small, large].map((trip) => ('lossBps' in trip ? trip.lossBps : 0)))
  if (lossBps > MAX_LOSS_BPS)
    return { status: 'danger', evidence: `on Uniswap, ${lossEvidence(pool, lossBps)}` }
  if ('short' in small) return { status: 'unknown', evidence: `on Uniswap, ${small.short}` }
  if ('short' in large)
    return {
      status: 'unknown',
      evidence: `on Uniswap a small amount sells, but for a larger amount ${large.short}`,
    }
  if ('untested' in small)
    return { status: 'unknown', evidence: `a sale on Uniswap could not be tested: ${small.untested}` }
  if ('untested' in large)
    return {
      status: 'unknown',
      evidence: `only a very small sale on Uniswap could be tested: ${large.untested}`,
    }
  return null
}

/**
 * Sells the way that people really sell on Uniswap, because a token can refuse only that way.
 * Tries a small and a larger sale, because a trap can let only small sales out.
 * Null means that nothing is wrong. Call it only for a pool on Uniswap. Throws if the node does not answer.
 */
export async function checkRoute(
  client: PublicClient,
  pool: Pool,
  waitSeconds = 0,
): Promise<Pick<Finding, 'status' | 'evidence'> | null> {
  const attempt = (divisor: bigint) => trade(client, pool, divisor, waitSeconds)
  const [small, large] = await Promise.all([attempt(SMALL), largestTrip(attempt)])
  return judgeTrips(pool, small, large)
}
