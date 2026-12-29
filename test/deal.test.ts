import { erc20Abi, parseEther, type Address } from 'viem'
import { PERMIT2, permit2Abi } from '../src/wallet/approvals.ts'
import { planTrade, ROUTER, WETH } from '../src/trade/plan.ts'
import { buyLock, lowest, tasteTrade } from '../src/trade/taste.ts'
import { runTrade } from '../src/trade/run.ts'
import { lateNode } from './lateNode.ts'
import { startMarket, type Market } from './uniswap.ts'

let m: Market
beforeAll(async () => {
  m = await startMarket()
})
afterAll(async () => {
  await m?.stop()
})
const ONE = parseEther('0.1')
const balance = (token: Address, who = m.user) =>
  m.client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [who] })
const open = async () => true

async function buy(name: string, amount = ONE) {
  const pool = await m.list(name),
    taste = await tasteTrade(m.client, { pool, side: 'buy', owner: m.user, amount })
  if ('refused' in taste) throw new Error(taste.refused)
  return {
    pool,
    taste,
    trade: { pool, side: 'buy' as const, owner: m.user, amount, minimum: lowest(taste.receive, 100) },
  }
}

test('the taste of a purchase is what the real trade gives', async () => {
  const { pool, taste, trade } = await buy('NormalToken')
  const asked: string[] = []
  expect((await runTrade(m.wallet(m.user, asked), m.client, trade, { isOpen: open })).state).toBe('done')
  expect(await balance(pool.token)).toBe(taste.receive)
  expect(taste.lossBps).toBeGreaterThan(50)
  expect(taste.lossBps).toBeLessThan(80)
  expect(asked.filter((a) => a === 'eth_sendTransaction')).toHaveLength(1)
})
test('a sale leaves no approval behind and pays in ETH', async () => {
  const { pool, trade } = await buy('NormalToken')
  await runTrade(m.wallet(m.user), m.client, trade, { isOpen: open })
  const amount = (await balance(pool.token)) / 2n
  const taste = await tasteTrade(m.client, { pool, side: 'sell', owner: m.user, amount })
  if ('refused' in taste) throw new Error(taste.refused)
  const before = await m.client.getBalance({ address: m.user }),
    steps: string[] = []
  const done = await runTrade(
    m.wallet(m.user),
    m.client,
    { pool, side: 'sell', owner: m.user, amount, minimum: lowest(taste.receive, 100) },
    { isOpen: open, onStep: (s) => steps.push(s) },
  )
  expect(done.state).toBe('done')
  expect(steps).toEqual(['approve-token', 'approve-router', 'swap'])
  const gained = (await m.client.getBalance({ address: m.user })) - before
  expect(gained).toBeGreaterThan(taste.receive - parseEther('0.002'))
  expect(gained).toBeLessThanOrEqual(taste.receive)
  expect(
    await m.client.readContract({
      address: pool.token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [m.user, PERMIT2],
    }),
  ).toBe(0n)
  expect(
    (
      await m.client.readContract({
        address: PERMIT2,
        abi: permit2Abi,
        functionName: 'allowance',
        args: [m.user, pool.token, ROUTER],
      })
    )[0],
  ).toBe(0n)
})
test('a tax shows in the taste', async () => {
  const { taste } = await buy('Tax5Token')
  expect(taste.lossBps).toBeGreaterThan(1_000)
  expect(taste.lossBps).toBeLessThan(1_100)
})
test('a trap can be bought, but the taste shows that the money does not come back', async () => {
  expect((await buy('ListedSellersToken')).taste.lossBps).toBeGreaterThan(9_900)
  expect((await buy('NoSellToken')).taste).toMatchObject({ lossBps: 10_000, back: 0n })
})
test('a preview needs no wallet', async () => {
  const pool = await m.list('NormalToken')
  const [preview, own] = await Promise.all([
    tasteTrade(m.client, { pool, side: 'buy', amount: ONE }),
    tasteTrade(m.client, { pool, side: 'buy', amount: ONE, owner: m.user }),
  ])
  expect(preview).toEqual(own)
})
test('too little money is said before anything is signed', async () => {
  const pool = await m.list('NormalToken'),
    poor = '0x9999999999999999999999999999999999999999'
  expect(await tasteTrade(m.client, { pool, side: 'buy', owner: poor, amount: ONE })).toEqual({
    refused: 'not enough ETH',
  })
  expect(await tasteTrade(m.client, { pool, side: 'sell', owner: poor, amount: ONE })).toEqual({
    refused: 'not enough tokens',
  })
  expect(await tasteTrade(m.client, { pool, side: 'buy', owner: m.user, amount: 0n })).toEqual({
    refused: 'enter an amount',
  })
})
test('a pool that needs another currency is not offered', async () => {
  const pool = {
    ...(await m.list('NormalToken')),
    quote: '0x8888888888888888888888888888888888888888' as Address,
  }
  expect(await tasteTrade(m.client, { pool, side: 'buy', amount: ONE })).toEqual({
    refused: 'this pool does not trade against ETH',
  })
})
test('a price that moved too far stops the trade before the wallet opens', async () => {
  const { pool, trade } = await buy('NormalToken')
  const big = await tasteTrade(m.client, { pool, side: 'buy', owner: m.other, amount: parseEther('2') })
  if ('refused' in big) throw new Error(big.refused)
  await runTrade(
    m.wallet(m.other),
    m.client,
    { pool, side: 'buy', owner: m.other, amount: parseEther('2'), minimum: 1n },
    { isOpen: open },
  )
  const asked: string[] = []
  expect((await runTrade(m.wallet(m.user, asked), m.client, trade, { isOpen: open })).state).toBe(
    'price-moved',
  )
  expect(asked).not.toContain('eth_sendTransaction')
})
test('the chain itself refuses if a tax takes more than the user agreed to', async () => {
  const { pool, trade } = await buy('RaisableTaxToken')
  const swap = (
    await planTrade({ ...trade, held: 0n, deadline: BigInt(Math.floor(Date.now() / 1000) + 600) })
  ).at(-1)!
  const attempt = () => m.client.call({ account: m.user, to: swap.to, data: swap.data, value: swap.value })
  await attempt()
  await m.chain.send(pool.token, 'RaisableTaxToken', 'setTax', [30n])
  await expect(attempt()).rejects.toThrow()
})
test('an old transaction is worthless', async () => {
  const { trade } = await buy('NormalToken')
  const swap = planTrade({ ...trade, held: 0n, deadline: 1n }).at(-1)!
  await expect(
    m.client.call({ account: m.user, to: swap.to, data: swap.data, value: swap.value }),
  ).rejects.toThrow()
})
test('the emergency switch stops everything, also when it can not be read', async () => {
  const { trade } = await buy('NormalToken'),
    asked: string[] = []
  expect(
    (await runTrade(m.wallet(m.user, asked), m.client, trade, { isOpen: async () => false })).state,
  ).toBe('switched-off')
  expect(
    (
      await runTrade(m.wallet(m.user, asked), m.client, trade, {
        isOpen: async () => {
          throw new Error('down')
        },
      })
    ).state,
  ).toBe('switched-off')
  expect(asked).toEqual([])
})
test('a trade without a minimum result is not sent', async () => {
  const { trade } = await buy('NormalToken'),
    asked: string[] = []
  expect(
    (await runTrade(m.wallet(m.user, asked), m.client, { ...trade, minimum: 0n }, { isOpen: open })).state,
  ).toBe('failed')
  expect(asked).toEqual([])
})
test('a refusal in the wallet and another account are told apart', async () => {
  const { trade } = await buy('NormalToken'),
    real = m.wallet(m.user)
  const refuses = {
    request: async (a: { method: string }) => {
      if (a.method === 'eth_sendTransaction') throw Object.assign(new Error('no'), { code: 4001 })
      return real.request(a)
    },
  }
  expect((await runTrade(refuses, m.client, trade, { isOpen: open })).state).toBe('refused')
  expect((await runTrade(m.wallet(m.other), m.client, trade, { isOpen: open })).state).toBe('wrong-wallet')
})
test('an unanswered transaction is never sent twice and keeps its number', async () => {
  const { trade } = await buy('NormalToken'),
    real = m.wallet(m.user),
    hash = `0x${'ab'.repeat(32)}`
  let sent = 0
  const silent = {
    request: async (a: { method: string }) => {
      if (a.method === 'eth_sendTransaction') {
        sent++
        return hash
      }
      return real.request(a)
    },
  }
  expect(await runTrade(silent, m.client, trade, { isOpen: open, waitMs: 300 })).toEqual({
    state: 'unknown',
    hash,
  })
  expect(sent).toBe(1)
})
test('a pool of another exchange is refused, because the router would use a different pool', async () => {
  const pool = await m.list('NormalToken'),
    elsewhere = await m.list('NormalToken')
  expect(
    await tasteTrade(m.client, { pool: { ...pool, address: elsewhere.address }, side: 'buy', amount: ONE }),
  ).toEqual({ refused: 'this pool is not on Uniswap' })
  expect(
    await tasteTrade(m.client, {
      ...{ side: 'buy', amount: ONE },
      pool: {
        kind: 'v3',
        token: pool.token,
        quote: pool.quote,
        quoteReserve: 1n,
        address: pool.address,
        fee: 3000,
      },
    }),
  ).toEqual({ refused: 'this pool is not on Uniswap' })
})
test('a purchase is locked unless every check passed and most of the money comes back', () => {
  const fine = { receive: 10n, back: 95n, lossBps: 500 }
  expect(buyLock('no-danger-found', fine)).toBeNull()
  expect(buyLock('danger', fine)).toBe('danger was found')
  expect(buyLock('cannot-check', fine)).toBe('this token can not be checked')
  expect(buyLock('no-danger-found', { ...fine, lossBps: 4_001 })).toBe('selling back loses more than 40%')
  expect(buyLock('no-danger-found', { receive: 10n })).toBe('selling back was not tested')
  expect(buyLock('no-danger-found', { refused: 'not enough ETH' })).toBe('not enough ETH')
})
test('a token can not tell the taste from a real trade by its deadline', async () => {
  expect((await buy('ExpiryTrapToken')).taste.lossBps).toBeGreaterThan(9_800)
})

