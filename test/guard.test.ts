import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  erc20Abi,
  getAddress,
  http,
  keccak256,
  numberToHex,
  parseEther,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { openGuard, type Guard, type GuardState } from '../src/guard/guard.ts'
import type { Look } from '../src/guard/look.ts'
import { guardMessage } from '../src/guard/message.ts'
import type { Notice, Pusher, Subscription } from '../src/guard/push.ts'
import { aboutPassed } from '../src/guard/words.ts'
import { HOLD, OUR_TOKEN } from '../src/ourToken.ts'
import { openGuardDoor } from '../src/server/guardDoor.ts'
import { DOLLARS } from '../src/pay/dollars.ts'
import { startChain, type Chain } from './anvil.ts'

let chain: Chain, client: PublicClient
const USDC = DOLLARS[0]!.address
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl), pollingInterval: 20 })
  // $TUFF has a fixed address, so the code of a plain token is put there.
  const code = await client.getCode({ address: await chain.deploy('NormalToken', ['Tuffbo', 'TUFF']) })
  for (const address of [OUR_TOKEN, USDC])
    await client.request({ method: 'anvil_setCode', params: [address, code] } as never)
})
afterAll(() => chain?.stop())

const slotOf = (owner: Address) =>
  keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [owner, BALANCES]))
/** The place of the balances in the storage of the test token. */
const BALANCES = 2n
const giveTuff = (owner: Address, amount: bigint, token = OUR_TOKEN) =>
  client.request({
    method: 'anvil_setStorageAt',
    params: [token, slotOf(owner), numberToHex(amount, { size: 32 })],
  } as never)
const person = async (tuff: bigint = HOLD.watch) => {
  const account = privateKeyToAccount(generatePrivateKey())
  await client.request({
    method: 'anvil_setBalance',
    params: [account.address, numberToHex(parseEther('1'))],
  } as never)
  await giveTuff(account.address, tuff)
  const sign = async (issued = Date.now()) => ({
    address: account.address,
    issued,
    signature: await account.signMessage({ message: guardMessage(account.address, issued) }),
  })
  const allow = async (token: Address, spender: Address, amount: bigint) => {
    const hash = await createWalletClient({ account, transport: http(chain.rpcUrl) }).writeContract({
      address: token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender, amount],
      chain: null,
    })
    await client.waitForTransactionReceipt({ hash })
  }
  return { account, owner: account.address, sign, allow }
}
const token = async (holder: Address, symbol = 'ABC') => {
  const address = await chain.deploy('NormalToken', [symbol, symbol])
  await chain.send(address, 'NormalToken', 'transfer', [holder, 1000n])
  return address
}

const ROBBER = getAddress('0x00000000000000000000000000000000000000dd')
const FINE: Look = {
  dangers: [],
  cleared: ['sell', 'theft', 'impostor', 'drain'],
  usd: 10_000,
  noPool: false,
}
const PUSH: Subscription = { endpoint: 'https://fcm.googleapis.com/a', p256dh: 'a', auth: 'a' }
function open({
  folder = mkdtempSync('.scratch/tmp-guard-'),
  spenders = [] as never[],
  trusted = [] as Address[],
} = {}) {
  const looks = new Map<Address, Look | Look[]>(),
    sent: Notice[] = [],
    asked: Address[] = []
  let answer: 'sent' | 'gone' | 'failed' = 'sent'
  const pusher: Pusher = {
    publicKey: 'key',
    async send(_to, notice) {
      sent.push(notice)
      return answer
    },
  }
  const guard = openGuard({
    client,
    logs: client,
    pusher,
    folder,
    spenders,
    trusted,
    confirmMs: 0,
    look: async (_client, address) => {
      asked.push(address)
      const next = looks.get(address)
      return (Array.isArray(next) ? (next.length > 1 ? next.shift() : next[0]) : next) ?? FINE
    },
  })
  return { guard, looks, sent, asked, folder, answerWith: (a: typeof answer) => (answer = a) }
}
const signIn = async (guard: Guard, who: Awaited<ReturnType<typeof person>>, push = true) => {
  const got = await guard.connect(await who.sign())
  if (!('key' in got)) throw new Error(got.problem)
  if (push) await guard.setPush(got.key, PUSH)
  return got.key
}
const stateOf = (guard: Guard, key: string) => guard.state(key) as GuardState

