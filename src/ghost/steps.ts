import { parseEther, type Address, type PublicClient } from 'viem'
import type { Provider } from '../wallet/provider.ts'
import { sendInTurn, type Sent } from './broadcaster.ts'
import type { Call, Kit, Offer, Proven, Quote } from './kit.ts'
import type { Lock } from './lock.ts'
import { tell } from './reason.ts'
import { within } from './within.ts'
import { sendAndWait, type Sent as Outcome } from '../wallet/sendAndWait.ts'

const ETHEREUM = 1
/** With less, the fee of the broadcaster would take too much of it. */
export const LEAST_DEPOSIT = parseEther('0.01')

type StepResult = Outcome | { state: 'switched-off' }

async function send(
  wallet: Provider,
  eth: PublicClient,
  owner: Address,
  call: Call,
  waitMs: number,
): Promise<StepResult> {
  try {
    await eth.call({ account: owner, ...call })
  } catch {
    return { state: 'failed' }
  }
  return sendAndWait(wallet, eth, owner, call, { waitMs, chainId: ETHEREUM })
}

/** Puts ETH into the private balance. Everybody can see this step. */
export async function putIn(
  wallet: Provider,
  eth: PublicClient,
  {
    kit,
    owner,
    amount,
    isOpen,
    waitMs = 180_000,
  }: {
    kit: Pick<Kit, 'putIn'>
    owner: Address
    amount: bigint
    isOpen(): Promise<boolean>
    waitMs?: number
  },
): Promise<StepResult> {
  if (amount < LEAST_DEPOSIT) return { state: 'failed' }
  if (!(await isOpen().catch(() => false))) return { state: 'switched-off' }
  const call = await kit.putIn(amount).catch(() => null)
  return call ? send(wallet, eth, owner, call, waitMs) : { state: 'failed' }
}

/** Brings ETH back to the user's own wallet, where everybody can see it. It needs no broadcaster and works with the switch off, so nobody can hold the money back. */
export async function takeBack(
  wallet: Provider,
  eth: PublicClient,
  {
    kit,
    owner,
    amount,
    waitMs = 180_000,
  }: {
    kit: Pick<Kit, 'takeBack'>
    owner: Address
    amount: bigint
    waitMs?: number
  },
): Promise<StepResult> {
  const call = await eth
    .getGasPrice()
    .then((gasPrice) => kit.takeBack(amount, owner, gasPrice * 2n))
    .catch(() => null)
  return call ? send(wallet, eth, owner, call, waitMs) : { state: 'failed' }
}

/** Sends a part of the private balance to a new address on Ink. The proof is made on this device, and somebody else sends it. */
export async function takeOut(
  eth: PublicClient,
  {
    kit,
    quote,
    lock,
    anyway = false,
    carry,
    remember,
    isOpen,
    proveMs = 150_000,
    turnMs,
    waitMs,
    stepMs,
  }: {
    kit: Pick<Kit, 'prove'>
    quote: Quote
    lock: Lock
    /** The user read how few others there are and goes on. The first hour and the common amounts can not be skipped. */
    anyway?: boolean
    carry(proven: Proven): Promise<unknown>
    /** Runs before anything is sent, so that this address is never used twice. False if it can not be remembered. */
    remember(): boolean
    isOpen(): Promise<boolean>
    /** A slow phone needs a while, but a proof that never ends must not hold the page. */
    proveMs?: number
    turnMs?: number
    waitMs?: number
    stepMs?: number
  },
): Promise<Sent | { state: 'locked' | 'switched-off' | 'failed' | 'no-memory' }> {
  if (!lock.open && !(anyway && lock.reason === 'crowd')) return { state: 'locked' }
  if (!(await isOpen().catch(() => false))) return { state: 'switched-off' }
  const [first, ...others] = quote.offers
  if (!first) return { state: 'failed' }
  const prove = (offer: Offer) => within(proveMs, kit.prove(quote, offer))
  const proven = await prove(first).catch((error) => tell('the proof was not made', error))
  if (!proven) return { state: 'failed' }
  if (!remember()) return { state: 'no-memory' }
  return sendInTurn(eth, {
    proven,
    others,
    prove,
    to: quote.to,
    amount: quote.arrives,
    carry,
    ...(turnMs !== undefined && { turnMs }),
    ...(waitMs !== undefined && { waitMs }),
    ...(stepMs !== undefined && { stepMs }),
  })
}
