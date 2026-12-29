import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { x402Client, x402HTTPClient } from '@x402/core/client'
import { ExactEvmScheme } from '@x402/evm'
import {
  createPublicClient,
  createWalletClient,
  erc20Abi,
  http,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { ink } from 'viem/chains'
import { openCarrier, type CarrierOptions } from '../src/server/carrier.ts'
import { openTill, type Sale, type TillOptions } from '../src/server/paid.ts'
import { startChain, type Chain } from './anvil.ts'

const PRICE = 10_000n,
  TOKEN = '0x4200000000000000000000000000000000000006'
const buyer = privateKeyToAccount(generatePrivateKey()),
  relayer = privateKeyToAccount(generatePrivateKey()),
  payTo = privateKeyToAccount(generatePrivateKey()).address
let chain: Chain, client: PublicClient, dollar: Address, server: Server | undefined, asked: string[]

beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl), pollingInterval: 20 })
  dollar = await chain.deploy('SignedDollar')
  await chain.send(dollar, 'SignedDollar', 'transfer', [buyer.address, 1_000_000n])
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

const sale = (
  answer: Sale['answer'] = async (input) => {
    asked.push(input)
    return { verdict: 'danger' }
  },
): Sale => ({
  price: PRICE,
  says: 'Tests a token on Ink',
  input: 'address',
  read: (text) => (/^0x[0-9a-fA-F]{40}$/.test(text) ? text : null),
  answer,
})
async function open(
  {
    client: node = client,
    wallet,
    receiptMs,
    mostGasPrice = 100_000_000_000n,
    ...more
  }: Partial<Omit<TillOptions, 'carrier'> & CarrierOptions> = {},
  answer?: Sale['answer'],
): Promise<string> {
  asked = []
  const carrier = openCarrier({
    client: node,
    wallet: wallet ?? createWalletClient({ account: relayer, chain: ink, transport: http(chain.rpcUrl) }),
    mostGasPrice,
    ...(receiptMs && { receiptMs }),
  })
  const till = openTill({
    client: node,
    carrier,
    dollar: { symbol: 'USDC', address: dollar, name: 'USDC', version: '2' },
    payTo,
    origin: 'https://tuffbo.example',
    sales: { '/api/token': sale(answer) },
    ...more,
  })
  server = createServer((req, res) => {
    void till(req, res).then((mine) => {
      if (!mine) res.writeHead(404).end()
    })
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
// By default the client pays only in dollars that it knows, and ours exists only in this test.
const official = (who: typeof buyer) =>
  new x402HTTPClient(
    x402Client.fromConfig({
      schemes: [{ network: 'eip155:57073', client: new ExactEvmScheme(who) }],
      spendControls: { allowedAssets: true },
    }),
  )
const his = official(buyer)
const quote = async (url: string) =>
  his.getPaymentRequiredResponse(
    (name) => heads.get(name),
    await (async () => {
      const r = await fetch(url)
      heads = r.headers
      return r.json()
    })(),
  )
let heads = new Headers()
async function pay(url: string, change: (payload: any) => void = () => {}): Promise<Record<string, string>> {
  const payload = await his.createPaymentPayload(await quote(url))
  change(payload)
  return his.encodePaymentSignatureHeader(payload)
}
const held = (who: Address) =>
  client.readContract({ address: dollar, abi: erc20Abi, functionName: 'balanceOf', args: [who] })
const changed = async (work: () => Promise<unknown>) => {
  const before = await held(payTo)
  await work()
  return (await held(payTo)) - before
}

test('the official x402 client pays once and gets the answer', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`
  let answer!: Response
  expect(
    await changed(async () => {
      answer = await fetch(url, { headers: await pay(url) })
    }),
  ).toBe(PRICE)
  expect(answer.status).toBe(200)
  expect(await answer.json()).toEqual({ verdict: 'danger' })
  const receipt = his.getPaymentSettleResponse((name) => answer.headers.get(name))
  expect(receipt).toMatchObject({ success: true, network: 'eip155:57073', payer: buyer.address })
  expect((await client.getTransactionReceipt({ hash: receipt.transaction as `0x${string}` })).status).toBe(
    'success',
  )
})
test('without a payment it names the price and does no work', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`,
    r = await fetch(url)
  expect(r.status).toBe(402)
  expect(r.headers.get('cache-control')).toBe('no-store')
  heads = r.headers
  expect((await quote(url)).accepts).toEqual([
    {
      scheme: 'exact',
      network: 'eip155:57073',
      amount: '10000',
      asset: dollar,
      payTo,
      maxTimeoutSeconds: 300,
      extra: { name: 'USDC', version: '2' },
    },
  ])
  expect(asked).toEqual([])
})
test('an unusable question is refused before anyone pays', async () => {
  const base = await open()
  for (const query of ['', '?address=', '?address=hello', `?address=${TOKEN}&address=${TOKEN}`])
    expect((await fetch(`${base}/api/token${query}`)).status).toBe(400)
})
test('an answer that could not be found costs nothing', async () => {
  const url = `${await open({}, async () => null)}/api/token?address=${TOKEN}`
  expect(
    await changed(async () => {
      const r = await fetch(url, { headers: await pay(url) })
      expect(r.status).toBe(503)
      expect(await r.json()).toMatchObject({ charged: false })
    }),
  ).toBe(0n)
})
test('a check that fails costs nothing', async () => {
  const url = `${await open({}, async () => {
    throw new Error('secret detail')
  })}/api/token?address=${TOKEN}`
  expect(
    await changed(async () => {
      const r = await fetch(url, { headers: await pay(url) })
      expect(r.status).toBe(503)
      expect(await r.text()).not.toContain('secret detail')
    }),
  ).toBe(0n)
})
test.each<[string, (p: any) => void]>([
  [
    'a smaller amount',
    (p) => {
      p.payload.authorization.value = '1'
    },
  ],
  [
    'another receiver',
    (p) => {
      p.payload.authorization.to = buyer.address
    },
  ],
  [
    'another token',
    (p) => {
      p.accepted.asset = TOKEN
    },
  ],
  [
    'another network',
    (p) => {
      p.accepted.network = 'eip155:8453'
    },
  ],
  [
    'a forged signature',
    (p) => {
      p.payload.signature = `0x${'11'.repeat(64)}1b`
    },
  ],
  [
    'the money of someone else',
    (p) => {
      p.payload.authorization.from = relayer.address
    },
  ],
  [
    'a payment that is almost over',
    (p) => {
      p.payload.authorization.validBefore = String(Math.floor(Date.now() / 1000) + 5)
    },
  ],
  [
    'a signature that carries more than a signature',
    (p) => {
      p.payload.signature += '00'.repeat(200)
    },
  ],
  [
    'no authorization',
    (p) => {
      p.payload = {}
    },
  ],
  [
    'numbers that are no numbers',
    (p) => {
      p.payload.authorization.value = '1e4'
    },
  ],
])('%s is refused before any work', async (_, change) => {
  const url = `${await open()}/api/token?address=${TOKEN}`
  expect(
    await changed(async () =>
      expect((await fetch(url, { headers: await pay(url, change) })).status).toBe(402),
    ),
  ).toBe(0n)
  expect(asked).toEqual([])
})
test.each(['%%%', 'bnVsbA==', 'e30=', 'A'.repeat(9_000)])(
  'a broken payment header is refused',
  async (header) => {
    const url = `${await open()}/api/token?address=${TOKEN}`
    expect((await fetch(url, { headers: { 'payment-signature': header } })).status).toBe(402)
    expect(asked).toEqual([])
  },
)
test('the same request sent twice, or again later, is charged once and gets the same answer', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect(
    await changed(async () => {
      const both = await Promise.all([fetch(url, { headers }), fetch(url, { headers })])
      const later = await fetch(url, { headers })
      for (const r of [...both, later]) {
        expect(r.status).toBe(200)
        expect(await r.json()).toEqual({ verdict: 'danger' })
      }
    }),
  ).toBe(PRICE)
  expect(asked).toHaveLength(1)
})
test('one payment can not buy a second answer', async () => {
  const base = await open(),
    url = `${base}/api/token?address=${TOKEN}`,
    headers = await pay(url),
    other = `${base}/api/token?address=${dollar}`
  expect(
    await changed(async () => {
      const [first, second] = await Promise.all([fetch(url, { headers }), fetch(other, { headers })])
      expect([first.status, second.status].sort()).toEqual([200, 402])
    }),
  ).toBe(PRICE)
  expect(asked).toHaveLength(1)
})
test('a payment that was used before the server started again is refused', async () => {
  const headers = await pay(`${await open()}/api/token?address=${TOKEN}`)
  expect(
    (
      await fetch(`http://127.0.0.1:${(server!.address() as AddressInfo).port}/api/token?address=${TOKEN}`, {
        headers,
      })
    ).status,
  ).toBe(200)
  server!.close()
  server!.closeAllConnections()
  const url = `${await open()}/api/token?address=${TOKEN}`
  expect((await fetch(url, { headers })).status).toBe(402)
  expect(asked).toEqual([])
})
test('money that is gone before the payment gives no answer', async () => {
  const poor = privateKeyToAccount(generatePrivateKey())
  await chain.send(dollar, 'SignedDollar', 'transfer', [poor.address, PRICE])
  await client.request({ method: 'anvil_setBalance', params: [poor.address, '0xde0b6b3a7640000'] } as never)
  const wallet = createWalletClient({ account: poor, chain: ink, transport: http(chain.rpcUrl) })
  const url = `${await open({}, async () => {
    await client.waitForTransactionReceipt({
      hash: await wallet.writeContract({
        address: dollar,
        abi: erc20Abi,
        functionName: 'transfer',
        args: [buyer.address, PRICE],
      }),
    })
    return { verdict: 'danger' }
  })}/api/token?address=${TOKEN}`
  const theirs = official(poor)
  const r = await fetch(url, {
    headers: theirs.encodePaymentSignatureHeader(await theirs.createPaymentPayload(await quote(url))),
  })
  expect(r.status).toBe(402)
  expect(await r.text()).not.toContain('danger')
})
test('several buyers at the same time are all served', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`,
    headers = await Promise.all([1, 2, 3].map(() => pay(url)))
  expect(
    await changed(async () => {
      for (const r of await Promise.all(headers.map((h) => fetch(url, { headers: h }))))
        expect(r.status).toBe(200)
    }),
  ).toBe(3n * PRICE)
})
test('too many checks at once are turned away without a charge', async () => {
  let release = () => {}
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const url = `${await open({ mostChecks: 1 }, async () => {
      await wait
      return { verdict: 'danger' }
    })}/api/token?address=${TOKEN}`,
    [a, b] = [await pay(url), await pay(url)]
  const first = fetch(url, { headers: a })
  await vi.waitFor(async () => {
    const r = await fetch(url, { headers: b })
    expect(r.status).toBe(503)
    expect(r.headers.get('retry-after')).toBeTruthy()
  })
  release()
  expect((await first).status).toBe(200)
})
test('a wallet with code can not pay, because its code would run on our costs', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  await client.request({ method: 'anvil_setCode', params: [buyer.address, '0x00'] } as never)
  try {
    expect((await fetch(url, { headers })).status).toBe(402)
  } finally {
    await client.request({ method: 'anvil_setCode', params: [buyer.address, '0x'] } as never)
  }
  expect(asked).toEqual([])
})
test('a payment can never use more than a fixed amount of gas', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`,
    r = await fetch(url, { headers: await pay(url) })
  const { transaction } = his.getPaymentSettleResponse((name) => r.headers.get(name))
  expect((await client.getTransaction({ hash: transaction as Hex })).gas).toBe(150_000n)
})
test.each<[string, () => Partial<CarrierOptions>]>([
  ['the network costs more than the check brings', () => ({ mostGasPrice: 1n })],
  [
    'we can not pay the network fee',
    () => ({
      wallet: createWalletClient({
        account: privateKeyToAccount(generatePrivateKey()),
        chain: ink,
        transport: http(chain.rpcUrl),
      }),
    }),
  ],
])('nothing is checked or charged while %s', async (_, more) => {
  const url = `${await open(more())}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect(
    await changed(async () => {
      const r = await fetch(url, { headers })
      expect(r.status).toBe(503)
      expect(await r.json()).toMatchObject({ charged: false })
    }),
  ).toBe(0n)
  expect(asked).toEqual([])
})
/** A client whose way to send is replaced. */
const sendingBy = (send: PublicClient['sendRawTransaction']): PublicClient =>
  ({ ...client, sendRawTransaction: send }) as PublicClient
test('no answer leaves before the payment is confirmed, and the same request brings it afterwards', async () => {
  const url = `${await open({ receiptMs: 300 })}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect(
    await changed(async () => {
      await client.request({ method: 'evm_setAutomine', params: [false] } as never)
      try {
        for (const _ of [1, 2]) {
          const r = await fetch(url, { headers }),
            body = (await r.json()) as object
          expect(r.status).toBe(503)
          expect(body).toMatchObject({
            charged: 'unknown',
            transaction: expect.stringMatching(/^0x[0-9a-f]{64}$/),
          })
          expect(body).not.toHaveProperty('verdict')
          expect(r.headers.get('payment-response')).toBeNull()
        }
      } finally {
        await client.request({ method: 'evm_setAutomine', params: [true] } as never)
        await client.request({ method: 'evm_mine', params: [] } as never)
      }
      const r = await fetch(url, { headers })
      expect([r.status, await r.json()]).toEqual([200, { verdict: 'danger' }])
    }),
  ).toBe(PRICE)
  expect(asked).toHaveLength(1)
})
test('a payment that went out although the network reported an error still brings the answer', async () => {
  const url = `${await open({
      client: sendingBy(async (tx) => {
        await client.sendRawTransaction(tx)
        throw new Error('the line broke')
      }),
    })}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect(await changed(async () => expect((await fetch(url, { headers })).status).toBe(200))).toBe(PRICE)
})
test('a payment that never went out is sent again by the same request, and charged once', async () => {
  let tries = 0
  const url = `${await open({
      receiptMs: 300,
      client: sendingBy(async (tx) => {
        if (++tries === 1) throw new Error('the line broke')
        return client.sendRawTransaction(tx)
      }),
    })}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect(
    await changed(async () => {
      expect((await fetch(url, { headers })).status).toBe(503)
      expect((await fetch(url, { headers })).status).toBe(200)
    }),
  ).toBe(PRICE)
  expect(asked).toHaveLength(1)
})
test('a payment that never went out and is over by now is not charged', async () => {
  let late = 0n
  const slow = {
    ...sendingBy(async () => {
      throw new Error('the line broke')
    }),
    getBlock: async () => {
      const block = await client.getBlock()
      return { ...block, timestamp: block.timestamp + late }
    },
  } as unknown as PublicClient
  const url = `${await open({ receiptMs: 300, client: slow })}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect(
    await changed(async () => {
      expect((await fetch(url, { headers })).status).toBe(503)
      late = 100_000n
      expect((await fetch(url, { headers })).status).toBe(402)
    }),
  ).toBe(0n)
})
test('a payment that ran out of time stays unknown while the chain can not say what happened', async () => {
  let late = 0n
  const blind = {
    ...client,
    waitForTransactionReceipt: async () => {
      throw new Error('no line')
    },
    getBlock: async () => {
      const block = await client.getBlock()
      return { ...block, timestamp: block.timestamp + late }
    },
  } as unknown as PublicClient
  const url = `${await open({ receiptMs: 300, client: blind })}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect(
    await changed(async () => {
      for (const later of [0n, 100_000n]) {
        late = later
        const r = await fetch(url, { headers })
        expect([r.status, ((await r.json()) as { charged: unknown }).charged]).toEqual([503, 'unknown'])
      }
    }),
  ).toBe(PRICE)
})
test('a payment whose transaction number went to another one is signed again', async () => {
  let tries = 0
  const url = `${await open({
      receiptMs: 300,
      client: sendingBy(async (tx) => {
        if (++tries === 1) throw new Error('the line broke')
        return client.sendRawTransaction(tx)
      }),
    })}/api/token?address=${TOKEN}`,
    [a, b] = [await pay(url), await pay(url)]
  expect(
    await changed(async () => {
      expect((await fetch(url, { headers: a })).status).toBe(503)
      expect((await fetch(url, { headers: b })).status).toBe(200)
      expect((await fetch(url, { headers: a })).status).toBe(200)
    }),
  ).toBe(2n * PRICE)
  expect(asked).toHaveLength(2)
})
test('one balance can not be promised to several payments', async () => {
  const poor = privateKeyToAccount(generatePrivateKey()),
    purse = official(poor)
  await chain.send(dollar, 'SignedDollar', 'transfer', [poor.address, PRICE])
  const url = `${await open({ receiptMs: 300 })}/api/token?address=${TOKEN}`,
    headers = await Promise.all(
      [1, 2, 3].map(async () =>
        purse.encodePaymentSignatureHeader(await purse.createPaymentPayload(await quote(url))),
      ),
    )
  const count = () => client.getTransactionCount({ address: relayer.address, blockTag: 'pending' }),
    before = await count()
  await client.request({ method: 'evm_setAutomine', params: [false] } as never)
  try {
    const all = await Promise.all(headers.map((h) => fetch(url, { headers: h })))
    expect(all.map((r) => r.status).sort()).toEqual([402, 402, 503])
    expect(await count()).toBe(before + 1)
  } finally {
    await client.request({ method: 'evm_setAutomine', params: [true] } as never)
    await client.request({ method: 'evm_mine', params: [] } as never)
  }
})
test('a payment that stays open for a day is refused', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`,
    offer = await quote(url)
  offer.accepts[0]!.maxTimeoutSeconds = 86_400
  expect(
    (await fetch(url, { headers: his.encodePaymentSignatureHeader(await his.createPaymentPayload(offer)) }))
      .status,
  ).toBe(402)
  expect(asked).toEqual([])
})
test('a paid answer can still be fetched after the time of the payment is over', async () => {
  const url = `${await open()}/api/token?address=${TOKEN}`,
    headers = await pay(url)
  expect((await fetch(url, { headers })).status).toBe(200)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 290_000 })
  try {
    expect((await fetch(url, { headers })).status).toBe(200)
  } finally {
    vi.useRealTimers()
  }
})
test('the list of what is for sale is free, and other addresses are left alone', async () => {
  const base = await open(),
    list = await fetch(`${base}/api`)
  expect(await list.json()).toEqual({
    x402Version: 2,
    network: 'eip155:57073',
    asset: dollar,
    sales: [
      { url: 'https://tuffbo.example/api/token?address=', price: '$0.01', says: 'Tests a token on Ink' },
    ],
  })
  expect((await fetch(`${base}/other`)).status).toBe(404)
  expect((await fetch(`${base}/api/token?address=${TOKEN}`, { method: 'POST' })).status).toBe(405)
})