test('only the owner of a wallet with enough $TUFF gets in, and a signature works once', async () => {
  const { guard } = open(),
    rich = await person(),
    poor = await person(HOLD.watch - 1n)
  const signed = await rich.sign()
  expect(await guard.connect(signed)).toEqual({ key: expect.stringMatching(/^[\w-]{43}$/) })
  expect(await guard.connect(signed)).toEqual({ problem: 'too-old' })
  expect(await guard.connect(await poor.sign())).toEqual({ problem: 'too-few' })
  expect(await guard.connect({ ...(await poor.sign()), address: rich.owner })).toEqual({
    problem: 'not-signed',
  })
  expect(await guard.connect(await rich.sign(Date.now() - 11 * 60_000))).toEqual({ problem: 'too-old' })
  expect(await guard.connect({ address: 'x', issued: 1, signature: '0x' })).toEqual({
    problem: 'bad-request',
  })
  expect(guard.state('wrong')).toEqual({ problem: 'signed-out' })
})

test('the first look finds the tokens in the wallet, and quiet rounds say nothing', async () => {
  const { guard, sent } = open(),
    who = await person(),
    abc = await token(who.owner)
  const key = await signIn(guard, who)
  await guard.round()
  expect(sent.map((s) => s.text)).toEqual(['The first look is done. We’re watching 1 token.'])
  expect(stateOf(guard, key).wallets).toEqual([
    { address: who.owner, looked: true, tokens: [{ address: abc, name: 'ABC', bad: false }] },
  ])
  await guard.round()
  expect(sent).toHaveLength(1)
})

test('a token that turns bad is reported once, and again only after it was fine', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    abc = await token(who.owner)
  const key = await signIn(guard, who)
  await guard.round()
  sent.length = 0
  const bad: Look = { ...FINE, dangers: ['sell'], cleared: ['theft', 'impostor', 'drain'] }
  looks.set(abc, bad)
  await guard.round()
  await guard.round()
  expect(sent).toEqual([
    { text: 'ABC: We couldn’t sell it in our test. You may be stuck with it.', path: `/bite-first/${abc}` },
  ])
  expect(stateOf(guard, key).wallets[0]!.tokens[0]!.bad).toBe(true)
  // An unfinished check is no all-clear.
  looks.set(abc, { dangers: [], cleared: [], noPool: false })
  await guard.round()
  looks.set(abc, bad)
  await guard.round()
  expect(sent).toHaveLength(1)
  looks.set(abc, FINE)
  await guard.round()
  looks.set(abc, bad)
  await guard.round()
  expect(sent).toHaveLength(2)
})

test('one wrong answer wakes nobody up', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    abc = await token(who.owner)
  await signIn(guard, who)
  await guard.round()
  sent.length = 0
  looks.set(abc, [{ ...FINE, dangers: ['sell'], cleared: [] }, FINE])
  await guard.round()
  expect(sent).toEqual([])
})

test('money that leaves the pool is reported, also when the whole pool is gone', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    abc = await token(who.owner)
  await signIn(guard, who)
  await guard.round()
  sent.length = 0
  looks.set(abc, { ...FINE, usd: 6_000 })
  await guard.round()
  expect(sent).toEqual([])
  looks.set(abc, { ...FINE, usd: 4_000 })
  await guard.round()
  expect(sent[0]!.text).toContain('fell from $10,000 to $4,000')
  // A search that failed is not an empty pool.
  looks.set(abc, { dangers: [], cleared: [], noPool: false })
  await guard.round()
  expect(sent).toHaveLength(1)
  looks.set(abc, { dangers: [], cleared: [], noPool: true })
  await guard.round()
  expect(sent[1]!.text).toContain('fell from $4,000 to $0')
})

