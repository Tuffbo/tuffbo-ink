import { encodeFunctionData, isHex, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { codeOf, onInk, sendFrom, type Provider } from '../wallet/provider.ts'
import { settled } from '../wallet/settled.ts'
import { AUTHORIZATION, domainOf, INK_ID } from './dollars.ts'
import { nonceFor, queryOf, type PayRequest } from './link.ts'

export type PayResult =
  | { state: 'paid'; hash: Hex }
  /** This wallet paid this link before, or the payment arrived although we had lost its trace. */
  | { state: 'already' }
  /** `again` sends the same signed payment. It can not pay twice. */
  | { state: 'unknown'; hash?: Hex; again(): Promise<PayResult> }
  | { state: 'not-paid'; why: 'would-fail' | 'busy' | 'over' }
  /** We can not pay the network fee. `self` lets the payer do it with the same signature, so the dollar still takes this payment only once. */
  | { state: 'not-paid'; why: 'closed' | 'smart-wallet' | 'no-eth'; self(): Promise<PayResult> }
  | { state: 'refused' | 'wrong-wallet' | 'wrong-network' | 'failed' }
type Options = { site?: string; fetchFn?: typeof fetch; tries?: number; waitMs?: number }

const VALID_SECONDS = 600n
const abi = parseAbi([
  'function authorizationState(address from, bytes32 nonce) view returns (bool)',
  'function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)',
])
const EIP712Domain = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
]

/** Asks the wallet for a signature and hands the payment to our server, which pays the network fee. The payer needs no ETH. Never throws. */
export async function payRequest(
  wallet: Provider,
  client: PublicClient,
  owner: Address,
  request: PayRequest,
  options: Options = {},
): Promise<PayResult> {
  const { dollar, to, amount } = request
  let header: string, nonce: Hex, until: bigint, signature: Hex
  try {
    const ready = await onInk(wallet, owner)
    if (ready !== 'ready') return { state: ready }
    nonce = nonceFor(request)
    const { timestamp } = await client.getBlock()
    until = timestamp + VALID_SECONDS
    const message = {
      from: owner,
      to,
      value: String(amount),
      validAfter: '0',
      validBefore: String(until),
      nonce,
    }
    const typed = {
      domain: domainOf(dollar),
      types: { EIP712Domain, ...AUTHORIZATION },
      primaryType: 'TransferWithAuthorization',
      message,
    }
    signature = (await wallet.request({
      method: 'eth_signTypedData_v4',
      params: [owner, JSON.stringify(typed)],
    })) as Hex
    const accepted = {
      scheme: 'exact',
      network: `eip155:${INK_ID}`,
      amount: String(amount),
      asset: dollar.address,
      payTo: to,
    }
    header = btoa(
      JSON.stringify({ x402Version: 2, accepted, payload: { signature, authorization: message } }),
    )
  } catch (error) {
    return { state: codeOf(error) === 4001 ? 'refused' : 'failed' }
  }
  /** Asks the dollar itself. "over" means that the time of the payment ended without it. Null means that Ink did not answer. */
  const look = async (): Promise<Fate> => {
    try {
      const { number: blockNumber, timestamp } = await client.getBlock()
      if (
        await client.readContract({
          address: dollar.address,
          abi,
          functionName: 'authorizationState',
          args: [owner, nonce],
          blockNumber,
        })
      )
        return 'used'
      return timestamp >= until ? 'over' : 'open'
    } catch {
      return null
    }
  }
  const args = [owner, to, amount, 0n, until, nonce, signature] as const,
    call = { abi, functionName: 'transferWithAuthorization', args } as const
  const pay: Self = async (why) => {
    const [fate, eth] = await Promise.all([look(), client.getBalance({ address: owner }).catch(() => null)]),
      again = () => deliver(header, request, look, self, options, { maybe: true })
    if (fate === 'used') return { state: 'already' }
    if (fate === 'over') return { state: 'not-paid', why: 'over' }
    if (!fate) return { state: 'not-paid', why, self: () => self(why) }
    if (eth === 0n) return { state: 'not-paid', why: 'no-eth', self: () => self('no-eth') }
    if (
      !(await client.simulateContract({ ...call, address: dollar.address, account: owner }).then(
        () => true,
        () => false,
      ))
    )
      return { state: 'not-paid', why: 'would-fail' }
    try {
      const hash = await sendFrom(wallet, owner, { to: dollar.address, data: encodeFunctionData(call) })
      if (hash === 'wrong-wallet' || hash === 'wrong-network') return { state: hash }
      if (!isHex(hash)) return { state: 'unknown', again }
      const receipt = await settled(client, hash)
      // The hash comes from the wallet app. Only the dollar can say that it belongs to this payment.
      const end = receipt && (await look())
      if (end === 'used')
        return receipt!.status === 'success'
          ? { state: 'paid', hash: receipt!.transactionHash }
          : { state: 'already' }
      return end && receipt!.status !== 'success'
        ? { state: 'not-paid', why: 'would-fail' }
        : { state: 'unknown', hash, again }
    } catch (error) {
      if (codeOf(error) === 4001) return { state: 'refused' }
      // The wallet app may have sent it before it failed.
      return (await look()) === 'used' ? { state: 'already' } : { state: 'unknown', again }
    }
  }
  let running: Promise<PayResult> | undefined
  // Two presses at the same moment are one payment.
  const self: Self = (why) =>
    (running ??= pay(why).finally(() => {
      running = undefined
    }))
  return deliver(header, request, look, self, options, { maybe: false })
}

