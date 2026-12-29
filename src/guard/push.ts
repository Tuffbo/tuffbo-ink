import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign,
  type KeyObject,
} from 'node:crypto'

/** What a browser gives us so that we can reach it. */
export type Subscription = { endpoint: string; p256dh: string; auth: string }
export type Notice = { text: string; path: string }
export type Pusher = {
  /** The browser needs it to subscribe. */
  publicKey: string
  /** "gone" means that this browser does not want messages any more. */
  send(to: Subscription, notice: Notice): Promise<'sent' | 'gone' | 'failed'>
}

const CURVE = 'prime256v1'
const RECORD = 4096
const HALF_DAY = 12 * 60 * 60
/** The browser tells us where to send, so without this list anybody could make our server call any address. */
const SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^([\w-]+\.)*push\.services\.mozilla\.com$/,
  /^([\w-]+\.)*push\.apple\.com$/,
  /^([\w-]+\.)*notify\.windows\.com$/,
]
const text = (value: string) => Buffer.from(value, 'utf8')
const bytes = (value: string) => Buffer.from(value, 'base64url')
const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest()

export function readSubscription(given: unknown): Subscription | null {
  const { endpoint, keys } = (given ?? {}) as {
    endpoint?: unknown
    keys?: { p256dh?: unknown; auth?: unknown }
  }
  if (typeof endpoint !== 'string' || typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string')
    return null
  const url = URL.parse(endpoint)
  if (!url || url.protocol !== 'https:' || url.port || endpoint.length > 1_000) return null
  if (!SERVICES.some((service) => service.test(url.hostname))) return null
  if (bytes(keys.p256dh).length !== 65 || bytes(keys.auth).length !== 16) return null
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth }
}

/** Encrypts for one browser (RFC 8291), so the service that carries the message can not read it. */
export function encrypt(
  message: Buffer,
  { p256dh, auth }: Pick<Subscription, 'p256dh' | 'auth'>,
  /** Only a test gives these two. Every message needs new ones. */
  { salt = randomBytes(16), secret }: { salt?: Buffer; secret?: Buffer } = {},
): Buffer {
  const mine = createECDH(CURVE)
  if (secret) mine.setPrivateKey(secret)
  else mine.generateKeys()
  const theirs = bytes(p256dh),
    me = mine.getPublicKey()
  const shared = hmac(bytes(auth), mine.computeSecret(theirs))
  const input = hmac(shared, Buffer.concat([text('WebPush: info\0'), theirs, me, Buffer.from([1])]))
  const base = hmac(salt, input)
  const key = hmac(base, text('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16)
  const nonce = hmac(base, text('Content-Encoding: nonce\0\x01')).subarray(0, 12)
  const cipher = createCipheriv('aes-128-gcm', key, nonce)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(RECORD)
  return Buffer.concat([
    salt,
    size,
    Buffer.from([me.length]),
    me,
    cipher.update(Buffer.concat([message, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ])
}

/** Sends messages to browsers. `secret` proves to the services that they always come from us (RFC 8292). */
export function openPusher(secret: string, contact: string, fetchFn: typeof fetch = fetch): Pusher {
  if (bytes(secret).length !== 32) throw new Error('PUSH_KEY must be 32 bytes in base64url.')
  const pair = createECDH(CURVE)
  pair.setPrivateKey(bytes(secret))
  const point = pair.getPublicKey(),
    publicKey = point.toString('base64url')
  const signer: KeyObject = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: secret,
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    },
  })
  const pass = (audience: string): string => {
    const part = (value: object) => text(JSON.stringify(value)).toString('base64url')
    const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + HALF_DAY,
      sub: contact,
    })}`
    const signature = sign('sha256', text(claim), { key: signer, dsaEncoding: 'ieee-p1363' })
    return `${claim}.${signature.toString('base64url')}`
  }
  return {
    publicKey,
    async send(to, notice) {
      try {
        const res = await fetchFn(to.endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: {
            authorization: `vapid t=${pass(new URL(to.endpoint).origin)}, k=${publicKey}`,
            'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream',
            ttl: String(24 * 60 * 60),
            urgency: 'high',
          },
          body: new Uint8Array(encrypt(text(JSON.stringify(notice)), to)),
          signal: AbortSignal.timeout(15_000),
        })
        return res.ok ? 'sent' : res.status === 404 || res.status === 410 ? 'gone' : 'failed'
      } catch {
        return 'failed'
      }
    },
  }
}
