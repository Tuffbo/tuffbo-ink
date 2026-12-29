import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { formatUnits, type Address, type PublicClient } from 'viem'
import type { Dollar } from '../pay/dollars.ts'
import {
  encodeHeader as encode,
  keyOf,
  readPayment,
  termsFor,
  type Carrier,
  type Sent,
  type SignedPayment,
} from './carrier.ts'
import { openOrders } from './orders.ts'

/** Checks that programs pay for per request, with x402 version 2 (scheme "exact") in dollars on Ink. */

const NETWORK = 'eip155:57073',
  VALID_SECONDS = 300,
  LEFT_SECONDS = 60,
  CLOCK_SECONDS = 120,
  MOST_REMEMBERED = 2_000

export type Sale = {
  /** In millionths of a dollar. */
  price: bigint
  says: string
  /** The name of the one input in the link. */
  input: string
  /** Returns the cleaned input, or null when it can not be used. */
  read(text: string): string | null
  /** Null means that no answer was found. Then nothing is charged. */
  answer(input: string): Promise<object | null>
}
export type TillOptions = {
  client: PublicClient
  carrier: Carrier
  dollar: Dollar
  payTo: Address
  origin: string
  sales: Record<string, Sale>
  mostChecks?: number
}
export type Till = (
  req: IncomingMessage,
  res: ServerResponse,
  always?: Record<string, string>,
) => Promise<boolean>
type Waiting = Sent & { body: object }
type Outcome = { status: 200 | 402 | 503; body: object; headers?: Record<string, string>; waiting?: Waiting }

/** Answers requests below `/api`. Returns false when the request is for someone else. */
export function openTill({
  client,
  carrier,
  dollar,
  payTo,
  origin,
  sales,
  mostChecks = 4,
}: TillOptions): Till {
  const answered = openOrders<Outcome>({
    most: MOST_REMEMBERED,
    isPending: (outcome) => outcome.waiting !== undefined,
    onForget: carrier.forget,
  })
  let checks = 0

  const terms = ({ price }: Sale) => termsFor(dollar, payTo, price, VALID_SECONDS)
  const ask = (sale: Sale, url: string, error: string): Outcome => {
    const body = {
      x402Version: 2,
      error,
      resource: { url, description: sale.says, mimeType: 'application/json' },
      accepts: [terms(sale)],
    }
    return { status: 402, body, headers: { 'payment-required': encode(body) } }
  }

  /** Gives the answer only for a payment that the chain confirms. */
  const settle = async (sale: Sale, url: string, paid: SignedPayment, waiting: Waiting): Promise<Outcome> => {
    const { hash, body } = waiting,
      end = await carrier.confirm(paid, waiting)
    if (end === 'success')
      return {
        status: 200,
        body,
        headers: {
          'payment-response': encode({
            success: true,
            transaction: hash,
            network: NETWORK,
            payer: paid.from,
          }),
        },
      }
    if (end) return ask(sale, url, 'The payment failed.')
    return {
      status: 503,
      waiting,
      headers: { 'retry-after': '5' },
      body: {
        error: 'The payment is not confirmed yet. Send the same request again. It does not pay twice.',
        charged: 'unknown',
        transaction: hash,
      },
    }
  }
  /** The same request came again while its payment was not confirmed. */
  const resume = async (sale: Sale, url: string, paid: SignedPayment, waiting: Waiting): Promise<Outcome> => {
    const revived = await carrier.revive(paid, waiting)
    if (revived === 'over') return ask(sale, url, 'The time of this payment is over. It was not charged.')
    return settle(sale, url, paid, { ...revived, body: waiting.body })
  }

  /** Tries the payment without sending it, finds the answer, and takes the money only then. */
  const serve = async (sale: Sale, url: string, input: string, paid: SignedPayment): Promise<Outcome> => {
    const nothing = (error: string): Outcome => ({
      status: 503,
      body: { error, charged: false },
      headers: { 'retry-after': '20' },
    })
    // The check and the payment need time, so a payment that is almost over is refused at once.
    const now = BigInt(Math.floor(Date.now() / 1000))
    if (paid.validBefore < now + BigInt(LEFT_SECONDS)) return ask(sale, url, 'The payment is almost over.')
    if (paid.validBefore > now + BigInt(VALID_SECONDS + CLOCK_SECONDS))
      return ask(sale, url, 'The payment stays open for too long.')
    if (checks >= mostChecks) return nothing('Too many checks at the moment.')
    checks++
    try {
      const [can, state] = await Promise.all([carrier.canPay(), carrier.check(paid)])
      if (state === 'wrong-signature') return ask(sale, url, 'The signature does not belong to the payer.')
      if (can === null || state === null) return nothing('Ink did not answer.')
      if (state === 'has-code') return ask(sale, url, 'Wallets with code can not pay here.')
      if (!can) return nothing('Payments can not be taken at the moment.')
      if (state !== 'ready')
        return ask(sale, url, 'The payment would fail. It may be used already, or the balance is too low.')
      const body = await sale.answer(input).catch(() => null)
      if (!body) return nothing('No answer was found this time.')
      if ((await carrier.check(paid)) !== 'ready') return ask(sale, url, 'The payment would fail by now.')
      const sent = await carrier.send(paid).catch(() => undefined)
      if (sent === null) return ask(sale, url, 'The balance is promised to other payments.')
      return sent
        ? await settle(sale, url, paid, { ...sent, body })
        : nothing('The payment could not be taken.')
    } finally {
      checks--
    }
  }

  const list = {
    x402Version: 2,
    network: NETWORK,
    asset: dollar.address,
    sales: Object.entries(sales).map(([path, { price, says, input }]) => ({
      url: `${origin}${path}?${input}=`,
      price: `$${formatUnits(price, 6)}`,
      says,
    })),
  }

  return async (req, res, always = {}) => {
    const [path, query = ''] = req.url!.split('?') as [string, string?],
      sale = Object.hasOwn(sales, path) ? sales[path]! : undefined
    if (!sale && path !== '/api') return false
    const reply = (status: number, body: object, headers: Record<string, string> = {}) => {
      res
        .writeHead(status, {
          ...always,
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          ...headers,
        })
        .end(JSON.stringify(body))
      return true
    }
    if (req.method !== 'GET') return reply(405, { error: 'Only GET is possible.' }, { allow: 'GET' })
    if (!sale) return reply(200, list)

    const given = new URLSearchParams(query).getAll(sale.input),
      input = given.length === 1 ? sale.read(given[0]!) : null
    if (input === null)
      return reply(400, { error: `The link needs exactly one usable "${sale.input}".`, charged: false })
    const url = `${origin}${path}?${sale.input}=${encodeURIComponent(input)}`,
      header = req.headers['payment-signature']
    const finish = ({ status, body, headers }: Outcome) => reply(status, body, headers)
    if (header === undefined) return finish(ask(sale, url, 'Payment is required.'))
    const paid = typeof header === 'string' ? readPayment(header, terms(sale), dollar) : null
    if (!paid) return finish(ask(sale, url, 'The payment does not fit the terms.'))

    // The same request again gets the same answer, so that a lost connection does not cost twice.
    const order = createHash('sha256').update(`${url}\n${header}`).digest('hex')
    const result = await answered(keyOf(paid), order, (earlier) =>
      earlier
        ? earlier.then((o) => (o.waiting ? resume(sale, url, paid, o.waiting) : o))
        : serve(sale, url, input, paid),
    )
    if (!result) return finish(ask(sale, url, 'This payment belongs to another request.'))
    return finish(result)
  }
}
