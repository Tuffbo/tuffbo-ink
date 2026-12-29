import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, sep } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { keepRailgun, type GhostFiles } from './railgunKeeper.ts'
import type { Till } from './paid.ts'
import { guardFrom } from './guardFrom.ts'
import { servicesFrom } from './shop.ts'
import { isPage } from '../pages.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
}
/** Everything the page talks to, besides this server. */
const HOSTS = [
  'https://rpc-gel.inkonchain.com',
  'https://rpc-qnd.inkonchain.com',
  'https://api.dexscreener.com',
  'https://ethereum-rpc.publicnode.com',
  'https://rpc.mevblocker.io',
  'https://ppoi.fdi.network',
  'https://rail-squid.squids.live',
  'https://ipfs-lb.com',
  'https://cloudflare-dns.com',
  'https://dns.google',
  'wss://*.rootedinprivacy.com:8000',
]

function securityHeaders(): Record<string, string> {
  return {
    'content-security-policy': [
      "default-src 'none'",
      "script-src 'self' 'wasm-unsafe-eval'",
      // The proof of Ghost Trade is made in workers that its library starts from a blob.
      "worker-src 'self' blob:",
      "style-src 'self'",
      "font-src 'self'",
      "img-src 'self' blob: data:",
      `connect-src 'self' ${HOSTS.join(' ')}`,
      "manifest-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'strict-transport-security': 'max-age=31536000',
    'cross-origin-opener-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  }
}

type File = { body: Buffer; small?: Buffer; headers: Record<string, string> }

/** Reads every file once. Requests only look into this list, so no path can lead out of the folder. */
function readFiles(dist: string): Map<string, File> {
  const files = new Map<string, File>()
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const full = join(entry.parentPath, entry.name)
    const name = full.slice(join(dist, sep).length).replaceAll(sep, '/')
    const body = readFileSync(full)
    const type = TYPES[extname(name)] ?? 'application/octet-stream'
    const small = /^(text|application\/(json|wasm)|image\/svg)/.test(type)
      ? brotliCompressSync(body)
      : undefined
    const cache = name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    files.set(name === 'index.html' ? '/' : `/${name}`, {
      body,
      ...(small && { small }),
      headers: { 'content-type': type, 'cache-control': cache, vary: 'accept-encoding' },
    })
  }
  return files
}

/** `trading` is the emergency switch. Trading is off unless it is exactly "on". No request can change it. */
type ServerOptions = {
  port: number
  host?: string
  dist: string
  trading?: string
  ghost?: GhostFiles
  /** Sells checks to programs. */ shop?: Till
  /** Carries payments of others. */ courier?: Till
  /** Night Watch, and the checks for programs of holders. */ guard?: Till
  /** False while this server is not ready for visitors. */ isReady?: () => boolean
}

/** Serves the page. Writes no log. Only Night Watch keeps something on the disk. */
export async function startServer({
  port,
  host = '127.0.0.1',
  dist,
  trading,
  ghost,
  shop,
  courier,
  guard,
  isReady = () => true,
}: ServerOptions): Promise<{ port: number; close(graceMs?: number): Promise<void> }> {
  const files = readFiles(dist)
  const always = securityHeaders()
  const tradingAnswer = JSON.stringify({ open: trading === 'on' })
  // Many visitors ask for the same text, so it is compressed once.
  const done = new Map<string, Buffer>()
  const packed = (text: string): Buffer => {
    let body = done.get(text)
    if (!body) {
      if (done.size >= 4) done.clear()
      done.set(text, (body = gzipSync(text)))
    }
    return body
  }
  const closed: Till = async (_req, res, headers = {}) => {
    res
      .writeHead(503, { ...headers, 'content-type': 'application/json', 'cache-control': 'no-store' })
      .end('{"open":false,"problem":"no-answer"}')
    return true
  }
  const server = createServer((req, res) => {
    const isApi = /^\/api(?:[/?]|$)/.test(req.url!)
    const isForHolders =
      /^\/(?:guard|api\/shortlist|api\/siren)(?:\?|$)/.test(req.url!) || (isApi && req.headers.authorization)
    const service = isForHolders
      ? (guard ?? closed)
      : isApi
        ? shop
        : /^\/pay(?:\?|$)/.test(req.url!)
          ? courier
          : undefined
    if (service) {
      return void service(req, res, always).then(
        (done) => {
          if (!done) page()
        },
        () => {
          if (res.headersSent) res.end()
          else res.writeHead(500, always).end()
        },
      )
    }
    page()

    function page() {
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return void res.writeHead(405, { ...always, allow: 'GET, HEAD' }).end()
      const path = req.url!.split('?')[0]!
      if (path === '/healthz')
        return void res.writeHead(isReady() ? 200 : 503, { ...always, 'cache-control': 'no-store' }).end()
      if (path === '/trading') {
        res.writeHead(200, { ...always, 'content-type': 'application/json', 'cache-control': 'no-store' })
        return void res.end(req.method === 'HEAD' ? undefined : tradingAnswer)
      }
      if (path === '/ghost/day' || path === '/ghost/week') {
        const text = ghost?.file(path === '/ghost/day' ? 'day' : 'week') ?? null,
          small = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))
        res.writeHead(text === null ? 503 : 200, {
          ...always,
          'content-type': 'application/json',
          'cache-control': 'no-store',
          vary: 'accept-encoding',
          ...(small && { 'content-encoding': 'gzip' }),
        })
        return void res.end(req.method === 'HEAD' ? undefined : small ? packed(text ?? '{}') : (text ?? '{}'))
      }
      // Without this a program could not tell whether a payment that it sent to a closed service was taken.
      if (path === '/pay' && !String(req.headers.accept ?? '').includes('text/html'))
        return void res
          .writeHead(503, {
            ...always,
            'content-type': 'application/json',
            'cache-control': 'no-store',
            vary: 'accept',
          })
          .end(
            req.method === 'HEAD'
              ? undefined
              : JSON.stringify({ error: 'Payments can not be carried at the moment.', charged: false }),
          )
      // Every page is the same file. It reads its address itself.
      const file = files.get(isPage(path) ? '/' : path)
      if (!file)
        return void res
          .writeHead(404, { ...always, 'content-type': 'text/plain; charset=utf-8' })
          .end('Not found')
      const compressed = file.small && /\bbr\b/.test(String(req.headers['accept-encoding'] ?? ''))
      const body = compressed ? file.small! : file.body
      res.writeHead(200, {
        ...always,
        ...file.headers,
        'content-length': body.length,
        ...(compressed && { 'content-encoding': 'br' }),
      })
      res.end(req.method === 'HEAD' ? undefined : body)
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(port, host, resolve)
  })
  return {
    port: (server.address() as AddressInfo).port,
    /** Answers that are on their way get this much time. */
    close: (graceMs = 0) =>
      new Promise((resolve) => {
        server.close(() => resolve())
        if (graceMs === 0) return void server.closeAllConnections()
        server.closeIdleConnections()
        setTimeout(() => server.closeAllConnections(), graceMs).unref()
      }),
  }
}

