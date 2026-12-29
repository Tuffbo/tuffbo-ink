import type { IncomingMessage, ServerResponse } from 'node:http'
import { getAddress, isAddress } from 'viem'
import { API_CHECKS_A_DAY } from '../ourToken.ts'
import type { Guard } from '../guard/guard.ts'
import type { Shortlist } from '../shortlist/list.ts'
import type { Siren } from '../siren/siren.ts'
import { readSubscription } from '../guard/push.ts'
import type { Sale, Till } from './paid.ts'
import { visitorOf } from './visitor.ts'

/** The signature of a smart wallet can be some thousand bytes long. */
const LONGEST = 16_000
const MOST_VISITORS = 20_000
const REFUSED = {
  unknown: [401, 'This key is not valid. Make a new one on the Night Watch page.'],
  'too-few': [403, 'The wallet of this key holds too few $TUFF.'],
  'used-up': [429, `This key had its ${API_CHECKS_A_DAY} checks for today.`],
} as const

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req as AsyncIterable<Buffer>) {
    if ((size += part.length) > LONGEST) return null
    parts.push(part)
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'))
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Answers `/guard` for the page, and `/api/token` for programs of holders. Returns false when the request is for someone else. */
export function openGuardDoor({
  guard,
  sale,
  shortlist,
  siren,
  trustProxy = false,
  perMinute = 30,
  mostChecks = 4,
}: {
  guard: Guard
  sale: Sale
  shortlist: Pick<Shortlist, 'view'>
  siren: Pick<Siren, 'view' | 'find'>
  trustProxy?: boolean
  perMinute?: number
  mostChecks?: number
}): Till {
  let minute = 0,
    visits = new Map<string, number>(),
    checks = 0
  const isTooOften = (visitor: string): boolean => {
    const now = Math.floor(Date.now() / 60_000)
    if (now !== minute) [minute, visits] = [now, new Map()]
    // Everybody who does not fit into the full list shares one limit.
    const key = visits.size >= MOST_VISITORS && !visits.has(visitor) ? '' : visitor
    const count = (visits.get(key) ?? 0) + 1
    visits.set(key, count)
    return count > perMinute
  }

  async function act(body: Record<string, unknown>): Promise<object> {
    const text = (name: string) => (typeof body[name] === 'string' ? body[name] : '')
    const key = text('key'),
      isOn = body['on'] === true
    switch (body['do']) {
      case 'connect':
        return guard.connect({
          address: text('address'),
          issued: Number(body['issued']),
          signature: text('signature'),
        })
      case 'pair':
        return guard.pair(key)
      case 'join':
        return guard.join(text('code'))
      case 'state':
        return guard.state(key)
      case 'push': {
        const push = readSubscription(body['push'])
        return push ? guard.setPush(key, push) : { problem: 'bad-request' }
      }
      case 'token':
        return guard.setToken(key, text('address'), isOn)
      case 'quiet':
        return guard.setQuiet(key, text('topic'), isOn)
      case 'pings':
        return guard.setPings(key, isOn)
      case 'sirens':
        return guard.setSirens(key, isOn)
      case 'shortlist':
        return shortlist.view(guard.isHolder(key))
      case 'wallet':
        return guard.setWallet(key, text('address'), isOn)
      case 'api-key':
        return guard.makeApiKey(key)
      case 'leave':
        return guard.leave(key)
      default:
        return { problem: 'bad-request' }
    }
  }

  return async (req, res: ServerResponse, always = {}) => {
    const url = new URL(req.url!, 'http://here')
    const say = (status: number, body: object, headers: Record<string, string> = {}): true => {
      res
        .writeHead(status, {
          ...always,
          'content-type': 'application/json',
          'cache-control': 'no-store',
          ...headers,
        })
        .end(req.method === 'HEAD' ? undefined : JSON.stringify(body))
      return true
    }
    const visitor = visitorOf(req, trustProxy)

    const apiKey = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]

    if (url.pathname === '/api/siren') {
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return say(405, { error: 'Use GET.' }, { allow: 'GET, HEAD' })
      if (isTooOften(visitor)) return say(429, { error: 'Too many requests.' }, { 'retry-after': '60' })
      return say(200, siren.view())
    }
    if (url.pathname === '/api/shortlist') {
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return say(405, { error: 'Use GET.' }, { allow: 'GET, HEAD' })
      if (isTooOften(visitor)) return say(429, { error: 'Too many requests.' }, { 'retry-after': '60' })
      const allowed = apiKey ? await guard.checkApiKey(apiKey) : 'no-key'
      if (allowed === 'unknown' || allowed === 'too-few')
        return say(REFUSED[allowed][0], { error: REFUSED[allowed][1] })
      return say(200, shortlist.view(allowed === 'ok'))
    }
    if (url.pathname === '/api/token') {
      if (!apiKey) return false
      if (req.method !== 'GET') return say(405, { error: 'Use GET.' }, { allow: 'GET' })
      if (isTooOften(visitor)) return say(429, { error: 'Too many requests.' }, { 'retry-after': '60' })
      const input = sale.read(url.searchParams.get(sale.input) ?? '')
      if (!input) return say(400, { error: `Add a token address as "${sale.input}".` })
      if (checks >= mostChecks)
        return say(503, { error: 'Busy. Try again in a moment.' }, { 'retry-after': '20' })
      checks++
      try {
        const allowed = await guard.useApiKey(apiKey)
        if (allowed !== 'ok') return say(REFUSED[allowed][0], { error: REFUSED[allowed][1] })
        const answer = await sale.answer(input).catch(() => null)
        const robbed = isAddress(input) ? siren.find(getAddress(input)) : undefined
        // A proven theft counts more than any test, also when the test could not be finished.
        if (robbed) return say(200, { ...answer, verdict: 'danger', siren: robbed })
        return answer ? say(200, answer) : say(503, { error: 'This token could not be checked right now.' })
      } finally {
        checks--
      }
    }

    if (url.pathname !== '/guard') return false
    if (req.method === 'GET' || req.method === 'HEAD')
      return say(200, { open: true, publicKey: guard.publicKey })
    if (req.method !== 'POST') return say(405, { error: 'Use POST.' }, { allow: 'GET, HEAD, POST' })
    // Another website can not send this type without asking first, and we never allow it.
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? ''))
      return say(415, { problem: 'bad-request' })
    if (isTooOften(visitor)) return say(429, { problem: 'no-answer' }, { 'retry-after': '60' })
    const body = await readJson(req)
    if (!body) return say(400, { problem: 'bad-request' })
    const answer = await act(body).catch(() => null)
    return answer ? say(200, answer) : say(503, { problem: 'no-answer' }, { 'retry-after': '3' })
  }
}
