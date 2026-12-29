import type { IncomingMessage } from 'node:http'

/** One visitor often owns a whole IPv6 /64 network, so its addresses count as one. Set `trustProxy` only behind a proxy that writes `X-Forwarded-For`. */
export function visitorOf(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = trustProxy
    ? String(req.headers['x-forwarded-for'] ?? '')
        .split(',')
        .at(-1)!
        .trim()
    : ''
  const ip = (forwarded || req.socket.remoteAddress || '').replace(/^::ffff:/i, '')
  if (!ip.includes(':')) return ip
  const [head = '', tail] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0')
  return [...left, ...zeros, ...right]
    .slice(0, 4)
    .map((part) => part.toLowerCase().replace(/^0+(?=.)/, ''))
    .join(':')
}
