import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { x402Client, x402HTTPClient } from '@x402/core/client'
import { ExactEvmScheme } from '@x402/evm'
import { createPublicClient, createWalletClient, erc20Abi, http, type Address, type PublicClient } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { ink } from 'viem/chains'
import type { Dollar } from '../src/pay/dollars.ts'
import { nonceFor, type PayRequest } from '../src/pay/link.ts'
import { payRequest } from '../src/pay/pay.ts'
import { openCarrier } from '../src/server/carrier.ts'
import { openCourier, type CourierOptions } from '../src/server/courier.ts'
import type { Provider } from '../src/wallet/provider.ts'
import { startChain, type Chain } from './anvil.ts'

const person = () => privateKeyToAccount(generatePrivateKey()),
  relayer = person()
let chain: Chain, client: PublicClient, dollar: Dollar, server: Server | undefined
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl), pollingInterval: 20 })
  dollar = { symbol: 'USDC', address: await chain.deploy('SignedDollar'), name: 'USDC', version: '2' }
  await client.request({
    method: 'anvil_setBalance',
    params: [relayer.address, '0xde0b6b3a7640000'],
  } as never)
}, 30_000)
afterAll(() => chain.stop())
afterEach(() => {
  server?.close()
  server?.closeAllConnections()
  server = undefined
})