/** Without the history only Ghost Trade is closed, so an update does not wait for it forever. */
const LONGEST_WARM_UP_MS = 8 * 60_000
/** Once ready, a server stays ready, also after it handed Night Watch over. */
let hadDuty = false
const wasOn = (duty: { isOn(): boolean }): boolean => (hadDuty ||= duty.isOn())

if (import.meta.main) {
  const {
    PORT = '8787',
    HOST,
    ORIGIN,
    TRUST_PROXY,
    TRADING,
    PAY_KEY,
    PAY_TO,
    PUSH_KEY,
    GUARD_FOLDER,
  } = process.env
  const services = servicesFrom({ PAY_KEY, PAY_TO }, ORIGIN, TRUST_PROXY === '1')
  const watch = guardFrom({ PUSH_KEY, GUARD_FOLDER }, ORIGIN, TRUST_PROXY === '1'),
    ghost = keepRailgun()
  const { port, close } = await startServer({
    port: Number(PORT),
    ghost,
    isReady: () => !watch || watch.duty.isAlone || wasOn(watch.duty),
    dist: join(import.meta.dirname, '../../dist'),
    ...(HOST && { host: HOST }),
    ...(TRADING && { trading: TRADING }),
    ...services,
    ...(watch && { guard: watch.door }),
  })
  if (watch && !watch.duty.isAlone) {
    // Another server is still working, so there is time to get everything ready before visitors come here.
    const start = Date.now()
    const timer = setInterval(() => {
      if (!ghost.file('week') && Date.now() - start < LONGEST_WARM_UP_MS) return
      clearInterval(timer)
      watch.duty.ask()
    }, 1_000)
  }
  process.once('SIGTERM', () => {
    void Promise.allSettled([watch?.duty.close(), close(20_000)]).then(() => process.exit(0))
  })
  console.log(
    `Listening on port ${port}. Trading is ${TRADING === 'on' ? 'on' : 'off'}. Pay Link is ${services.courier ? 'open' : 'closed'}. The paid checks are ${services.shop ? 'open' : 'closed'}. Night Watch is ${watch ? 'open' : 'closed'}.`,
  )
}