describe.each(['v3', 'v4', 'v4-weth'] as const)('a shallow %s pool', (kind) => {
  test('trades a small amount in both directions', async () => {
    const pool = await m.shallow(kind),
      amount = parseEther('0.01')
    const taste = await tasteTrade(m.client, { pool, side: 'buy', owner: m.user, amount })
    if ('refused' in taste) throw new Error(taste.refused)
    expect(taste.lossBps).toBeLessThan(70)
    expect(
      (
        await runTrade(
          m.wallet(m.user),
          m.client,
          { pool, side: 'buy', owner: m.user, amount, minimum: lowest(taste.receive, 100) },
          { isOpen: open },
        )
      ).state,
    ).toBe('done')
    const got = await balance(pool.token),
      sale = await tasteTrade(m.client, { pool, side: 'sell', owner: m.user, amount: got })
    if ('refused' in sale) throw new Error(sale.refused)
    expect(
      (
        await runTrade(
          m.wallet(m.user),
          m.client,
          { pool, side: 'sell', owner: m.user, amount: got, minimum: lowest(sale.receive, 100) },
          { isOpen: open },
        )
      ).state,
    ).toBe('done')
    expect(await balance(pool.token)).toBe(0n)
  })
  test('returns the money that the pool could not use', async () => {
    const pool = await m.shallow(kind),
      amount = parseEther('5')
    expect(await tasteTrade(m.client, { pool, side: 'buy', owner: m.user, amount })).toEqual({
      refused: 'the pool has too few tokens for this amount',
    })
    // Even if the pool became shallow after the preview, nothing may stay in the router, where anyone could take it.
    const before = await m.client.getBalance({ address: m.user })
    expect(
      (
        await runTrade(
          m.wallet(m.user),
          m.client,
          { pool, side: 'buy', owner: m.user, amount, minimum: 1n },
          { isOpen: open },
        )
      ).state,
    ).toBe('done')
    expect(before - (await m.client.getBalance({ address: m.user }))).toBeLessThan(parseEther('0.4'))
    expect([await m.client.getBalance({ address: ROUTER }), await balance(WETH, ROUTER)]).toEqual([0n, 0n])
  })
})
test('the emergency switch also stops a trade that already started', async () => {
  const { pool, trade } = await buy('NormalToken')
  await runTrade(m.wallet(m.user), m.client, trade, { isOpen: open })
  const steps: string[] = []
  const result = await runTrade(
    m.wallet(m.user),
    m.client,
    { pool, side: 'sell', owner: m.user, amount: 10n ** 15n, minimum: 1n },
    { isOpen: async () => steps.length < 1, onStep: (s) => steps.push(s) },
  )
  expect([result.state, steps]).toEqual(['switched-off', ['approve-token']])
})
test('every transaction has spare gas, because a pool can need more one block later', async () => {
  const { trade } = await buy('NormalToken'),
    real = m.wallet(m.user),
    given: bigint[] = []
  const watching = {
    request: async (a: { method: string; params?: unknown }) => {
      if (a.method === 'eth_sendTransaction') given.push(BigInt((a.params as [{ gas?: string }])[0].gas ?? 0))
      return real.request(a)
    },
  }
  const result = await runTrade(watching, m.client, trade, { isOpen: open })
  if (result.state !== 'done') throw new Error(result.state)
  const { gasUsed } = await m.client.getTransactionReceipt({ hash: result.hash })
  expect(given[0]).toBeGreaterThan((gasUsed * 125n) / 100n)
})

