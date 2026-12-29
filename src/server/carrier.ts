import {
  encodeFunctionData,
  getAddress,
  isAddress,
  isHex,
  keccak256,
  parseAbi,
  parseGwei,
  verifyTypedData,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from 'viem'
import { AUTHORIZATION, domainOf, type Dollar } from '../pay/dollars.ts'
import { tokenBalance } from '../wallet/balance.ts'

/** Brings signed dollar payments (EIP-3009) to the chain and pays the network fee. It can never change who gets the money, or how much. */

const NUMBER_MS = 30_000
/** A plain payment needs about 65,000. The limit keeps a strange payer from spending our network fees. */
const GAS = 150_000n
const abi = parseAbi([
  'function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)',
  'function balanceOf(address) view returns (uint256)',
  'function authorizationState(address from, bytes32 nonce) view returns (bool)',
])

export type SignedPayment = {
  dollar: Dollar
  from: Address
  to: Address
  value: bigint
  validAfter: bigint
  validBefore: bigint
  nonce: Hex
  signature: Hex
}
/** A signed transaction. The same bytes can be sent again without paying twice. */
export type Sent = { raw: Hex; hash: Hex; number: number }
export type CarrierOptions = {
  client: PublicClient
  wallet: WalletClient<Transport, Chain, Account>
  receiptMs?: number
  /** In wei. Above this price we wait, because the fee could cost more than it is worth. */
  mostGasPrice?: bigint
}
export const keyOf = ({ dollar, from, nonce }: SignedPayment): string =>
  `${dollar.address}${from}${nonce}`.toLowerCase()
export type Carrier = ReturnType<typeof openCarrier>

export function openCarrier({
  client,
  wallet,
  receiptMs = 30_000,
  mostGasPrice = parseGwei('0.02'),
}: CarrierOptions) {
  /** Signed payments without a known end. Their money is still in the balance, but it is promised already. */
  const promised = new Map<string, SignedPayment>()
  let queue: Promise<unknown> = Promise.resolve(),
    last = { number: -1, at: 0 }

  const transfer = (p: SignedPayment) =>
    ({
      account: wallet.account,
      address: p.dollar.address,
      abi,
      functionName: 'transferWithAuthorization',
      args: [p.from, p.to, p.value, p.validAfter, p.validBefore, p.nonce, p.signature],
    }) as const

  /** Signs one after the other, so that two transactions never take the same number. The hash is known before anything is sent. Null means that the balance is promised to other payments. */
  const send = (p: SignedPayment): Promise<Sent | null> => {
    const signed = queue.then(async () => {
      const [pending, held] = await Promise.all([
        client.getTransactionCount({ address: wallet.account.address, blockTag: 'pending' }),
        tokenBalance(client, p.dollar.address, p.from),
      ])
      const others = [...promised]
        .filter(
          ([key, other]) =>
            key !== keyOf(p) && other.from === p.from && other.dollar.address === p.dollar.address,
        )
        .reduce((sum, [, other]) => sum + other.value, 0n)
      if (held < others + p.value) return null
      // A node can be a moment behind. After a while only the node counts, so that a lost transaction does not block the next ones.
      const number = Date.now() - last.at < NUMBER_MS ? Math.max(pending, last.number + 1) : pending
      const request = await wallet.prepareTransactionRequest({
        account: wallet.account,
        chain: wallet.chain,
        to: p.dollar.address,
        data: encodeFunctionData(transfer(p)),
        gas: GAS,
        nonce: number,
      })
      if (request.maxFeePerGas! > mostGasPrice) throw new Error('the network is too expensive')
      const raw = (await wallet.signTransaction(
          request as Parameters<typeof wallet.signTransaction>[0],
        )) as Hex,
        sent = { raw, hash: keccak256(raw), number }
      promised.set(keyOf(p), p)
      // An error here does not prove that nothing went out. Only the receipt counts.
      await client.sendRawTransaction({ serializedTransaction: raw }).then(
        () => {
          last = { number, at: Date.now() }
        },
        () => {},
      )
      return sent
    })
    queue = signed.catch(() => {})
    return signed
  }

  /** Whether the dollar has taken this payment, whoever carried it. Null means that Ink did not answer. */
  const taken = (p: SignedPayment): Promise<boolean | null> =>
    client
      .readContract({
        address: p.dollar.address,
        abi,
        functionName: 'authorizationState',
        args: [p.from, p.nonce],
      })
      .catch(() => null)

  return {
    send,
    /** Whether fees can be paid at the moment. Null means that Ink did not answer. */
    async canPay(): Promise<boolean | null> {
      try {
        const [{ maxFeePerGas }, balance] = await Promise.all([
          client.estimateFeesPerGas(),
          client.getBalance({ address: wallet.account.address }),
        ])
        return maxFeePerGas <= mostGasPrice && balance >= GAS * maxFeePerGas
      } catch {
        return null
      }
    },
    /**
     * Every payment has to pass this before it is sent. Only a plain wallet may pay: the dollar would ask a wallet with code about its own
     * signature, and that code would run on our costs. After that the dollar itself checks the balance, the time, and the reuse, in a trial that sends nothing.
     * Null means that Ink did not answer.
     */
    async check(
      p: SignedPayment,
    ): Promise<'ready' | 'wrong-signature' | 'has-code' | 'used' | 'would-fail' | null> {
      const { dollar, from, signature, to, value, validAfter, validBefore, nonce } = p
      const own = await verifyTypedData({
        address: from,
        domain: domainOf(dollar),
        types: AUTHORIZATION,
        primaryType: 'TransferWithAuthorization',
        message: { from, to, value, validAfter, validBefore, nonce },
        signature,
      }).catch(() => false)
      if (!own) return 'wrong-signature'
      try {
        const code = await client.getCode({ address: from })
        if (code && code !== '0x') return 'has-code'
      } catch {
        return null
      }
      if (
        await client.simulateContract({ ...transfer(p), gas: GAS }).then(
          () => true,
          () => false,
        )
      )
        return 'ready'
      const used = await taken(p)
      return used === null ? null : used ? 'used' : 'would-fail'
    },
    taken,
    /** Null means that the end is not known yet. */
    async confirm(p: SignedPayment, { hash }: Sent): Promise<'success' | 'reverted' | null> {
      const receipt = await client
        .waitForTransactionReceipt({ hash, timeout: receiptMs, checkReplacement: false })
        .catch(() => null)
      if (receipt) promised.delete(keyOf(p))
      return receipt?.status ?? null
    },
    /** Brings a payment without a known end back to life. "over" means that its time ended without a payment. */
    async revive(p: SignedPayment, sent: Sent): Promise<Sent | 'over'> {
      try {
        const { number: blockNumber, timestamp } = await client.getBlock()
        const [taken, count] = await Promise.all([
          client.readContract({
            address: p.dollar.address,
            abi,
            functionName: 'authorizationState',
            args: [p.from, p.nonce],
            blockNumber,
          }),
          client.getTransactionCount({ address: wallet.account.address, blockNumber }),
        ])
        if (!taken && timestamp >= p.validBefore) {
          promised.delete(keyOf(p))
          return 'over'
        }
        // Another transaction took the number, so this one can never happen. The dollar takes one payment only once, so signing again is no risk.
        if (!taken && count > sent.number) return (await send(p)) ?? sent
        if (!taken) await client.sendRawTransaction({ serializedTransaction: sent.raw })
      } catch {
        /* The receipt decides. */
      }
      return sent
    },
    forget: (key: string) => {
      promised.delete(key)
    },
  }
}

const whole = (value: unknown): bigint => {
  if (typeof value !== 'string' || !/^\d{1,78}$/.test(value)) throw new Error('not a whole number')
  return BigInt(value)
}
const LONGEST_HEADER = 8_000,
  NETWORK = 'eip155:57073'

/** The terms of x402 version 2, scheme "exact". */
export const termsFor = (dollar: Dollar, payTo: Address, amount: bigint, seconds: number) => ({
  scheme: 'exact',
  network: NETWORK,
  amount: String(amount),
  asset: dollar.address,
  payTo,
  maxTimeoutSeconds: seconds,
  extra: { name: dollar.name, version: dollar.version },
})
export const encodeHeader = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64')

/** Reads a payment from the header of a request and compares it with our own terms. The signature, the balance, and the reuse are checked later. */
export function readPayment(
  header: string,
  want: ReturnType<typeof termsFor>,
  dollar: Dollar,
): SignedPayment | null {
  try {
    if (header.length > LONGEST_HEADER) return null
    const { x402Version, accepted, payload } = JSON.parse(Buffer.from(header, 'base64').toString('utf8')),
      a = payload.authorization
    const same = (x: unknown, y: string) =>
      typeof x === 'string' && isAddress(x, { strict: false }) && x.toLowerCase() === y.toLowerCase()
    if (
      x402Version !== 2 ||
      accepted.scheme !== want.scheme ||
      accepted.network !== want.network ||
      accepted.amount !== want.amount
    )
      return null
    if (
      !same(accepted.asset, dollar.address) ||
      !same(a.to, want.payTo) ||
      !isAddress(a.from, { strict: false })
    )
      return null
    if (
      !isHex(a.nonce) ||
      a.nonce.length !== 66 ||
      !isHex(payload.signature) ||
      payload.signature.length !== 132
    )
      return null
    const paid = {
      dollar,
      from: getAddress(a.from),
      to: want.payTo,
      value: whole(a.value),
      validAfter: whole(a.validAfter),
      validBefore: whole(a.validBefore),
      nonce: a.nonce.toLowerCase() as Hex,
      signature: payload.signature as Hex,
    }
    return paid.value === BigInt(want.amount) ? paid : null
  } catch {
    return null
  }
}