test('a new permission is reported with a link that takes it back', async () => {
  const app = (await person()).owner
  const { guard, sent } = open({
      spenders: [{ address: app, name: 'Known app', status: 'active' }] as never[],
    }),
    who = await person(),
    abc = await token(who.owner),
    thief = (await person()).owner,
    contract = await chain.deploy('NormalToken', ['X', 'X'])
  await signIn(guard, who)
  await guard.round()
  sent.length = 0
  await who.allow(abc, app, 5n)
  await who.allow(abc, contract, 0n)
  await guard.round()
  expect(sent).toEqual([])
  await who.allow(abc, thief, 5n)
  await guard.round()
  expect(sent).toEqual([
    {
      text: 'An ordinary wallet, not an app, can now take your ABC. If you didn’t mean to allow that, take it back now.',
      path: `/let-go/${who.owner}/${abc}/${thief}`,
    },
  ])
  await who.allow(abc, contract, 7n)
  await guard.round()
  expect(sent[1]!.text).toContain('A contract we don’t know can now take your ABC')
  await who.allow(abc, thief, 6n)
  await guard.round()
  expect(sent).toHaveLength(2)
})

test('a permission for a token without a pool scares nobody', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    junk = await token(who.owner, 'JUNK')
  looks.set(junk, { dangers: [], cleared: [], noPool: true })
  await signIn(guard, who)
  await guard.round()
  sent.length = 0
  await who.allow(junk, (await person()).owner, 5n)
  await guard.round()
  expect(sent).toEqual([])
})

test('whoever sells the $TUFF is paused, and comes back by holding it again', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    abc = await token(who.owner)
  const key = await signIn(guard, who)
  await guard.round()
  sent.length = 0
  await giveTuff(who.owner, HOLD.watch - 1n)
  looks.set(abc, { ...FINE, dangers: ['drain'], cleared: ['sell'] })
  await guard.round()
  await guard.round()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).toContain('paused')
  expect(stateOf(guard, key).paused).toBe(true)
  await giveTuff(who.owner, HOLD.watch)
  await guard.round()
  expect(sent.slice(1).map((s) => s.text)).toEqual([
    'This wallet holds enough $TUFF again. Night Watch is back on.',
    'ABC: Someone can take the money out of its pool.',
  ])
})

test('other wallets need more $TUFF, and there is a limit', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    cold = await person(0n),
    abc = await token(cold.owner)
  const key = await signIn(guard, who)
  expect(await guard.setWallet(key, cold.owner, true)).toEqual({ problem: 'too-few-for-more' })
  await giveTuff(who.owner, HOLD.more)
  expect(await guard.setWallet(key, cold.owner.toLowerCase(), true)).toMatchObject({
    wallets: [{ address: who.owner }, { address: cold.owner }],
  })
  await guard.round()
  sent.length = 0
  looks.set(abc, { ...FINE, dangers: ['theft'], cleared: [] })
  await guard.round()
  expect(sent).toHaveLength(1)
  for (let i = 0; i < 4; i++) await guard.setWallet(key, (await person(0n)).owner, true)
  expect(await guard.setWallet(key, (await person(0n)).owner, true)).toEqual({ problem: 'too-many' })
  // The own wallet always stays.
  await guard.setWallet(key, who.owner, false)
  await guard.setWallet(key, cold.owner, false)
  expect(stateOf(guard, key).wallets.map((w) => w.address)).toEqual([
    who.owner,
    ...stateOf(guard, key)
      .wallets.slice(1)
      .map((w) => w.address),
  ])
  expect(stateOf(guard, key).wallets).toHaveLength(5)
})

