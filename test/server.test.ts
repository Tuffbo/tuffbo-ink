import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { startServer } from '../src/server/main.ts'

const base = join(import.meta.dirname, '..', '.scratch')
let dist: string
let server: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  mkdirSync(base, { recursive: true })
  dist = mkdtempSync(join(base, 'dist-test-'))
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>x</title>')
  writeFileSync(join(dist, 'assets', 'mascot-abc123.webp'), 'x')
  writeFileSync(join(dist, 'assets', 'hash-abc123.wasm'), 'x'.repeat(5_000))
  writeFileSync(join(dist, 'assets', 'app-abc123.js'), `console.log(${JSON.stringify('x'.repeat(5000))})`)
  server = await startServer({
    port: 0,
    dist,
    shop: async (req, res, always) => {
      if (req.url !== '/api') return false
      res.writeHead(200, always).end('{}')
      return true
    },
    courier: async (req, res, always) => {
      if (req.headers.accept?.includes('text/html')) return false
      res.writeHead(402, always).end('terms')
      return true
    },
  })
})
afterAll(async () => {
  await server?.close()
  if (dist) rmSync(dist, { recursive: true })
})

const get = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${server.port}${path}`, init)
/** `fetch` cleans the path first, so this sends it as it is. */
const rawStatus = (path: string) =>
  new Promise<number>((resolve, reject) => {
    request({ port: server.port, host: '127.0.0.1', path }, (res) => {
      res.resume()
      resolve(res.statusCode!)
    })
      .on('error', reject)
      .end()
  })

test('every answer carries the security headers', async () => {
  for (const path of ['/', '/assets/app-abc123.js', '/missing']) {
    const { headers } = await get(path)
    const policy = headers.get('content-security-policy')!
    for (const rule of [
      "default-src 'none'",
      "script-src 'self' 'wasm-unsafe-eval';",
      "worker-src 'self' blob:;",
      "frame-ancestors 'none'",
      "form-action 'none'",
      "base-uri 'none'",
    ])
      expect(policy).toContain(rule)
    expect(policy).not.toMatch(/'unsafe-|data: *;.*script/)
    expect(headers.get('referrer-policy')).toBe('no-referrer')
    expect(headers.get('x-content-type-options')).toBe('nosniff')
    expect(headers.get('strict-transport-security')).toBe('max-age=31536000')
  }
})
test.each([
  '/../package.json',
  '/%2e%2e/package.json',
  '/..%5cpackage.json',
  '/assets/../../package.json',
  '/%00',
  '/%E0%A4%A',
  '//etc/passwd',
  '/assets',
  '/constructor',
])('%s is not found', async (path) => expect(await rawStatus(path)).toBe(404))
test.each(['/bite-first', '/bite-first/0xabc/100', '/docs', '/docs/token'])('%s is a page', async (path) => {
  const res = await get(path)
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toContain('text/html')
})
test.each(['/bite', '/docs/token/more', '/bite-first/..%2f..', '/constructor'])(
  '%s is no page',
  async (path) => expect(await rawStatus(path)).toBe(404),
)
test('hashed files are cached and the page is not', async () => {
  expect((await get('/assets/app-abc123.js')).headers.get('cache-control')).toBe(
    'public, max-age=31536000, immutable',
  )
  expect((await get('/')).headers.get('cache-control')).toBe('no-cache')
})
test('a picture has its type, because the browser is told not to guess', async () => {
  expect((await get('/assets/mascot-abc123.webp')).headers.get('content-type')).toBe('image/webp')
})
test('a wasm file has its type, because the browser compiles it slowly without', async () => {
  const { headers } = await get('/assets/hash-abc123.wasm', { headers: { 'accept-encoding': 'br' } })
  expect(headers.get('content-type')).toBe('application/wasm')
  expect(headers.get('content-encoding')).toBe('br')
})
test('the shop answers its own addresses, with the security headers, and nothing else', async () => {
  const res = await get('/api')
  expect(await res.text()).toBe('{}')
  expect(res.headers.get('content-security-policy')).toContain("default-src 'none'")
  expect((await get('/')).headers.get('content-type')).toContain('text/html')
})
test('a payment link opens the page for people and gives the terms to programs', async () => {
  const page = await get('/pay?to=x', { headers: { accept: 'text/html' } }),
    program = await get('/pay?to=x')
  expect([page.status, await page.text()]).toEqual([200, '<!doctype html><title>x</title>'])
  expect([program.status, await program.text()]).toEqual([402, 'terms'])
  for (const { headers } of [page, program])
    expect(headers.get('content-security-policy')).toContain("default-src 'none'")
  expect((await get('/payments', { headers: { accept: 'text/html' } })).status).toBe(404)
})
test('files have their type and are compressed', async () => {
  const res = await get('/assets/app-abc123.js', { headers: { 'accept-encoding': 'br' } })
  expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
  expect(res.headers.get('content-encoding')).toBe('br')
  expect(await res.text()).toContain('xxxx')
  expect(
    (await get('/assets/app-abc123.js', { headers: { 'accept-encoding': 'identity' } })).headers.get(
      'content-encoding',
    ),
  ).toBeNull()
})
test('only reading is possible', async () =>
  expect((await get('/', { method: 'POST', body: 'x' })).status).toBe(405))
test('requests are not logged', async () => {
  const write = vi.spyOn(process.stdout, 'write')
  const error = vi.spyOn(process.stderr, 'write')
  await get('/?address=0xabc')
  expect([write.mock.calls.length, error.mock.calls.length]).toEqual([0, 0])
  write.mockRestore()
  error.mockRestore()
})

test('the history of Railgun is the same for everybody, and missing data is an error', async () => {
  const folder = mkdtempSync(join(import.meta.dirname, '..', '.scratch', 'pool-test-'))
  let week: string | null = null
  const one = await startServer({
      port: 0,
      dist: folder,
      ghost: { file: (name) => (name === 'day' ? '{"tree":5}' : week) },
    }),
    at = `http://127.0.0.1:${one.port}`
  try {
    expect(await (await fetch(`${at}/ghost/day`)).json()).toEqual({ tree: 5 })
    expect((await fetch(`${at}/ghost/week`)).status).toBe(503)
    week = '{"tree":4}'
    const res = await fetch(`${at}/ghost/week`)
    expect([
      res.status,
      res.headers.get('content-encoding'),
      res.headers.get('cache-control'),
      await res.text(),
    ]).toEqual([200, 'gzip', 'no-store', week])
    expect(
      await (await fetch(`${at}/ghost/week`, { headers: { 'accept-encoding': 'identity' } })).text(),
    ).toBe(week)
  } finally {
    await one.close()
    rmSync(folder, { recursive: true })
  }
})
test('a program hears that a closed Pay Link took nothing', async () => {
  const closed = await startServer({ port: 0, dist })
  try {
    const answer = await fetch(`http://127.0.0.1:${closed.port}/pay?to=x`)
    expect([answer.status, await answer.json()]).toEqual([
      503,
      { error: 'Payments can not be carried at the moment.', charged: false },
    ])
  } finally {
    await closed.close()
  }
})

test('visitors are sent to a server only when it is ready', async () => {
  let ready = false
  const one = await startServer({ port: 0, dist, isReady: () => ready }),
    ask = async () => (await fetch(`http://127.0.0.1:${one.port}/healthz`)).status
  expect(await ask()).toBe(503)
  ready = true
  expect(await ask()).toBe(200)
  await one.close()
})
