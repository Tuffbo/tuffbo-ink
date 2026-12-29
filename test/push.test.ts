import { createDecipheriv, createECDH, createHmac, createPublicKey, verify } from 'node:crypto'
import { encrypt, openPusher, readSubscription } from '../src/guard/push.ts'

const b = (text: string) => Buffer.from(text, 'base64url')
// Appendix A of RFC 8291.
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  secret: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  sent: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}
const subscription = (endpoint = 'https://fcm.googleapis.com/fcm/send/abc') => ({
  endpoint,
  keys: { p256dh: RFC.p256dh, auth: RFC.auth },
})

test('a message is encrypted exactly like the example of the standard', () => {
  const sent = encrypt(Buffer.from(RFC.text), RFC, { salt: b(RFC.salt), secret: b(RFC.secret) })
  expect(sent.toString('base64url')).toBe(RFC.sent)
})

test('the browser can read a message, and every message looks different', async () => {
  const browser = createECDH('prime256v1')
  browser.generateKeys()
  const to = { p256dh: browser.getPublicKey('base64url'), auth: b(RFC.auth).toString('base64url') }
  const bodies: Buffer[] = []
  const fetchFn = (async (_url: string, init: RequestInit) => {
    bodies.push(Buffer.from(init.body as Uint8Array))
    return new Response(null, { status: 201 })
  }) as unknown as typeof fetch
  const pusher = openPusher(RFC.secret, 'https://tuffbo.com', fetchFn)
  const notice = { text: 'Your token can’t be sold any more.', path: '/night-watch' }
  for (let i = 0; i < 2; i++)
    expect(await pusher.send({ endpoint: 'https://fcm.googleapis.com/x', ...to }, notice)).toBe('sent')
  expect(bodies[0]!.equals(bodies[1]!)).toBe(false)
  const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest()
  const body = bodies[0]!,
    salt = body.subarray(0, 16),
    from = body.subarray(21, 86),
    sealed = body.subarray(86)
  const input = hmac(
    hmac(b(to.auth), browser.computeSecret(from)),
    Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), from, Buffer.from([1])]),
  )
  const base = hmac(salt, input)
  const open = createDecipheriv(
    'aes-128-gcm',
    hmac(base, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16),
    hmac(base, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12),
  )
  open.setAuthTag(sealed.subarray(-16))
  const plain = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()])
  expect(plain.at(-1)).toBe(2)
  expect(JSON.parse(plain.subarray(0, -1).toString('utf8'))).toEqual(notice)
})

test('our signature is for the service that gets the message, and it is valid', async () => {
  let pass = ''
  const pusher = openPusher(RFC.secret, 'https://tuffbo.com', (async (_url: string, init: RequestInit) => {
    pass = (init.headers as Record<string, string>)['authorization']!
    return new Response(null, { status: 201 })
  }) as unknown as typeof fetch)
  await pusher.send(
    { endpoint: 'https://web.push.apple.com/x', p256dh: RFC.p256dh, auth: RFC.auth },
    { text: 'a', path: '/' },
  )
  const [, head, claim, signature, key] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(pass)!
  expect(key).toBe(pusher.publicKey)
  const point = b(key!)
  const publicKey = createPublicKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    },
  })
  expect(
    verify(
      'sha256',
      Buffer.from(`${head}.${claim}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      b(signature!),
    ),
  ).toBe(true)
  const said = JSON.parse(b(claim!).toString('utf8'))
  expect(said).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://tuffbo.com' })
  // Services refuse a pass that is good for more than a day.
  expect(said.exp * 1000 - Date.now()).toBeLessThan(24 * 3_600_000)
})

test('a browser that left is told apart from a service that is down', async () => {
  const answers = [410, 404, 500]
  const pusher = openPusher(RFC.secret, 'https://tuffbo.com', (async () => {
    const status = answers.shift()
    if (!status) throw new Error('offline')
    return new Response(null, { status })
  }) as unknown as typeof fetch)
  const to = { endpoint: 'https://fcm.googleapis.com/x', p256dh: RFC.p256dh, auth: RFC.auth }
  const got = []
  for (let i = 0; i < 4; i++) got.push(await pusher.send(to, { text: 'a', path: '/' }))
  expect(got).toEqual(['gone', 'gone', 'failed', 'failed'])
})

test('our server calls only the known services of browsers', () => {
  for (const good of [
    'https://fcm.googleapis.com/fcm/send/a',
    'https://updates.push.services.mozilla.com/wpush/v2/a',
    'https://web.push.apple.com/a',
    'https://wns2-par02p.notify.windows.com/w/?token=a',
  ])
    expect(readSubscription(subscription(good))).not.toBeNull()
  for (const bad of [
    'http://fcm.googleapis.com/a',
    'https://fcm.googleapis.com:8443/a',
    'https://127.0.0.1/a',
    'https://evil.com/fcm.googleapis.com',
    'https://fcm.googleapis.com.evil.com/a',
    'https://fcm.googleapis.com@evil.com/a',
    'https://evilpush.apple.com/a',
    'not a link',
  ])
    expect(readSubscription(subscription(bad))).toBeNull()
  expect(readSubscription({ ...subscription(), keys: { p256dh: 'short', auth: RFC.auth } })).toBeNull()
  expect(readSubscription(null)).toBeNull()
})