test('a token can be added and taken off by hand', async () => {
  const { guard, asked } = open(),
    who = await person(),
    other = await token((await person()).owner, 'OTHER')
  const key = await signIn(guard, who)
  await guard.round()
  expect(asked).toEqual([])
  expect(await guard.setToken(key, (await person()).owner, true)).toEqual({ problem: 'not-a-token' })
  await guard.setToken(key, other, true)
  await guard.round()
  expect(asked).toEqual([other])
  expect(stateOf(guard, key).wallets[0]!.tokens[0]!.name).toBe('OTHER')
  await guard.setToken(key, other, false)
  await guard.round()
  expect(stateOf(guard, key).wallets[0]!.tokens).toEqual([])
})

test('a name that carries a web address never gets into a message', async () => {
  const { guard, sent } = open(),
    who = await person()
  const key = await signIn(guard, who)
  for (const name of ['evil.com', 'Claim at https://evil.com', 'two words']) await token(who.owner, name)
  await guard.round()
  expect(
    stateOf(guard, key)
      .wallets[0]!.tokens.map((t) => t.name)
      .join(),
  ).not.toMatch(/evil|two/)
  expect(JSON.stringify(sent)).not.toContain('evil')
})

test('everything is still there after a restart, without any key in the file', async () => {
  const first = open(),
    who = await person(),
    abc = await token(who.owner)
  const key = await signIn(first.guard, who)
  const made = (await first.guard.makeApiKey(key)) as { apiKey: string }
  await first.guard.round()
  const file = readFileSync(join(first.folder, 'night-watch.json'), 'utf8')
  expect(file).not.toContain(key)
  expect(file).not.toContain(made.apiKey)
  const second = open({ folder: first.folder })
  expect(stateOf(second.guard, key).wallets[0]!.tokens[0]!.address).toBe(abc)
  expect(await second.guard.useApiKey(made.apiKey)).toBe('ok')
  await second.guard.round()
  expect(second.sent).toEqual([])
  expect(second.guard.leave(key)).toEqual({ deleted: true })
  expect(readFileSync(join(first.folder, 'night-watch.json'), 'utf8')).toBe('[]')
})

test('a browser that left gets nothing more, and the page still has the warning', async () => {
  const { guard, sent, answerWith } = open(),
    who = await person()
  const key = await signIn(guard, who)
  answerWith('gone')
  await guard.round()
  expect(stateOf(guard, key).pushes).toBe(false)
  await giveTuff(who.owner, 0n)
  await guard.round()
  expect(sent).toHaveLength(1)
  expect(stateOf(guard, key).notes[0]!.text).toContain('paused')
})