test('a node that is slow to show new balances does not break a trade', async () => {
  const { pool, trade } = await buy('NormalToken'),
    node = lateNode(m.client, 900)
  expect((await runTrade(m.wallet(m.user), node, trade, { isOpen: open })).state).toBe('done')
  // Whoever reads the balance after "done" must see the new tokens.
  const amount = await node.readContract({
    address: pool.token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [m.user],
  })
  expect(amount).toBeGreaterThan(0n)
  const steps: string[] = []
  expect(
    (
      await runTrade(
        m.wallet(m.user),
        node,
        { pool, side: 'sell', owner: m.user, amount, minimum: 1n },
        { isOpen: open, onStep: (s) => steps.push(s) },
      )
    ).state,
  ).toBe('done')
  expect(steps).toEqual(['approve-token', 'approve-router', 'swap'])
  expect(await balance(pool.token)).toBe(0n)
})
test('a node that never catches up does not hang a finished trade', async () => {
  const { trade } = await buy('NormalToken')
  const start = Date.now(),
    result = await runTrade(m.wallet(m.user), lateNode(m.client, 60_000), trade, {
      isOpen: open,
      waitMs: 1_000,
    })
  expect(result.state).toBe('done')
  expect(Date.now() - start).toBeLessThan(4_000)
})