type Fate = 'used' | 'open' | 'over' | null
type Self = (why: 'closed' | 'smart-wallet' | 'no-eth') => Promise<PayResult>

/**
 * From here on the payment is signed. "not paid" needs a clear no from our server, and no earlier try with an unknown end.
 * After such a try only the dollar itself can say that nothing was paid.
 */
async function deliver(
  header: string,
  request: PayRequest,
  look: () => Promise<Fate>,
  self: Self,
  options: Options,
  trace: { maybe: boolean; hash?: Hex },
): Promise<PayResult> {
  const { site = '', fetchFn = fetch, tries = 8, waitMs = 2_000 } = options
  let { maybe, hash } = trace
  for (let i = 0; i < tries; i++) {
    try {
      const answer = await fetchFn(`${site}/pay?${queryOf(request)}`, {
          headers: { 'payment-signature': header },
        }),
        body = (await answer.json().catch(() => ({}))) as {
          transaction?: Hex
          charged?: unknown
          reason?: unknown
        }
      if (answer.status === 200 && body.transaction) return { state: 'paid', hash: body.transaction }
      if (body.charged === true && (await look()) === 'used') return { state: 'already' }
      if (body.charged !== false) {
        maybe = true
        hash = body.transaction ?? hash
      } else if (!maybe) {
        if (answer.status === 429) return { state: 'not-paid', why: 'busy' }
        if (answer.status !== 402) return { state: 'not-paid', why: 'closed', self: () => self('closed') }
        const fate = await look()
        if (fate === 'used') return { state: 'already' }
        if (fate)
          return body.reason === 'has-code'
            ? { state: 'not-paid', why: 'smart-wallet', self: () => self('smart-wallet') }
            : { state: 'not-paid', why: 'would-fail' }
        maybe = true
      }
    } catch {
      maybe = true /* The line was cut. The payment may have arrived or not. */
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, waitMs))
  }
  const fate = await look()
  if (fate === 'used') return { state: 'already' }
  if (fate === 'over') return { state: 'not-paid', why: 'over' }
  return {
    state: 'unknown',
    ...(hash && { hash }),
    again: () => deliver(header, request, look, self, options, { maybe, ...(hash && { hash }) }),
  }
}
