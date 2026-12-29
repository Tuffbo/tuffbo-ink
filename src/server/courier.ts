import { createHash } from 'node:crypto'
import { formatUnits } from 'viem'
import { DECIMALS, DOLLARS, type Dollar } from '../pay/dollars.ts'
import { queryOf, readRequest, type PayRequest } from '../pay/link.ts'
import {
  encodeHeader,
  keyOf,
  readPayment,
  termsFor,
  type Carrier,
  type Sent,
  type SignedPayment,
} from './carrier.ts'
import type { Till } from './paid.ts'
import { visitorOf } from './visitor.ts'
import { openOrders } from './orders.ts'

/** Carries payments of people and programs to the person who asked for them. The money never passes through us. */

const VALID_SECONDS = 600,
  LEFT_SECONDS = 20,
  CLOCK_SECONDS = 120,
  MOST_REMEMBERED = 5_000,
  DAY_MS = 86_400_000
export type CourierOptions = {
  carrier: Carrier
  origin: string
  dollars?: readonly Dollar[]
  perMinute?: number
  /** For one visitor, and also for one payer. */ perDay?: number
  mostAtOnce?: number
  mostVisitors?: number
  /** Limits what all network fees of one day can cost, whoever asks. */ mostPerDay?: number
  trustProxy?: boolean
}
const USED = 'This payment was taken before. It is paid.'
/** One owner can have a whole IPv6 /48 with 65,536 networks. It gets a limit of its own, this many times the limit of one visitor. */
const NETWORK_TIMES = 5
const networkOf = (visitor: string): string | null =>
  visitor.includes(':') ? `${visitor.split(':').slice(0, 3).join(':')}/48` : null
type Outcome = { status: number; body: object; headers?: Record<string, string>; sent?: Sent }

