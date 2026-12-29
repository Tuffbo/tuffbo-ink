import {
  createPublicClient,
  custom,
  erc20Abi,
  http,
  parseEther,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount, privateKeyToAddress } from 'viem/accounts'
import { findOneTime, nextIndex } from '../src/shadow/find.ts'
import { keyWallet } from '../src/shadow/keyWallet.ts'
import { moveOut } from '../src/shadow/moveOut.ts'
import { moveToken, payFee } from '../src/shadow/moveToken.ts'
import { keysFrom, KEY_MESSAGE, metaOf, oneTime, openKeys, stealthFor } from '../src/shadow/oneTime.ts'
import { runTrade } from '../src/trade/run.ts'
import { lowest, tasteTrade } from '../src/trade/taste.ts'
import outside from './fixtures/erc5564.json' with { type: 'json' }
import { startMarket, type Market } from './uniswap.ts'

test.each(outside)('matches the ScopeLift library, case %#', (v) => {
  const keys = keysFrom(v.signature as Hex)
  expect([keys.spend, keys.view, metaOf(keys)]).toEqual([v.spend, v.view, v.meta])
  const made = stealthFor(keys, v.ephemeralPrivateKey as Hex)
  expect(made).toEqual({
    address: v.address,
    key: v.key,
    ephemeralPublicKey: v.ephemeralPublicKey,
    viewTag: v.viewTag,
  })
  expect(privateKeyToAddress(made.key)).toBe(made.address)
})
test('the same wallet always gets the same addresses, and others get different ones', () => {
  const [a, b] = [keysFrom(outside[0]!.signature as Hex), keysFrom(outside[1]!.signature as Hex)]
  const list = [0, 1, 2, 300].map((i) => oneTime(a, i).address)
  expect(list).toEqual([0, 1, 2, 300].map((i) => oneTime(a, i).address))
  expect(new Set([...list, oneTime(b, 0).address]).size).toBe(5)
  // Changing the rule would lose the money of everyone who used it, so the first address is written down here.
  expect(oneTime(a, 0).address).toMatchInlineSnapshot(`"0x5ceB8AB2AaFd7073D78b90241bff7a7DD809EDbc"`)
  expect(KEY_MESSAGE).toMatchInlineSnapshot(`
    "Open my one-time addresses.

    Sign this only on tuffbo.com.
    Anyone who gets this signature can take the money in all your one-time addresses and Ghost Trades.

    Version 1"
  `)
})
test('an index that is not a whole number is refused', () => {
  for (const i of [-1, 0.5, NaN, 2 ** 32])
    expect(() => oneTime(keysFrom(outside[0]!.signature as Hex), i)).toThrow()
})

const person = privateKeyToAccount(generatePrivateKey())
const signer = (sign: (n: number) => Promise<unknown>, accounts: Address[] = [person.address]) => {
  let n = 0
  return {
    request: async ({ method }: { method: string }) =>
      method === 'eth_requestAccounts' ? accounts : method === 'personal_sign' ? sign(n++) : null,
  }
}
test('the keys open only with a wallet that signs the same way twice', async () => {
  const good = await openKeys(
    signer(() => person.signMessage({ message: KEY_MESSAGE })),
    person.address,
  )
  expect(good).toEqual(keysFrom(await person.signMessage({ message: KEY_MESSAGE })))
  expect(
    await openKeys(
      signer((n) => person.signMessage({ message: KEY_MESSAGE + (n ? '' : ' ') })),
      person.address,
    ),
  ).toBe('unsupported')
  expect(
    await openKeys(
      signer(async () => `0x${'ab'.repeat(65)}`),
      person.address,
    ),
  ).toBe('unsupported')
  expect(
    await openKeys(
      signer(async () => `0x${'ab'.repeat(200)}`),
      person.address,
    ),
  ).toBe('unsupported')
  expect(
    await openKeys(
      signer(async () => {
        throw Object.assign(new Error('no'), { code: 4001 })
      }),
      person.address,
    ),
  ).toBe('refused')
  expect(
    await openKeys(
      signer(async () => '0x', ['0x1111111111111111111111111111111111111111']),
      person.address,
    ),
  ).toBe('wrong-wallet')
})