describe('through the server', () => {
  let server: Server, base: string, guard: Guard
  beforeAll(async () => {
    guard = open().guard
    const door = openGuardDoor({
      guard,
      shortlist: { view: (isHolder) => ({ isHolder }) as never },
      siren: {
        view: () => ({ at: 1, since: 1, read: 2, cases: [] }),
        find: (token) => (token === ROBBER ? ({ token, victims: 3 } as never) : undefined),
      },
      perMinute: 150,
      sale: {
        price: 0n,
        says: '',
        input: 'address',
        read: (text) => (text.startsWith('0x') ? text : null),
        answer: async (address) => ({ verdict: 'no-danger-found', address }),
      },
    })
    server = createServer((req, res) => void door(req, res).then((done) => !done && res.writeHead(404).end()))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => new Promise((resolve) => server.close(resolve)))
  const post = async (body: object, type = 'application/json') => {
    const res = await fetch(`${base}/guard`, {
      method: 'POST',
      headers: { 'content-type': type },
      body: JSON.stringify(body),
    })
    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  }

  test('a holder signs in, gets a key for programs, and leaves', async () => {
    const who = await person()
    expect(await (await fetch(`${base}/guard`)).json()).toEqual({ open: true, publicKey: 'key' })
    const { body } = await post({ do: 'connect', ...(await who.sign()) })
    const key = body['key'] as string
    expect((await post({ do: 'state', key })).body).toMatchObject({ owner: who.owner, hasApiKey: false })
    expect(
      (await post({ do: 'push', key, push: { endpoint: 'https://127.0.0.1/', keys: {} } })).body,
    ).toEqual({
      problem: 'bad-request',
    })
    const apiKey = (await post({ do: 'api-key', key })).body['apiKey'] as string
    const check = async (secret?: string, query = '?address=0x1') => {
      const res = await fetch(
        `${base}/api/token${query}`,
        secret ? { headers: { authorization: `Bearer ${secret}` } } : {},
      )
      return res.status
    }
    expect(await check(apiKey)).toBe(200)
    expect(await check(apiKey, '')).toBe(400)
    expect(await check('a'.repeat(43))).toBe(401)
    // Without a key the question is for the paid checks.
    expect(await check()).toBe(404)
    await giveTuff(who.owner, 0n)
    expect(await check(apiKey)).toBe(403)
    await giveTuff(who.owner, HOLD.watch)
    for (let i = 0; i < 99; i++) await guard.useApiKey(apiKey)
    expect(await check(apiKey)).toBe(429)
    expect((await post({ do: 'leave', key })).body).toEqual({ deleted: true })
    expect((await post({ do: 'state', key })).body).toEqual({ problem: 'signed-out' })
    expect(await check(apiKey)).toBe(401)
  })
  test('only holders see the Shortlist early, in the browser and in their programs', async () => {
    const who = await person(),
      key = (await post({ do: 'connect', ...(await who.sign()) })).body['key'] as string,
      apiKey = (await post({ do: 'api-key', key })).body['apiKey'] as string
    const ask = async (secret?: string) => {
      const res = await fetch(`${base}/api/shortlist`, {
        headers: secret ? { authorization: `Bearer ${secret}` } : {},
      })
      return [res.status, ((await res.json()) as { isHolder?: boolean }).isHolder]
    }
    expect((await post({ do: 'shortlist', key })).body).toEqual({ isHolder: true })
    expect((await post({ do: 'shortlist', key: 'x' })).body).toEqual({ isHolder: false })
    expect(await ask()).toEqual([200, false])
    expect(await ask(apiKey)).toEqual([200, true])
    expect(await ask('a'.repeat(43))).toEqual([401, undefined])
    await giveTuff(who.owner, 0n)
    expect(await ask(apiKey)).toEqual([403, undefined])
    await guard.round()
    expect((await post({ do: 'shortlist', key })).body).toEqual({ isHolder: false })
  })
  test('strange requests change nothing', async () => {
    expect((await post({ do: 'state' }, 'text/plain')).status).toBe(415)
    expect((await post({ do: 'connect', address: 'x'.repeat(20_000) })).status).toBe(400)
    expect((await post({ do: 'dance' })).body).toEqual({ problem: 'bad-request' })
    expect((await fetch(`${base}/guard`, { method: 'DELETE' })).status).toBe(405)
  })
})

test('a code lets one more browser in, once, and a new code replaces the old one', async () => {
  const { guard, sent } = open(),
    key = await signIn(guard, await person(), false)
  const codeOf = (made: ReturnType<Guard['pair']>) => ('code' in made ? made.code : '')
  const old = codeOf(guard.pair(key)),
    code = codeOf(guard.pair(key))
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/)
  expect(guard.join(old)).toEqual({ problem: 'bad-code' })
  expect(guard.join('')).toEqual({ problem: 'bad-code' })
  const second = guard.join(` ${code.slice(0, 5)}-${code.slice(5).toLowerCase()} `)
  if (!('key' in second)) throw new Error(second.problem)
  expect(second.key).not.toBe(key)
  expect(stateOf(guard, second.key).owner).toBe(stateOf(guard, key).owner)
  expect(guard.join(code)).toEqual({ problem: 'bad-code' })
  await guard.setPush(second.key, PUSH)
  await guard.round()
  expect(sent).toHaveLength(1)
  expect(guard.pair('wrong')).toEqual({ problem: 'signed-out' })
})
test('a code stops working after ten minutes, and when the owner leaves', async () => {
  const { guard } = open(),
    key = await signIn(guard, await person(), false),
    late = guard.pair(key) as { code: string },
    now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000 + 1)
  expect(guard.join(late.code)).toEqual({ problem: 'bad-code' })
  now.mockRestore()
  const made = guard.pair(key) as { code: string }
  guard.leave(key)
  expect(guard.join(made.code)).toEqual({ problem: 'bad-code' })
})