export function openCourier({
  carrier,
  origin,
  dollars = DOLLARS,
  perMinute = 30,
  perDay = 200,
  mostAtOnce = 8,
  mostVisitors = 20_000,
  mostPerDay = 5_000,
  trustProxy = false,
}: CourierOptions): Till {
  const answered = openOrders<Outcome>({
    most: MOST_REMEMBERED,
    isPending: (outcome) => outcome.sent !== undefined,
    onForget: carrier.forget,
  })
  let visits = new Map<string, number>(),
    others = 0,
    minute = 0,
    busy = 0,
    carried = new Map<string, number>(),
    day = 0,
    today = 0

  const tooOften = (visitor: string): boolean => {
    const now = Math.floor(Date.now() / 60_000)
    if (now !== minute) [minute, visits, others] = [now, new Map(), 0]
    const over = (key: string, most: number): boolean => {
      // Everybody who does not fit into the full list shares one limit.
      if (visits.size >= mostVisitors && !visits.has(key)) return ++others > most
      const count = (visits.get(key) ?? 0) + 1
      visits.set(key, count)
      return count > most
    }
    const network = networkOf(visitor)
    if (network && over(network, perMinute * NETWORK_TIMES)) return true
    return over(visitor, perMinute)
  }
  /** Takes one place of the day. The answer gives it back, or is null when there is none left. */
  const takePlace = (visitor: string, payer: string): (() => void) | null => {
    const network = networkOf(visitor),
      keys = [visitor, payer, ...(network ? [network] : [])]
    const now = Math.floor(Date.now() / DAY_MS),
      add = (n: number) => {
        today += n
        for (const key of keys) carried.set(key, (carried.get(key) ?? 0) + n)
      }
    if (now !== day) [day, today, carried] = [now, 0, new Map()]
    if (
      today >= mostPerDay ||
      keys.some((key) => (carried.get(key) ?? 0) >= perDay * (key === network ? NETWORK_TIMES : 1))
    )
      return null
    add(1)
    return () => {
      if (now === day) add(-1)
    }
  }
  const terms = ({ dollar, to, amount }: PayRequest) => termsFor(dollar, to, amount, VALID_SECONDS)
  /** `charged` is false only when it is certain that nothing was or will be taken. */
  const ask = (request: PayRequest, error: string, more: object = { charged: false }): Outcome => {
    const body = {
      x402Version: 2,
      error,
      ...more,
      resource: {
        url: `${origin}/pay?${queryOf(request)}`,
        description: `Pays ${formatUnits(request.amount, DECIMALS)} ${request.dollar.symbol} to ${request.to}`,
        mimeType: 'application/json',
      },
      accepts: [terms(request)],
    }
    return { status: 402, body, headers: { 'payment-required': encodeHeader(body) } }
  }
  const notNow = (error: string): Outcome => ({
    status: 503,
    body: { error, charged: false },
    headers: { 'retry-after': '20' },
  })

  const settle = async (request: PayRequest, paid: SignedPayment, sent: Sent): Promise<Outcome> => {
    const end = await carrier.confirm(paid, sent),
      { hash } = sent
    if (end === 'success') {
      const body = {
        paid: true,
        transaction: hash,
        from: paid.from,
        to: request.to,
        amount: formatUnits(request.amount, DECIMALS),
        dollar: request.dollar.symbol,
      }
      return {
        status: 200,
        body,
        headers: {
          'payment-response': encodeHeader({
            success: true,
            transaction: hash,
            network: 'eip155:57073',
            payer: paid.from,
          }),
        },
      }
    }
    if (end) {
      const taken = await carrier.taken(paid)
      return taken
        ? ask(request, USED, { charged: true })
        : ask(request, 'The payment failed.', { charged: taken === null ? 'unknown' : false })
    }
    return {
      status: 503,
      sent,
      headers: { 'retry-after': '3' },
      body: {
        error: 'The payment is not confirmed yet. Send the same request again. It does not pay twice.',
        charged: 'unknown',
        transaction: hash,
      },
    }
  }
  const resume = async (request: PayRequest, paid: SignedPayment, sent: Sent): Promise<Outcome> => {
    const revived = await carrier.revive(paid, sent)
    return revived === 'over'
      ? ask(request, 'The time of this payment is over. It was not charged.')
      : settle(request, paid, revived)
  }
  const carry = async (request: PayRequest, paid: SignedPayment, visitor: string): Promise<Outcome> => {
    const now = BigInt(Math.floor(Date.now() / 1000))
    if (paid.validBefore < now + BigInt(LEFT_SECONDS)) return ask(request, 'The payment is almost over.')
    if (paid.validBefore > now + BigInt(VALID_SECONDS + CLOCK_SECONDS))
      return ask(request, 'The payment stays open for too long.')
    if (busy >= mostAtOnce) return notNow('Too many payments at the moment.')
    busy++
    try {
      const [can, state] = await Promise.all([carrier.canPay(), carrier.check(paid)])
      if (state === 'wrong-signature') return ask(request, 'The signature does not belong to the payer.')
      if (state === 'has-code')
        return ask(request, 'We can not carry payments of wallets with code.', {
          charged: false,
          reason: 'has-code',
        })
      if (state === 'used') return ask(request, USED, { charged: true })
      if (state === null) return notNow('Ink did not answer.')
      if (!can)
        return notNow(can === null ? 'Ink did not answer.' : 'Payments can not be carried at the moment.')
      if (state !== 'ready') return ask(request, 'The payment would fail. The balance may be too low.')
      const giveBack = takePlace(visitor, paid.from)
      if (!giveBack) return notNow('No more payments can be carried today.')
      const sent = await carrier.send(paid).catch(() => undefined)
      if (!sent) giveBack()
      if (sent === null) return ask(request, 'The balance is promised to other payments.')
      return sent ? await settle(request, paid, sent) : notNow('The payment could not be carried.')
    } finally {
      busy--
    }
  }

  return async (req, res, always = {}) => {
    const [path, query = ''] = req.url!.split('?') as [string, string?],
      header = req.headers['payment-signature']
    // A browser gets the page. Only a payment, or somebody who does not ask for a page, gets an answer from here.
    if (path !== '/pay' || (header === undefined && String(req.headers.accept ?? '').includes('text/html')))
      return false
    const finish = ({ status, body, headers = {} }: Omit<Outcome, 'sent'>) => {
      res
        .writeHead(status, {
          ...always,
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          vary: 'accept',
          ...headers,
        })
        .end(JSON.stringify(body))
      return true
    }
    if (req.method !== 'GET')
      return finish({ status: 405, body: { error: 'Only GET is possible.' }, headers: { allow: 'GET' } })
    const request = readRequest(new URLSearchParams(query), dollars)
    if (!request)
      return finish({
        status: 400,
        body: { error: 'This link is not complete, or it was changed.', charged: false },
      })
    if (header === undefined) return finish(ask(request, 'Payment is required.'))
    const visitor = visitorOf(req, trustProxy)
    if (tooOften(visitor))
      return finish({
        status: 429,
        body: { error: 'Too many payments from here. Wait a minute.', charged: false },
        headers: { 'retry-after': '60' },
      })
    const paid = typeof header === 'string' ? readPayment(header, terms(request), request.dollar) : null
    if (!paid) return finish(ask(request, 'The payment does not fit the link.'))

    // The same request again gets the same answer, so that a lost connection does not cost twice.
    const order = createHash('sha256')
      .update(header as string)
      .digest('hex')
    const result = await answered(keyOf(paid), order, (earlier) =>
      earlier
        ? earlier.then((o) => (o.sent ? resume(request, paid, o.sent) : o))
        : carry(request, paid, visitor),
    )
    if (!result) return finish(ask(request, 'This payment is on its way already.', { charged: 'unknown' }))
    return finish(result)
  }
}