describe('on a chain', () => {
  let m: Market, client: PublicClient
  beforeAll(async () => {
    m = await startMarket()
    client = createPublicClient({ transport: http(m.chain.rpcUrl), pollingInterval: 20 })
  })
  afterAll(async () => {
    await m?.stop()
  })
  const fresh = () => keysFrom(`${generatePrivateKey()}${generatePrivateKey().slice(2)}1b`)
  const pay = async (to: Address, value: bigint) => {
    const hash = (await m.wallet(m.other).request({
      method: 'eth_sendTransaction',
      params: [{ from: m.other, to, value: `0x${value.toString(16)}` }],
    })) as Hex
    await client.waitForTransactionReceipt({ hash })
  }

  test('paid addresses are found again without any list, also after a gap', async () => {
    const keys = fresh()
    await pay(oneTime(keys, 1).address, 5n)
    await pay(oneTime(keys, 19).address, 7n)
    await pay(oneTime(keys, 30).address, 9n)
    const found = await findOneTime(client, keys, [])
    expect(found.used.map((u) => [u.index, u.eth])).toEqual([
      [1, 5n],
      [19, 7n],
      [30, 9n],
    ])
    expect([0, 44, 50, 51].map((shown) => nextIndex(found.used, shown))).toEqual([31, 44, 50, null])
    expect([0, 19, 20].map((shown) => nextIndex([], shown))).toEqual([0, 19, null])
  })
  test('tokens are found too', async () => {
    const keys = fresh(),
      token = await m.chain.deploy('NormalToken', ['A', 'A'])
    await m.chain.send(token, 'NormalToken', 'transfer', [oneTime(keys, 0).address, 3n])
    expect((await findOneTime(client, keys, [token])).used).toMatchObject([
      { index: 0, eth: 0n, tokens: [{ token, amount: 3n }] },
    ])
  })
  describe('tokens in a one-time address', () => {
    const holding = async (name = 'NormalToken', args: unknown[] = ['A', 'A']) => {
      const one = oneTime(fresh(), 0),
        token = await m.chain.deploy(name, args),
        to = privateKeyToAddress(generatePrivateKey())
      await m.chain.send(token, name, 'transfer', [one.address, 500n])
      return {
        one,
        token,
        to,
        held: (who: Address) =>
          client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [who] }),
      }
    }
    test('without ETH it says how much is missing, and a wallet can pay that', async () => {
      const { one, token, to, held } = await holding(),
        first = await moveToken(client, one.key, token, to)
      if (first.state !== 'needs-eth') throw new Error(first.state)
      expect(first.missing).toBeGreaterThan(0n)
      expect(await held(one.address)).toBe(500n)
      expect((await payFee(m.wallet(m.other), client, m.other, one.address, first.missing)).state).toBe(
        'done',
      )
      expect(await moveToken(client, one.key, token, to)).toMatchObject({ state: 'done', arrives: 500n })
      expect([await held(one.address), await held(to)]).toEqual([0n, 500n])
    })
    test('ETH can still leave after the tokens', async () => {
      const { one, token, to } = await holding()
      await pay(one.address, parseEther('0.01'))
      expect((await moveToken(client, one.key, token, to)).state).toBe('done')
      expect((await moveOut(client, one.key, to)).state).toBe('done')
    })
    test.each([true, false])('a token that can not be sent costs no fee, loud: %s', async (loud) => {
      const { one, token, to } = await holding('StuckToken', ['A', 'A', loud])
      expect(await moveToken(client, one.key, token, to)).toEqual({ state: 'token-refuses' })
      await pay(one.address, parseEther('0.01'))
      expect(await moveToken(client, one.key, token, to)).toEqual({ state: 'token-refuses' })
      expect(await client.getTransactionCount({ address: one.address })).toBe(0)
    })
    test('nothing to send, or a target that would lose the tokens, sends nothing', async () => {
      const { one, token, to } = await holding()
      await pay(one.address, parseEther('0.01'))
      expect(await moveToken(client, oneTime(fresh(), 0).key, token, to)).toEqual({ state: 'empty' })
      for (const bad of [token, one.address, zeroAddress])
        expect(await moveToken(client, one.key, token, bad)).toEqual({ state: 'failed' })
      expect(await client.getTransactionCount({ address: one.address })).toBe(0)
    })
    test('a node that names a huge fee can not burn the ETH of a one-time address', async () => {
      const { one, token, to } = await holding(),
        greedy = createPublicClient({
          transport: custom(
            {
              request: async (q: any) =>
                q.method === 'eth_maxPriorityFeePerGas' ? '0x38d7ea4c68000' : client.request(q),
            },
            { retryCount: 0 },
          ),
        })
      await pay(one.address, parseEther('5'))
      expect(await moveToken(greedy, one.key, token, to)).toEqual({ state: 'fee-too-high' })
      expect(await moveOut(greedy, one.key, to)).toEqual({ state: 'fee-too-high' })
      await expect(
        keyWallet(greedy, one.key).request({ method: 'eth_sendTransaction', params: [{ to, value: '0x1' }] }),
      ).rejects.toThrow('fee')
      expect(await client.getTransactionCount({ address: one.address })).toBe(0)
    })
    test('a node that asks for a huge fee can not make the wallet pay it', async () => {
      const asked: string[] = []
      expect(
        await payFee(
          m.wallet(m.other, asked),
          client,
          m.other,
          oneTime(fresh(), 0).address,
          parseEther('0.01'),
        ),
      ).toEqual({ state: 'failed' })
      expect(asked).toEqual([])
    })
  })
  test('an emptied address still counts as used, so it is never given out again', async () => {
    const keys = fresh(),
      first = oneTime(keys, 0),
      to = privateKeyToAddress(generatePrivateKey())
    await pay(first.address, parseEther('0.01'))
    const moved = await moveOut(client, first.key, to)
    expect(moved.state).toBe('done')
    const arrived = await client.getBalance({ address: to }),
      left = await client.getBalance({ address: first.address })
    expect(arrived).toBeGreaterThan(parseEther('0.0098'))
    expect(left).toBeLessThan(parseEther('0.0002'))
    expect(nextIndex((await findOneTime(client, keys, [])).used, 0)).toBe(1)
  })
  test('an amount below the fee is said, not tried', async () => {
    const keys = fresh()
    await pay(oneTime(keys, 0).address, 1_000n)
    expect(await moveOut(client, oneTime(keys, 0).key, m.user)).toEqual({ state: 'too-little' })
  })
  test('a one-time address can trade by itself', async () => {
    const keys = fresh(),
      { address, key } = oneTime(keys, 0),
      pool = await m.list('NormalToken'),
      amount = parseEther('0.05')
    await pay(address, parseEther('0.06'))
    const taste = await tasteTrade(client, { pool, side: 'buy', owner: address, amount })
    if ('refused' in taste) throw new Error(taste.refused)
    const result = await runTrade(
      keyWallet(client, key),
      client,
      { pool, side: 'buy', owner: address, amount, minimum: lowest(taste.receive, 100) },
      { isOpen: async () => true },
    )
    expect(result.state).toBe('done')
    expect((await findOneTime(client, keys, [pool.token])).used[0]!.tokens).toEqual([
      { token: pool.token, amount: taste.receive },
    ])
  })
  test('a token that claims to be everywhere does not make every address look used', async () => {
    const keys = fresh(),
      fake = await m.chain.deploy('EverybodyHoldsToken'),
      token = await m.chain.deploy('NormalToken', ['A', 'A'])
    await m.chain.send(token, 'NormalToken', 'transfer', [oneTime(keys, 2).address, 3n])
    expect((await findOneTime(client, keys, [fake, token])).used.map((u) => [u.index, u.tokens])).toEqual([
      [2, [{ token, amount: 3n }]],
    ])
  })
  test('every address that is given out can be found again without help', async () => {
    const keys = fresh()
    let shown = 0
    for (const paid of [19, 39, 58]) {
      // Giving out an address changes nothing on the chain, so one search is enough until the next payment.
      const { used } = await findOneTime(client, keys, [])
      for (let next; (next = nextIndex(used, shown)) !== null && next <= paid;) shown = next + 1
      expect(shown).toBe(paid + 1)
      await pay(oneTime(keys, paid).address, 5n)
      expect((await findOneTime(client, keys, [])).used.at(-1)!.index).toBe(paid)
    }
  })
  test('tokens alone do not widen the range, because they may be missing from the list later', async () => {
    const keys = fresh(),
      token = await m.chain.deploy('NormalToken', ['A', 'A'])
    await m.chain.send(token, 'NormalToken', 'transfer', [oneTime(keys, 15).address, 3n])
    const { used } = await findOneTime(client, keys, [token])
    expect([nextIndex(used, 0), nextIndex(used, 20)]).toEqual([16, null])
  })
  test('no address is given out beyond the end of the search', () => {
    const last = (index: number) => [{ index, address: person.address, eth: 1n, tokens: [], active: true }]
    expect([nextIndex(last(398), 0), nextIndex(last(399), 0)]).toEqual([399, null])
  })
  test('the search has an end', async () => {
    const keys = fresh(),
      everywhere = createPublicClient({
        transport: custom(
          {
            request: async (a) =>
              a.method === 'eth_getTransactionCount' ? '0x1' : client.request(a as never),
          },
          { retryCount: 0 },
        ),
      })
    const found = await findOneTime(everywhere, keys, [])
    expect([found.used.length, found.complete]).toEqual([400, false])
    expect((await findOneTime(client, keys, [])).complete).toBe(true)
  })
  /** A node that accepts a transaction, but whose answer gets lost. */
  const lossy = (arrives: boolean, message = 'timeout') =>
    createPublicClient({
      pollingInterval: 20,
      transport: custom(
        {
          request: async (a) => {
            if (a.method !== 'eth_sendRawTransaction') return client.request(a as never)
            if (arrives) await client.request(a as never)
            throw new Error(message)
          },
        },
        { retryCount: 0 },
      ),
    })
  test('a payment whose answer got lost is followed, not reported as failed', async () => {
    const [one, two] = [oneTime(fresh(), 0), oneTime(fresh(), 0)],
      to = privateKeyToAddress(generatePrivateKey())
    await pay(one.address, parseEther('0.01'))
    await pay(two.address, parseEther('0.01'))
    expect((await moveOut(lossy(true), one.key, to)).state).toBe('done')
    expect((await moveOut(lossy(false), two.key, to, 300)).state).toBe('unknown')
    expect(
      (await moveOut(lossy(false, 'insufficient funds for gas * price + value'), two.key, to, 300)).state,
    ).toBe('failed')
  })
  test('a trade whose answer got lost is followed too', async () => {
    const { address, key } = oneTime(fresh(), 0),
      pool = await m.list('NormalToken'),
      trade = { pool, side: 'buy' as const, owner: address, amount: parseEther('0.05'), minimum: 1n }
    await pay(address, parseEther('0.06'))
    expect(
      (await runTrade(keyWallet(lossy(false), key), client, trade, { isOpen: async () => true, waitMs: 300 }))
        .state,
    ).toBe('unknown')
    expect(
      (await runTrade(keyWallet(lossy(true), key), client, trade, { isOpen: async () => true })).state,
    ).toBe('done')
  })
  test('a node that does not answer never looks like an empty wallet', async () => {
    const dead = createPublicClient({ transport: http('http://127.0.0.1:1', { retryCount: 0 }) })
    await expect(findOneTime(dead, fresh(), [])).rejects.toThrow()
  })
})
