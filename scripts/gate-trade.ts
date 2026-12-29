// Tries trades on real Ink pools. Sends nothing to Ink: it simulates there, and trades on a local copy.
import { createPublicClient, createWalletClient, erc20Abi, http, parseEther, type Address } from 'viem'
import tokenFile from '../data/ink-tokens.json' with { type: 'json' }
import { inkClient, INK_NODES } from '../src/ink.ts'
import { findPool } from '../src/bite/pools.ts'
import type { Pool } from '../src/bite/trade.ts'
import { runTrade } from '../src/trade/run.ts'
import { lowest, tasteTrade } from '../src/trade/taste.ts'
import { startNode } from '../test/localNode.ts'

const amount = parseEther('0.002'),
  client = inkClient(),
  eth = (x: bigint) => (Number(x) / 1e18).toPrecision(5)
const jobs = tokenFile.tokens
    .filter((t) => !/^(WETH|USD|kBTC)/i.test(t.symbol))
    .slice(Number(process.argv[2] ?? 0), Number(process.argv[2] ?? 0) + 14),
  good: { symbol: string; pool: Pool }[] = [],
  end = Date.now() + 18_000
await Promise.all(
  [0, 1, 2, 3, 4].map(async () => {
    for (let t; Date.now() < end && (t = jobs.shift());) {
      const found = await findPool(client, t.address as Address).catch(() => ({ reason: 'network' }))
      if ('reason' in found) {
        console.log(`${t.symbol}: ${found.reason}`)
        continue
      }
      const taste = await tasteTrade(client, { pool: found.pool, side: 'buy', amount }).catch((e: Error) => ({
        refused: e.message.slice(0, 80),
      }))
      console.log(
        `${t.symbol} ${found.pool.kind}: ${'refused' in taste ? `refused, ${taste.refused}` : `pays ${eth(amount)}, back ${eth(taste.back!)}, loses ${taste.lossBps! / 100}%`}`,
      )
      if (!('refused' in taste) && taste.lossBps! < 4_000 && good.length < 4)
        good.push({ symbol: t.symbol, pool: found.pool })
    }
  }),
)

const port = 8600 + Math.floor(Math.random() * 300),
  url = `http://127.0.0.1:${port}`
const fork = startNode(['--port', String(port), '--fork-url', INK_NODES[0]!, '--no-storage-caching'])
try {
  const local = createPublicClient({
    transport: http(url, { retryCount: 0, timeout: 30_000 }),
    pollingInterval: 50,
  })
  for (let i = 0; i < 100; i++) {
    try {
      await local.getChainId()
      break
    } catch {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  const user = (await createWalletClient({ transport: http(url) }).getAddresses())[0]!
  // The known test accounts of Anvil are used on real networks too, and may have code there.
  await local.request({ method: 'anvil_setCode', params: [user, '0x'] } as never)
  const wallet = {
    request: async ({ method, params }: { method: string; params?: unknown }) =>
      method === 'eth_requestAccounts' ? [user] : local.request({ method, params } as never),
  }
  for (const { symbol, pool } of good) {
    const balance = () =>
      local.readContract({ address: pool.token, abi: erc20Abi, functionName: 'balanceOf', args: [user] })
    const taste = await tasteTrade(local, { pool, side: 'buy', owner: user, amount })
    if ('refused' in taste) {
      console.log(`copy, ${symbol} ${pool.kind}: ${taste.refused}`)
      continue
    }
    const bought = await runTrade(
      wallet,
      local,
      { pool, side: 'buy', owner: user, amount, minimum: lowest(taste.receive, 100) },
      { isOpen: async () => true },
    )
    // Some pools allow one trade per wallet in a block, and this copy makes blocks only on demand.
    await local.request({ method: 'anvil_mine', params: ['0x2'] } as never)
    const got = await balance(),
      sale = await tasteTrade(local, { pool, side: 'sell', owner: user, amount: got })
    const sold =
      'refused' in sale
        ? sale.refused
        : (
            await runTrade(
              wallet,
              local,
              { pool, side: 'sell', owner: user, amount: got, minimum: lowest(sale.receive, 100) },
              { isOpen: async () => true },
            )
          ).state
    console.log(
      `copy, ${symbol} ${pool.kind}: buy ${bought.state}, expected ${eth(taste.receive)}, got ${eth(got)}; sale ${sold}, brings ${'receive' in sale ? eth(sale.receive) : '-'} ETH, tokens left ${await balance()}`,
    )
  }
} finally {
  await fork.stop()
}
