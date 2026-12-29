import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startServer } from '../src/server/main.ts'
import { isTradingOpen } from '../src/trade/open.ts'

const base = join(import.meta.dirname, '..', '.scratch'),
  stops: (() => Promise<void>)[] = []
let dist: string
beforeAll(() => {
  mkdirSync(base, { recursive: true })
  dist = mkdtempSync(join(base, 'switch-test-'))
  writeFileSync(join(dist, 'index.html'), '<!doctype html>')
})
afterAll(async () => {
  await Promise.all(stops.map((stop) => stop()))
  rmSync(dist, { recursive: true })
})

async function serve(trading?: string) {
  const server = await startServer({ port: 0, dist, ...(trading !== undefined && { trading }) })
  stops.push(server.close)
  const at = `http://127.0.0.1:${server.port}`
  return {
    server,
    at,
    ask: () => isTradingOpen(((path: string, init?: RequestInit) => fetch(at + path, init)) as typeof fetch),
  }
}
const answer =
  (body: BodyInit | null, init?: ResponseInit): typeof fetch =>
  async () =>
    new Response(body, init)

test('trading is open only if the owner wrote exactly "on"', async () => {
  expect(await (await serve('on')).ask()).toBe(true)
  for (const value of [undefined, '', 'off', 'ON ', 'true', '1', 'onn'])
    expect(await (await serve(value)).ask()).toBe(false)
})
test('the answer is never kept by a browser or a cache', async () => {
  const res = await fetch(`${(await serve('on')).at}/trading`)
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(res.headers.get('content-security-policy')).toContain("default-src 'none'")
})
test('visitors can not change the switch', async () => {
  const { at, ask } = await serve('off')
  expect((await fetch(`${at}/trading`, { method: 'POST', body: '{"open":true}' })).status).toBe(405)
  await fetch(`${at}/trading?open=true`)
  expect(await ask()).toBe(false)
})
test('a server that is stopped also stops trading', async () => {
  const { server, ask } = await serve('on')
  await server.close()
  expect(await ask()).toBe(false)
})
test('anything but a clear yes means closed', async () => {
  for (const fake of [
    answer('<!doctype html>'),
    answer('{"open":"true"}'),
    answer('{"open":1}'),
    answer('null'),
    answer('{}'),
    answer('{"open":true}', { status: 500 }),
    (async () => {
      throw new TypeError('failed')
    }) as typeof fetch,
  ])
    expect(await isTradingOpen(fake)).toBe(false)
  expect(await isTradingOpen(answer('{"open":true}'))).toBe(true)
})
test('a server that does not answer in time means closed', async () => {
  const silent: typeof fetch = (_, init) =>
    new Promise((_, reject) => {
      init!.signal!.addEventListener('abort', () => reject(new Error('aborted')))
    })
  expect(await isTradingOpen(silent, 50)).toBe(false)
})
test('a trade asks every time instead of keeping the first answer', async () => {
  let asked = 0
  const changing: typeof fetch = async (_, init) => {
    expect(init!.cache).toBe('no-store')
    return Response.json({ open: asked++ === 0 })
  }
  expect([await isTradingOpen(changing), await isTradingOpen(changing)]).toEqual([true, false])
})