/** Sends a token as anybody, also as an address that nobody has the key of. */
const move = async (from: Address, token: Address, to: Address, amount: bigint) => {
  const ask = (method: string, params: unknown[]) => client.request({ method, params } as never)
  await ask('anvil_impersonateAccount', [from])
  await ask('anvil_setBalance', [from, numberToHex(parseEther('1'))])
  const hash = await createWalletClient({ account: from, transport: http(chain.rpcUrl) }).writeContract({
    address: token,
    abi: erc20Abi,
    functionName: 'transfer',
    args: [to, amount],
    chain: null,
  })
  await client.waitForTransactionReceipt({ hash })
}
const shortOf = (address: Address) => `${address.slice(0, 6)}…${address.slice(-4)}`
/** The same first and last digits, and something else between them. */
const twinOf = (address: Address) =>
  getAddress(`${address.slice(0, 6)}${'7e'.repeat(16)}${address.slice(-4)}`.toLowerCase())

test('money that leaves rings the alarm, and a worthless token can not fake it', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    other = (await person()).owner,
    trash = await token(who.owner, 'TRASH')
  looks.set(trash, { ...FINE, usd: 0, noPool: true })
  await giveTuff(who.owner, 50_000_000n, USDC)
  await signIn(guard, who)
  await guard.round()
  sent.length = 0
  await move(who.owner, trash, other, 5n)
  await client.request({
    method: 'anvil_setBalance',
    params: [who.owner, numberToHex(parseEther('1'))],
  } as never)
  await guard.round()
  expect(sent).toEqual([])
  await move(who.owner, USDC, other, 12_500_000n)
  await client.request({
    method: 'anvil_setBalance',
    params: [who.owner, numberToHex(parseEther('0.4'))],
  } as never)
  await guard.round()
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ path: `/let-go/${who.owner}` })
  expect(sent[0]!.text).toMatch(/^0\.(6|59\d*) ETH and 12\.5 USDC left this wallet to /)
  expect(sent[0]!.text).toContain(shortOf(other))
  await guard.round()
  expect(sent).toHaveLength(1)
})
test('dollars that come in are reported, dust is not, and both kinds of news can be turned off', async () => {
  const { guard, sent } = open(),
    who = await person(),
    payer = (await person()).owner
  await giveTuff(payer, 100_000_000n, USDC)
  const key = await signIn(guard, who)
  await guard.round()
  sent.length = 0
  await move(payer, USDC, who.owner, 1_000n)
  await guard.round()
  expect(sent).toEqual([])
  await move(payer, USDC, who.owner, 25_000_000n)
  await guard.round()
  expect(sent).toEqual([
    { text: `You got paid. 25 USDC came in from ${shortOf(payer)}.`, path: '/dollar-account' },
  ])
  expect(await guard.setQuiet(key, 'in', true)).toMatchObject({ quiet: ['in'] })
  await guard.setQuiet(key, 'out', true)
  await move(payer, USDC, who.owner, 25_000_000n)
  await move(who.owner, USDC, payer, 2_000_000n)
  await guard.round()
  expect(sent).toHaveLength(1)
  expect(await guard.setQuiet(key, 'in', false)).toMatchObject({ quiet: ['out'] })
  expect(await guard.setQuiet(key, 'all', true)).toEqual({ problem: 'bad-request' })
})
test('an address that copies the ends of one you paid is a trap, and paying it is said loudly', async () => {
  const { guard, looks, sent } = open(),
    who = await person(),
    friend = (await person()).owner,
    fake = twinOf(friend),
    trash = await token(who.owner, 'TRASH')
  looks.set(trash, { ...FINE, usd: 0, noPool: true })
  await giveTuff(who.owner, 50_000_000n, USDC)
  await move(who.owner, USDC, friend, 2_000_000n)
  await signIn(guard, who)
  await guard.round()
  sent.length = 0
  await move(fake, trash, who.owner, 0n)
  await guard.round()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).toContain(`looks like ${shortOf(friend)} and put it in your history`)
  await move(fake, trash, who.owner, 0n)
  await guard.round()
  expect(sent).toHaveLength(1)
  await move(who.owner, USDC, fake, 3_000_000n)
  await guard.round()
  expect(sent[1]!.text).toContain(`You just paid ${shortOf(fake)}. It isn’t ${shortOf(friend)}`)
})
test('system contracts that share many zeros are no traps', async () => {
  const { guard, sent } = open(),
    who = await person()
  await giveTuff(who.owner, 50_000_000n, USDC)
  await signIn(guard, who)
  await guard.round()
  sent.length = 0
  await move(who.owner, USDC, '0x4200000000000000000000000000000000000006', 2_000_000n)
  await move(who.owner, USDC, '0x4200000000000000000000000000000000000010', 2_000_000n)
  await guard.round()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).toContain('left this wallet to 2 addresses')
})

