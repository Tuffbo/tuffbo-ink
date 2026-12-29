import {
  encodeFunctionData,
  erc20Abi,
  isAddressEqual,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { simulate } from '../bite/simulate.ts'
import { storageFee } from '../shadow/moveOut.ts'
import { readKind, type AddressKind } from '../wallet/address.ts'
import { ethQuestion, numberIn } from '../wallet/calls.ts'
import { compareWithContacts, type Contact } from '../wallet/contacts.ts'
import { balanceData, tokenBalance } from '../wallet/balance.ts'

/** A payment from the user's own wallet. Without a token it is ETH. */
export type Payment = { owner: Address; to: Address; token: Address | null; amount: bigint }

export type Danger =
  | { state: 'danger'; why: 'lookalike'; contact: Contact }
  | { state: 'danger'; why: 'token-contract' | 'nobody' | 'yourself' | 'nothing-arrives' }
  /** The token keeps a part. This is the only danger that a person can accept. */
  | { state: 'danger'; why: 'less-arrives'; arrives: bigint; receiver: AddressKind }
export type PaymentCheck =
  | Danger
  /** `known` is the saved name. Without it, the screen has to say that this address was never saved. */
  | { state: 'clear'; arrives: bigint; receiver: AddressKind; known?: string }
  | { state: 'short'; of: 'amount' | 'fee'; missing: bigint }
  | { state: 'no-amount' | 'unchecked' }
type SendResult =
  /** `arrived` is null if the balance could not be read, or if the receiver moved the money in the same block. */
  | { state: 'done'; hash: Hex; arrived: bigint | null }
  | { state: 'unknown' | 'reverted'; hash: Hex }
  | { state: 'stopped'; check: PaymentCheck }
  | { state: 'refused' | 'wrong-wallet' | 'wrong-network' | 'failed' }

const balanceQuestion = (token: Address | null, who: Address): { to: Address; data: Hex } =>
  token ? { to: token, data: balanceData(who) } : ethQuestion(who)
const callFor = ({ to, token, amount }: Payment): { to: Address; data: Hex; value: bigint } =>
  token
    ? {
        to: token,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] }),
        value: 0n,
      }
    : { to, data: '0x', value: amount }

/**
 * Checks a payment before the wallet asks for a signature. The address comes first, because that needs no network.
 * The payment is then tried on top of the latest block, and the balances decide, not what the token claims. Never throws.
 */
export async function checkPayment(
  client: PublicClient,
  payment: Payment,
  contacts: Contact[],
  { feeIsPaid = false }: { /** Somebody else pays the network fee. */ feeIsPaid?: boolean } = {},
): Promise<PaymentCheck> {
  const { owner, to, token, amount } = payment
  if (amount <= 0n) return { state: 'no-amount' }
  if (isAddressEqual(to, zeroAddress)) return { state: 'danger', why: 'nobody' }
  if (isAddressEqual(to, owner)) return { state: 'danger', why: 'yourself' }
  if (token && isAddressEqual(to, token)) return { state: 'danger', why: 'token-contract' }
  const compared = compareWithContacts(to, contacts)
  if (compared.result === 'lookalike') return { state: 'danger', why: 'lookalike', contact: compared.contact }
  try {
    const call = callFor(payment),
      ask = (who: Address) => ({ from: owner, ...balanceQuestion(token, who) })
    const [eth, owned, receiver] = await Promise.all([
      client.getBalance({ address: owner }),
      token ? tokenBalance(client, token, owner) : null,
      readKind(client, to),
    ])
    const have = owned ?? eth
    if (have < amount) return { state: 'short', of: 'amount', missing: amount - have }

    const [before, sent, after] = (
      await simulate(client, [], [[ask(to), { from: owner, ...call }, ask(to)]])
    )[0]!
    const had = numberIn(before),
      has = numberIn(after)
    if (!sent!.ok || had === null || has === null || has <= had)
      return { state: 'danger', why: 'nothing-arrives' }

    if (!feeIsPaid) {
      const [gas, fees, storage] = await Promise.all([
        client.estimateGas({ account: owner, ...call, gasPrice: 0n }),
        client.estimateFeesPerGas(),
        storageFee(client, 250n),
      ])
      const cost = ((gas * 15n) / 10n) * fees.maxFeePerGas + 2n * storage + call.value
      if (eth < cost) return { state: 'short', of: 'fee', missing: cost - eth }
    }

    const arrives = has - had
    if (arrives < amount) return { state: 'danger', why: 'less-arrives', arrives, receiver }
    return {
      state: 'clear',
      arrives,
      receiver,
      ...(compared.result === 'same' && { known: compared.contact.name }),
    }
  } catch {
    return { state: 'unchecked' }
  }
}