const wallet = () => createWalletClient({ account: relayer, chain: ink, transport: http(chain.rpcUrl) })
async function open(more: Partial<CourierOptions> = {}, receiptMs = 30_000): Promise<string> {
  const courier = openCourier({
    carrier: openCarrier({ client, wallet: wallet(), mostGasPrice: 100_000_000_000n, receiptMs }),
    origin: 'https://tuffbo.example',
    dollars: [dollar],
    ...more,
  })
  server = createServer((req, res) => {
    void courier(req, res).then((mine) => {
      if (!mine) res.writeHead(404).end('page')
    })
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
const held = (who: Address) =>
  client.readContract({ address: dollar.address, abi: erc20Abi, functionName: 'balanceOf', args: [who] })
const rich = async (amount = 5_000_000n) => {
  const who = person()
  await chain.send(dollar.address, 'SignedDollar', 'transfer', [who.address, amount])
  return who
}
const app = (
  who: ReturnType<typeof person>,
  more: (method: string) => unknown = () => undefined,
): Provider => ({
  request: async ({ method, params }) => {
    const other = more(method)
    if (other !== undefined) return other
    if (method === 'eth_requestAccounts') return [who.address]
    if (method === 'eth_chainId') return '0xdef1'
    if (method === 'eth_signTypedData_v4') {
      const {
        domain,
        types: { EIP712Domain: _, ...types },
        primaryType,
        message,
      } = JSON.parse((params as string[])[1]!)
      return who.signTypedData({ domain, types, primaryType, message })
    }
    throw new Error(`unexpected ${method}`)
  },
})
const asked = (to: Address = person().address, more: Partial<PayRequest> = {}): PayRequest => ({
  to,
  amount: 1_250_000n,
  dollar,
  id: '00112233445566ff',
  ...more,
})

test('a person without any ETH pays, and the receiver gets the full amount', async () => {
  const site = await open(),
    payer = await rich(),
    request = asked()
  expect(await client.getBalance({ address: payer.address })).toBe(0n)
  const result = await payRequest(app(payer), client, payer.address, request, { site })
  expect(result).toEqual({ state: 'paid', hash: expect.stringMatching(/^0x[0-9a-f]{64}$/) })
  expect([await held(request.to), await held(payer.address)]).toEqual([1_250_000n, 3_750_000n])
})
test('the same numbered link is paid only once by the same person', async () => {
  const site = await open(),
    payer = await rich(),
    request = asked()
  await payRequest(app(payer), client, payer.address, request, { site })
  await client.request({ method: 'evm_increaseTime', params: [2] } as never)
  await client.request({ method: 'evm_mine', params: [] } as never)
  expect(await payRequest(app(payer), client, payer.address, request, { site })).toEqual({ state: 'already' })
  expect(await held(request.to)).toBe(1_250_000n)
})
test('a program pays the same link with the official x402 client', async () => {
  const site = await open(),
    payer = await rich(),
    to = person().address,
    url = `${site}/pay?to=${to}&amount=0.5&dollar=USDC`
  const his = new x402HTTPClient(
    x402Client.fromConfig({
      schemes: [{ network: 'eip155:57073', client: new ExactEvmScheme(payer) }],
      spendControls: { allowedAssets: true },
    }),
  )
  const first = await fetch(url)
  expect(first.status).toBe(402)
  const payload = await his.createPaymentPayload(
    his.getPaymentRequiredResponse((h) => first.headers.get(h), await first.json()),
  )
  const answer = await fetch(url, { headers: his.encodePaymentSignatureHeader(payload) })
  expect(answer.status).toBe(200)
  expect(await answer.json()).toMatchObject({ paid: true, to, amount: '0.5', dollar: 'USDC' })
  expect(await held(to)).toBe(500_000n)
})
test('a browser gets the page, not the terms', async () => {
  const site = await open()
  expect(
    await (
      await fetch(`${site}/pay?to=x`, { headers: { accept: 'text/html,application/xhtml+xml' } })
    ).text(),
  ).toBe('page')
  expect(await (await fetch(`${site}/other`)).text()).toBe('page')
})
test('a link that is not complete is explained', async () => {
  const site = await open()
  expect((await fetch(`${site}/pay?to=x`)).status).toBe(400)
  expect(
    (await fetch(`${site}/pay?to=${person().address}&amount=1&dollar=USDC`, { method: 'POST' })).status,
  ).toBe(405)
})
test('nobody can turn a payment to another receiver or another amount', async () => {
  const site = await open(),
    payer = await rich(),
    request = asked(),
    thief = person().address
  let header = ''
  await payRequest(app(payer), client, payer.address, request, {
    site,
    fetchFn: async (_, init) => {
      header = new Headers(init?.headers).get('payment-signature')!
      throw new Error('kept')
    },
  })
  const change = (work: (p: any) => void) => {
    const p = JSON.parse(Buffer.from(header, 'base64').toString())
    work(p)
    return Buffer.from(JSON.stringify(p)).toString('base64')
  }
  const send = async (to: Address, amount: string, value: string) =>
    (
      await fetch(`${site}/pay?to=${to}&amount=${amount}&dollar=USDC`, {
        headers: { 'payment-signature': value },
      })
    ).status
  expect(
    await send(
      thief,
      '1.25',
      change((p) => {
        p.payload.authorization.to = thief
        p.accepted.payTo = thief
      }),
    ),
  ).toBe(402)
  expect(
    await send(
      request.to,
      '4',
      change((p) => {
        p.payload.authorization.value = '4000000'
        p.accepted.amount = '4000000'
      }),
    ),
  ).toBe(402)
  expect(await send(thief, '1.25', header)).toBe(402)
  expect([await held(thief), await held(request.to), await held(payer.address)]).toEqual([0n, 0n, 5_000_000n])
})
test('refusing in the wallet, a wrong wallet, and a wrong network are told apart, and nothing is sent', async () => {
  const site = await open(),
    payer = await rich(),
    request = asked(),
    pay = (more: (method: string) => unknown) =>
      payRequest(app(payer, more), client, payer.address, request, { site })
  expect(
    await pay((m) => {
      if (m === 'eth_signTypedData_v4') throw Object.assign(new Error('no'), { code: 4001 })
    }),
  ).toEqual({ state: 'refused' })
  expect(await pay((m) => (m === 'eth_requestAccounts' ? [person().address] : undefined))).toEqual({
    state: 'wrong-wallet',
  })
  expect(
    await pay((m) => (m === 'eth_chainId' ? '0x1' : m.startsWith('wallet_') ? null : undefined)),
  ).toEqual({ state: 'wrong-network' })
  expect(await held(payer.address)).toBe(5_000_000n)
})
test('too little money is refused before anything is sent', async () => {
  const site = await open(),
    payer = await rich(1_000n),
    before = await client.getTransactionCount({ address: relayer.address })
  expect(await payRequest(app(payer), client, payer.address, asked(), { site })).toEqual({
    state: 'not-paid',
    why: 'would-fail',
  })
  expect(await client.getTransactionCount({ address: relayer.address })).toBe(before)
})
test('an unknown end is not called a failure, and asking again does not pay twice', async () => {
  const site = await open({}, 300),
    payer = await rich(),
    request = asked()
  await client.request({ method: 'evm_setAutomine', params: [false] } as never)
  let again
  try {
    const first = await payRequest(app(payer), client, payer.address, request, { site, tries: 1 })
    expect(first).toMatchObject({ state: 'unknown', hash: expect.any(String) })
    again = (first as { again(): ReturnType<typeof payRequest> }).again
  } finally {
    await client.request({ method: 'evm_setAutomine', params: [true] } as never)
  }
  await client.request({ method: 'evm_mine', params: [] } as never)
  expect(await again!()).toMatchObject({ state: 'paid' })
  expect(await held(request.to)).toBe(1_250_000n)
})
test('one visitor can not use up our fees', async () => {
  const site = await open({ perMinute: 2 }),
    url = `${site}/pay?to=${person().address}&amount=1&dollar=USDC`,
    headers = { 'payment-signature': 'x' }
  expect([
    (await fetch(url, { headers })).status,
    (await fetch(url, { headers })).status,
    (await fetch(url, { headers })).status,
  ]).toEqual([402, 402, 429])
})
test('when we can not carry, the payer hears that nothing was paid', async () => {
  const site = await open({ carrier: openCarrier({ client, wallet: wallet(), mostGasPrice: 1n }) }),
    payer = await rich()
  expect(await payRequest(app(payer), client, payer.address, asked(), { site, tries: 1 })).toMatchObject({
    state: 'not-paid',
    why: 'closed',
  })
  const none = await payRequest(app(payer), client, payer.address, asked(), {
    site: 'http://127.0.0.1:1',
    tries: 1,
  })
  // The line was cut, so the payment may have arrived or not.
  expect(none).toMatchObject({ state: 'unknown' })
})
test('the number of a link is the number of the payment', async () => {
  const site = await open(),
    payer = await rich(),
    request = asked()
  await payRequest(app(payer), client, payer.address, request, { site })
  expect(
    await client.readContract({
      address: dollar.address,
      abi: [
        {
          type: 'function',
          name: 'authorizationState',
          stateMutability: 'view',
          inputs: [{ type: 'address' }, { type: 'bytes32' }],
          outputs: [{ type: 'bool' }],
        },
      ],
      functionName: 'authorizationState',
      args: [payer.address, nonceFor(request)],
    }),
  ).toBe(true)
})
test('a wallet with code can not pay, because its code would run on our costs', async () => {
  const site = await open(),
    payer = await rich(),
    before = await client.getTransactionCount({ address: relayer.address })
  await client.request({ method: 'anvil_setCode', params: [payer.address, '0x00'] } as never)
  try {
    expect(await payRequest(app(payer), client, payer.address, asked(), { site })).toMatchObject({
      state: 'not-paid',
      why: 'smart-wallet',
    })
  } finally {
    await client.request({ method: 'anvil_setCode', params: [payer.address, '0x'] } as never)
  }
  expect(await client.getTransactionCount({ address: relayer.address })).toBe(before)
})
test('a signature of somebody else is refused without asking the dollar', async () => {
  const site = await open(),
    payer = await rich(),
    other = person()
  expect(
    await payRequest(
      app(other, (m) => (m === 'eth_requestAccounts' ? [payer.address] : undefined)),
      client,
      payer.address,
      asked(),
      { site },
    ),
  ).toEqual({ state: 'not-paid', why: 'would-fail' })
})
test('visitors who do not fit into the full list share one limit', async () => {
  const site = await open({ trustProxy: true, mostVisitors: 1, perMinute: 1 }),
    url = `${site}/pay?to=${person().address}&amount=1&dollar=USDC`
  const from = async (ip: string) =>
    (await fetch(url, { headers: { 'payment-signature': 'x', 'x-forwarded-for': ip } })).status
  expect([
    await from('192.0.2.1'),
    await from('192.0.2.2'),
    await from('192.0.2.3'),
    await from('192.0.2.1'),
  ]).toEqual([402, 402, 429, 429])
})
test('one large network can not fill the list with its many addresses', async () => {
  const site = await open({ trustProxy: true, perMinute: 1 }),
    url = `${site}/pay?to=${person().address}&amount=1&dollar=USDC`,
    seen: number[] = []
  for (let i = 1; i <= 6; i++)
    seen.push(
      (await fetch(url, { headers: { 'payment-signature': 'x', 'x-forwarded-for': `2001:db8:1:${i}::1` } }))
        .status,
    )
  expect(seen).toEqual([402, 402, 402, 402, 402, 429])
})
test('one visitor or one payer can not use up the fees of the day', async () => {
  const pay = async (site: string, ip: string, payer: Awaited<ReturnType<typeof rich>>) =>
    payRequest(app(payer), client, payer.address, asked(), {
      site,
      fetchFn: (url, init) =>
        fetch(url, { headers: { ...(init?.headers as object), 'x-forwarded-for': ip } }),
    })
  const site = await open({ trustProxy: true, perDay: 1 }),
    [one, two, three] = [await rich(), await rich(), await rich()]
  expect(await pay(site, '192.0.2.1', one!)).toMatchObject({ state: 'paid' })
  expect(await pay(site, '192.0.2.1', two!)).toMatchObject({ state: 'not-paid', why: 'closed' })
  expect(await pay(site, '192.0.2.2', one!)).toMatchObject({ state: 'not-paid', why: 'closed' })
  expect(await pay(site, '192.0.2.2', three!)).toMatchObject({ state: 'paid' })
})
test('one large network can not use up the fees of the day with its many addresses', async () => {
  const site = await open({ trustProxy: true, perDay: 1 }),
    ends: string[] = []
  for (let i = 1; i <= 6; i++) {
    const payer = await rich()
    ends.push(
      (
        await payRequest(app(payer), client, payer.address, asked(), {
          site,
          fetchFn: (url, init) =>
            fetch(url, {
              headers: { ...(init?.headers as object), 'x-forwarded-for': `2001:db8:2:${i}::1` },
            }),
        })
      ).state,
    )
  }
  expect(ends).toEqual(['paid', 'paid', 'paid', 'paid', 'paid', 'not-paid'])
})
test('a payment that was not sent takes nothing from the day', async () => {
  const carrier = openCarrier({ client, wallet: wallet(), mostGasPrice: 100_000_000_000n }),
    payer = await rich()
  let first = true
  const site = await open({
    mostPerDay: 1,
    carrier: {
      ...carrier,
      send: (p) => {
        if (first) {
          first = false
          return Promise.resolve(null)
        }
        return carrier.send(p)
      },
    },
  })
  expect(await payRequest(app(payer), client, payer.address, asked(), { site })).toMatchObject({
    state: 'not-paid',
  })
  expect(await payRequest(app(payer), client, payer.address, asked(), { site })).toMatchObject({
    state: 'paid',
  })
})
test('a program hears that a payment was taken before, also from a server that forgot it', async () => {
  const payer = await rich(),
    request = asked()
  let header = ''
  const keep: typeof fetch = (url, init) => {
    header = new Headers(init?.headers).get('payment-signature')!
    return fetch(url, init)
  }
  await payRequest(app(payer), client, payer.address, request, { site: await open(), fetchFn: keep })
  server?.close()
  server?.closeAllConnections()
  const answer = await fetch(
    `${await open()}/pay?to=${request.to}&amount=1.25&dollar=USDC&id=${request.id}`,
    { headers: { 'payment-signature': header } },
  )
  expect([answer.status, await answer.json()]).toMatchObject([402, { charged: true }])
})
test('an unread dollar is not called a payment that would fail', async () => {
  const deaf = {
    ...client,
    simulateContract: async () => {
      throw new Error('cut')
    },
    readContract: async () => {
      throw new Error('cut')
    },
  } as unknown as PublicClient
  const site = await open({
      carrier: openCarrier({ client: deaf, wallet: wallet(), mostGasPrice: 100_000_000_000n }),
    }),
    payer = await rich()
  expect(await payRequest(app(payer), client, payer.address, asked(), { site, tries: 1 })).toMatchObject({
    state: 'not-paid',
    why: 'closed',
  })
})
test('the fees of one day have an end', async () => {
  const site = await open({ mostPerDay: 1 }),
    payer = await rich(),
    request = asked()
  expect(await payRequest(app(payer), client, payer.address, request, { site })).toMatchObject({
    state: 'paid',
  })
  expect(await payRequest(app(payer), client, payer.address, asked(), { site })).toMatchObject({
    state: 'not-paid',
    why: 'closed',
  })
})

/** Answers of a server, one after the other. The last one repeats. */
const says = (...answers: ([number, unknown] | 'cut')[]): typeof fetch => {
  let i = 0
  return async () => {
    const a = answers[Math.min(i++, answers.length - 1)]!
    if (a === 'cut') throw new Error('cut')
    return new Response(typeof a[1] === 'string' ? a[1] : JSON.stringify(a[1]), { status: a[0] })
  }
}
test.each([
  ['a cut line, then "closed"', ['cut', [503, { charged: false }]]],
  ['a cut line, then "too often"', ['cut', [429, { charged: false }]]],
  ['a cut line, then "would fail"', ['cut', [402, { charged: false }]]],
  ['a page of a proxy', [[502, '<h1>Bad gateway</h1>']]],
  ['an answer without a clear no', [[503, { error: 'x' }]]],
  ['a payment that is on its way', [[402, { charged: 'unknown' }]]],
] as [string, ([number, unknown] | 'cut')[]][])('%s is never called "not paid"', async (_, answers) => {
  const payer = await rich()
  const first = await payRequest(app(payer), client, payer.address, asked(), {
    fetchFn: says(...answers),
    tries: 2,
    waitMs: 1,
  })
  expect(first).toMatchObject({ state: 'unknown' })
})
test('looking again does not forget that the payment may have been sent', async () => {
  const payer = await rich(),
    first = await payRequest(app(payer), client, payer.address, asked(), {
      fetchFn: says('cut', [503, { charged: false }]),
      tries: 1,
      waitMs: 1,
    })
  expect(await (first as { again(): ReturnType<typeof payRequest> }).again()).toMatchObject({
    state: 'unknown',
  })
})
test('when Ink does not answer, a refusal is not proof', async () => {
  const payer = await rich(),
    deaf = {
      ...client,
      readContract: async () => {
        throw new Error('no answer')
      },
    } as unknown as PublicClient
  expect(
    await payRequest(app(payer), deaf, payer.address, asked(), {
      fetchFn: says([402, { charged: false }]),
      tries: 1,
      waitMs: 1,
    }),
  ).toMatchObject({ state: 'unknown' })
})

/** A wallet app that can also send, with ETH for the fee. */
const sender = async (who: ReturnType<typeof person>, eth = true): Promise<Provider> => {
  if (eth)
    await client.request({ method: 'anvil_setBalance', params: [who.address, '0xde0b6b3a7640000'] } as never)
  const own = createWalletClient({ account: who, chain: ink, transport: http(chain.rpcUrl) }),
    base = app(who)
  return {
    request: async (q) => {
      if (q.method !== 'eth_sendTransaction') return base.request(q)
      const [{ to, data }] = q.params as [{ to: Address; data: `0x${string}` }]
      return own.sendTransaction({ to, data })
    },
  }
}
const closed = says([503, { charged: false }])
type Self = { self(): ReturnType<typeof payRequest> }
test('a payer who pays the fee still pays this link only once', async () => {
  const payer = await rich(),
    wallet = await sender(payer),
    request = asked(),
    first = (await payRequest(wallet, client, payer.address, request, { fetchFn: closed })) as unknown as Self
  expect(await first.self()).toMatchObject({ state: 'paid', hash: expect.any(String) })
  expect(await first.self()).toEqual({ state: 'already' })
  expect(await payRequest(wallet, client, payer.address, request, { site: await open() })).toEqual({
    state: 'already',
  })
  expect(await held(request.to)).toBe(1_250_000n)
})
test('two presses at the same moment pay once', async () => {
  const payer = await rich(),
    request = asked(),
    first = (await payRequest(await sender(payer), client, payer.address, request, {
      fetchFn: closed,
    })) as unknown as Self
  const ends = await Promise.all([first.self(), first.self()])
  expect(ends.some(({ state }) => state === 'paid')).toBe(true)
  expect(await held(request.to)).toBe(1_250_000n)
})
test('a payment that would fail is not given to the wallet', async () => {
  const payer = await rich(1_000n),
    first = (await payRequest(await sender(payer), client, payer.address, asked(), {
      fetchFn: closed,
    })) as unknown as Self,
    before = await client.getTransactionCount({ address: payer.address })
  expect(await first.self()).toEqual({ state: 'not-paid', why: 'would-fail' })
  expect(await client.getTransactionCount({ address: payer.address })).toBe(before)
})
test('an error of the wallet app after it was asked to send is not proof', async () => {
  const payer = await rich(),
    wallet = await sender(payer),
    request = asked(person().address, { id: undefined as never })
  const lost: Provider = {
    request: async (q) => {
      const answer = await wallet.request(q)
      if (q.method === 'eth_sendTransaction') throw new Error('the line to the wallet was cut')
      return answer
    },
  }
  const silent: Provider = {
    request: async (q) => {
      if (q.method === 'eth_sendTransaction') throw new Error('no answer')
      return wallet.request(q)
    },
  }
  const pay = async (app: Provider) =>
    (
      (await payRequest(app, client, payer.address, request, {
        fetchFn: closed,
        tries: 1,
        waitMs: 1,
      })) as unknown as Self
    ).self()
  expect(await pay(silent)).toMatchObject({ state: 'unknown' })
  expect(['already', 'unknown']).toContain((await pay(lost)).state)
})
test('a receipt of something else is not a paid link', async () => {
  const payer = await rich(),
    wallet = await sender(payer)
  const other: Provider = {
    request: async (q) =>
      q.method === 'eth_sendTransaction'
        ? createWalletClient({ account: payer, chain: ink, transport: http(chain.rpcUrl) }).sendTransaction({
            to: payer.address,
            value: 0n,
          })
        : wallet.request(q),
  }
  const first = (await payRequest(other, client, payer.address, asked(), {
    fetchFn: closed,
    tries: 1,
    waitMs: 1,
  })) as unknown as Self
  expect(await first.self()).toMatchObject({ state: 'unknown' })
})
test('without ETH the payer hears what is missing', async () => {
  const payer = await rich(),
    first = (await payRequest(await sender(payer, false), client, payer.address, asked(), {
      fetchFn: closed,
    })) as unknown as Self
  expect(await first.self()).toMatchObject({ state: 'not-paid', why: 'no-eth' })
})
test('after its time a payment that never arrived is over', async () => {
  const payer = await rich(),
    first = await payRequest(app(payer), client, payer.address, asked(), {
      fetchFn: says('cut'),
      tries: 1,
      waitMs: 1,
    })
  await client.request({ method: 'evm_increaseTime', params: [700] } as never)
  await client.request({ method: 'evm_mine', params: [] } as never)
  expect(await (first as { again(): ReturnType<typeof payRequest> }).again()).toEqual({
    state: 'not-paid',
    why: 'over',
  })
})
