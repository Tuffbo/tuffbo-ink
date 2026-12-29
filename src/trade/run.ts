import { erc20Abi, type Address, type Hex, type PublicClient } from 'viem'
import { simulate } from '../bite/simulate.ts'
import type { Pool } from '../bite/trade.ts'
import { PERMIT2, permit2Abi } from '../wallet/approvals.ts'
import { codeOf, type Provider } from '../wallet/provider.ts'
import { planTrade, ROUTER, tradeDeadline, type Side, type Step, type StepName } from './plan.ts'
import { tokenBalance } from '../wallet/balance.ts'
import { sendAndWait } from '../wallet/sendAndWait.ts'

export type Trade = { pool: Pool; side: Side; owner: Address; amount: bigint; minimum: bigint }
export type TradeResult =
  | { state: 'done'; hash: Hex }
  /** Sent, but the result is not known yet. Sending it again could trade twice. */
  | { state: 'unknown'; hash: Hex }
  | { state: 'refused' | 'wrong-wallet' | 'wrong-network' | 'price-moved' | 'switched-off' | 'failed' }

type Deps = {
  /** The emergency switch. It counts as off if it can not be read. */
  isOpen(): Promise<boolean>
  onStep?(step: StepName): void
  waitMs?: number
}

const works = async (client: PublicClient, owner: Address, steps: Step[]): Promise<boolean> => {
  const [results] = await simulate(
    client,
    [],
    [steps.map(({ to, data, value }) => ({ from: owner, to, data, ...(value !== undefined && { value }) }))],
  )
  return results!.every((r) => r.ok)
}

async function hasRight(
  client: PublicClient,
  step: StepName,
  { owner, pool, amount }: Trade,
  deadline: bigint,
): Promise<boolean> {
  if (step === 'approve-token')
    return (
      (await client.readContract({
        address: pool.token,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [owner, PERMIT2],
      })) >= amount
    )
  if (step !== 'approve-router') return false
  const [allowed, ends] = await client.readContract({
    address: PERMIT2,
    abi: permit2Abi,
    functionName: 'allowance',
    args: [owner, pool.token, ROUTER],
  })
  return allowed >= amount && BigInt(ends) >= deadline
}

/** Sends the transactions of one trade. Tries each one in a simulation first. Never throws and never repeats a transaction. */
export async function runTrade(
  wallet: Provider,
  client: PublicClient,
  trade: Trade,
  { isOpen, onStep, waitMs = 60_000 }: Deps,
): Promise<TradeResult> {
  if (trade.minimum <= 0n) return { state: 'failed' }
  if (!(await isOpen().catch(() => false))) return { state: 'switched-off' }
  try {
    const held = await tokenBalance(client, trade.pool.token, trade.owner)
    const deadline = tradeDeadline()
    const steps = planTrade({ ...trade, held, deadline })
    // Tries everything at once, so that nobody pays for an approval of a trade that can not work.
    if (!(await works(client, trade.owner, steps))) return { state: 'price-moved' }
    for (const step of steps) {
      if (await hasRight(client, step.name, trade, deadline)) continue
      if (step.name === 'swap' && steps.length > 1 && !(await works(client, trade.owner, [step])))
        return { state: 'price-moved' }
      // Minutes can pass between two signatures.
      if (!(await isOpen().catch(() => false))) return { state: 'switched-off' }
      onStep?.(step.name)
      // A pool writes its price history when a new second starts, which costs more than the estimate. Unused gas is not paid.
      const gas =
        ((await client.estimateGas({
          account: trade.owner,
          to: step.to,
          data: step.data,
          ...(step.value !== undefined && { value: step.value }),
        })) *
          15n) /
        10n
      const sent = await sendAndWait(wallet, client, trade.owner, { ...step, gas }, { waitMs })
      if (sent.state !== 'done' || step.name === 'swap') return sent
    }
    return { state: 'failed' }
  } catch (error) {
    return { state: codeOf(error) === 4001 ? 'refused' : 'failed' }
  }
}