test('a ping about the Shortlist goes only to holders who asked for it', async () => {
  const { guard, sent } = open(),
    who = await person(),
    key = await signIn(guard, who)
  await signIn(guard, await person())
  const notice = { text: 'ABC just passed our tests.', path: '/shortlist' }
  await guard.ping(notice)
  expect(sent).toEqual([])
  expect(await guard.setPings(key, true)).toMatchObject({ pings: true })
  await guard.ping(notice)
  expect(sent).toEqual([notice])
  await giveTuff(who.owner, 0n)
  await guard.round()
  sent.length = 0
  await guard.ping(notice)
  expect(sent).toEqual([])
  expect(await guard.setPings(key, false)).toMatchObject({ pings: false })
})

test('the ping says how much real money there is, and that new tokens can go to zero', () => {
  expect(aboutPassed([{ name: 'ABC', usd: 5_210.4 }])).toBe(
    'ABC just passed our tests. There’s $5,210 of real money in its pool. New tokens can still go to zero.',
  )
  const six = Array.from({ length: 6 }, (_, i) => ({ name: `T${i}`, usd: 1 }))
  expect(aboutPassed(six)).toBe(
    '6 new tokens just passed our tests: T0, T1, T2, T3, T4 and more. New tokens can still go to zero.',
  )
})

test('after the handover a change fails, so that it is not lost in silence', async () => {
  const { guard, folder } = open(),
    key = await signIn(guard, await person()),
    before = readFileSync(join(folder, 'night-watch.json'), 'utf8')
  await guard.close()
  await expect(guard.setQuiet(key, 'in', true)).rejects.toThrow('handed over')
  expect(readFileSync(join(folder, 'night-watch.json'), 'utf8')).toBe(before)
})

test('when a token robs somebody, its holders hear it at once, and others only if they want to', async () => {
  const { guard, sent } = open(),
    holder = await person(),
    other = await person(),
    robber = await token(holder.owner),
    found = { token: robber, name: 'ABC', thief: ROBBER }
  await signIn(guard, holder)
  const key = await signIn(guard, other)
  await guard.warnOfTheft(found)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ path: `/bite-first/${robber}` })
  expect(sent[0]!.text).toMatch(/^Somebody was just robbed\. .* and you hold ABC too\./)
  expect(await guard.setSirens(key, true)).toMatchObject({ sirens: true })
  await guard.warnOfTheft(found)
  expect(sent).toHaveLength(3)
  expect(sent.filter(({ text }) => text.includes('You don’t hold it.'))).toHaveLength(1)
})
