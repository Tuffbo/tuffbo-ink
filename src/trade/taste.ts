import { type Address, type PublicClient } from 'viem'
import { isOnUniswap } from '../bite/exchange.ts'
import { randomAddress, simulate, type CallResult, type SimCall } from '../bite/simulate.ts'
import { MAX_LOSS_BPS, type Pool } from '../bite/trade.ts'
import type { Verdict } from '../bite/types.ts'
import { ethQuestion, numberIn } from '../wallet/calls.ts'
import { planTrade, tradeDeadline, tradesAgainstEth, WETH, type Side } from './plan.ts'
import { balanceData, tokenBalance } from '../wallet/balance.ts'

export type Order = { pool: Pool; side: Side; amount: bigint; owner?: Address }
/** For a purchase, `back` is the ETH that an immediate sale brings, and `lossBps` compares it with the price. */
export type Taste = {
  receive: bigint
  back?: bigint
  lossBps?: number
  /** Why the immediate sale fails. */ saleError?: string
}

const LARGEST = 2n ** 128n

/** The lowest result that the user accepts. 100 basis points are 1%. */
export const lowest = (expected: bigint, slippageBps: number): bigint =>
  (expected * BigInt(10_000 - slippageBps)) / 10_000n

/** Why Tuffbo does not let the user buy, or null. Selling is never locked, so that people can always leave. */
export function buyLock(verdict: Verdict, taste: Taste | { refused: string }): string | null {
  if (verdict === 'danger') return 'danger was found'
  if (verdict === 'cannot-check') return 'this token can not be checked'
  if ('refused' in taste) return taste.refused
  if (taste.lossBps === undefined) return 'selling back was not tested'
  return taste.lossBps > MAX_LOSS_BPS ? `selling back loses more than ${MAX_LOSS_BPS / 100}%` : null
}

/** Runs the real transactions in a simulation, and for a purchase also a sale after `waitSeconds`. Throws if the node does not answer. */
export async function tasteTrade(
  client: PublicClient,
  { pool, side, amount, owner }: Order,
  waitSeconds = 0,
): Promise<Taste | { refused: string }> {
  if (amount <= 0n) return { refused: 'enter an amount' }
  if (amount >= LARGEST) return { refused: 'the amount is too large' }
  if (!tradesAgainstEth(pool)) return { refused: 'this pool does not trade against ETH' }
  // The router finds the pool by itself. Without this, it could trade in another pool than the one we checked.
  if (!(await isOnUniswap(client, pool))) return { refused: 'this pool is not on Uniswap' }
  const who = owner ?? randomAddress(),
    deadline = tradeDeadline() + BigInt(waitSeconds)
  if (owner) {
    const has =
      side === 'buy'
        ? await client.getBalance({ address: owner })
        : await tokenBalance(client, pool.token, owner)
    if (has < amount) return { refused: side === 'buy' ? 'not enough ETH' : 'not enough tokens' }
  } else if (side === 'sell') return { refused: 'connect a wallet to sell' }

  const tokens: SimCall = {
    from: who,
    to: pool.token,
    data: balanceData(who),
  }
  const eth: SimCall = { from: who, ...ethQuestion(who) }
  const trade = (s: Side, size: bigint): SimCall[] =>
    planTrade({ pool, side: s, owner: who, amount: size, minimum: 0n, held: 0n, deadline }).map(
      ({ to, data, value }) => ({ from: who, to, data, ...(value !== undefined && { value }) }),
    )
  // A preview without a wallet borrows the ETH from the contract that holds everyone's wrapped ETH.
  const lent: SimCall[] = owner ? [] : [{ from: WETH, to: who, data: '0x', value: amount }]
  const measured = (calls: CallResult[]): { reason: string } | { gained: bigint } => {
    const failed = calls.find((c) => !c.ok)
    if (failed && !failed.ok) return { reason: failed.reason }
    const [before, after] = [numberIn(calls[0]), numberIn(calls.at(-1))]
    return before === null || after === null
      ? { reason: 'the balance can not be read' }
      : { gained: after - before }
  }

  if (side === 'sell') {
    const [sale] = await simulate(client, [], [[eth, ...trade('sell', amount), eth]])
    const result = measured(sale!)
    return 'reason' in result ? { refused: result.reason } : { receive: result.gained }
  }
  const purchase = [eth, tokens, ...trade('buy', amount), tokens, eth]
  const [first] = await simulate(client, [], [[...lent, ...purchase]])
  const calls = first!.slice(lent.length),
    bought = measured(calls.slice(1, -1)),
    left = measured([calls[0]!, calls.at(-1)!])
  if ('reason' in bought) return { refused: bought.reason }
  if (bought.gained <= 0n) return { refused: 'the purchase brings no tokens' }
  if ('reason' in left) return { refused: left.reason }
  if (-left.gained < (amount * 99n) / 100n) return { refused: 'the pool has too few tokens for this amount' }
  const [, second] = await simulate(
    client,
    [],
    [
      [...lent, ...purchase],
      [eth, ...trade('sell', bought.gained), eth],
    ],
    waitSeconds,
  )
  const sold = measured(second!)
  const back = 'reason' in sold || sold.gained < 0n ? 0n : sold.gained
  return {
    receive: bought.gained,
    back,
    lossBps: Number(((amount - back) * 10_000n) / amount),
    ...('reason' in sold && { saleError: sold.reason }),
  }
}
