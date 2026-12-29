import {
  createPublicClient,
  custom,
  erc20Abi,
  http,
  parseEther,
  zeroAddress,
  type Address,
  type PublicClient,
} from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { checkPayment, type Payment } from '../src/account/send.ts'
import type { Contact } from '../src/wallet/contacts.ts'
import { startMarket, type Market } from './uniswap.ts'

let m: Market, client: PublicClient, dollar: Address
beforeAll(async () => {
  m = await startMarket()
  client = createPublicClient({ transport: http(m.chain.rpcUrl), pollingInterval: 20 })
  dollar = await token()
}, 30_000)
afterAll(async () => {
  await m?.stop()
})

const someone = () => privateKeyToAddress(generatePrivateKey())
const token = async (name = 'NormalToken', args: unknown[] = ['A', 'A']) => {
  const address = await m.chain.deploy(name, args)
  await m.chain.send(address, name, 'transfer', [m.other, 1_000n])
  return address
}
const payment = (more: Partial<Payment> = {}): Payment => ({
  owner: m.other,
  to: someone(),
  token: dollar,
  amount: 100n,
  ...more,
})
const held = (who: Address, of = dollar) =>
  client.readContract({ address: of, abi: erc20Abi, functionName: 'balanceOf', args: [who] })
const sentBy = (who: Address) => client.getTransactionCount({ address: who })
const saved = (address: Address): Contact[] => [{ name: 'Maya', address }]
/** The same first and last four digits, and a different middle. */
const twinOf = (a: Address) => `${a.slice(0, 6)}${'ab'.repeat(16)}${a.slice(-4)}` as Address
const dead = createPublicClient({
  transport: custom(
    {
      request: async () => {
        throw new Error('no line')
      },
    },
    { retryCount: 0 },
  ),
}) as PublicClient

describe('checking a payment', () => {
  test('a payment to a saved address is clear and says how much arrives', async () => {
    const p = payment()
    expect(await checkPayment(client, p, saved(p.to))).toMatchObject({
      state: 'clear',
      arrives: 100n,
      known: 'Maya',
      receiver: { kind: 'unused' },
    })
  })
  test('a wallet without ETH can pay if somebody else pays the network fee', async () => {
    const owner = someone()
    await m.chain.send(dollar, 'NormalToken', 'transfer', [owner, 50n])
    const p = payment({ owner, amount: 20n })
    expect(await checkPayment(client, p, [])).toMatchObject({ state: 'short', of: 'fee' })
    expect(await checkPayment(client, p, [], { feeIsPaid: true })).toMatchObject({
      state: 'clear',
      arrives: 20n,
    })
    expect(await checkPayment(client, { ...p, amount: 51n }, [], { feeIsPaid: true })).toEqual({
      state: 'short',
      of: 'amount',
      missing: 1n,
    })
  })
  test('ETH works too', async () => {
    expect(await checkPayment(client, payment({ token: null, amount: parseEther('0.1') }), [])).toMatchObject(
      { state: 'clear', arrives: parseEther('0.1') },
    )
  })
  test('an address that was never saved is clear but not known', async () => {
    const check = await checkPayment(client, payment(), saved(someone()))
    expect(check.state).toBe('clear')
    expect(check).not.toHaveProperty('known')
  })
  test('a lookalike is danger, even when Ink does not answer', async () => {
    const maya = someone(),
      p = payment({ to: twinOf(maya) })
    for (const c of [client, dead])
      expect(await checkPayment(c, p, saved(maya))).toEqual({
        state: 'danger',
        why: 'lookalike',
        contact: saved(maya)[0],
      })
  })
  test('a payment to the contract of the token is danger', async () => {
    expect(await checkPayment(client, payment({ to: dollar }), [])).toEqual({
      state: 'danger',
      why: 'token-contract',
    })
  })
  test('a payment to the zero address or to oneself is danger', async () => {
    expect(await checkPayment(client, payment({ to: zeroAddress }), [])).toEqual({
      state: 'danger',
      why: 'nobody',
    })
    expect(await checkPayment(client, payment({ to: m.other }), [])).toEqual({
      state: 'danger',
      why: 'yourself',
    })
  })
  test('a contract as receiver is named, because it may not be able to pay back', async () => {
    expect(await checkPayment(client, payment({ to: await token() }), [])).toMatchObject({
      state: 'clear',
      receiver: { kind: 'contract' },
    })
  })
  test('a token that keeps a part is danger with the amount that arrives', async () => {
    const greedy = await token('KeepsPartToken')
    expect(await checkPayment(client, payment({ token: greedy }), [])).toMatchObject({
      state: 'danger',
      why: 'less-arrives',
      arrives: 90n,
    })
  })
  test.each([true, false])('a token that can not be sent is danger, loud: %s', async (loud) => {
    const stuck = await token('StuckToken', ['A', 'A', loud])
    expect(await checkPayment(client, payment({ token: stuck }), [])).toEqual({
      state: 'danger',
      why: 'nothing-arrives',
    })
  })
  test('ETH to a contract that refuses it is danger', async () => {
    expect(await checkPayment(client, payment({ token: null, to: dollar }), [])).toEqual({
      state: 'danger',
      why: 'nothing-arrives',
    })
  })
  test('too little of the token, or too little ETH for the fee, is said with the missing amount', async () => {
    expect(await checkPayment(client, payment({ amount: 1_300n }), [])).toEqual({
      state: 'short',
      of: 'amount',
      missing: 300n,
    })
    const poor = someone()
    await m.chain.send(dollar, 'NormalToken', 'transfer', [poor, 100n])
    const check = await checkPayment(client, payment({ owner: poor }), [])
    if (check.state !== 'short') throw new Error(check.state)
    expect(check.of).toBe('fee')
    expect(check.missing).toBeGreaterThan(0n)
  })
  test('all ETH can not be sent, because the fee is paid in ETH', async () => {
    const all = await client.getBalance({ address: m.other })
    expect(await checkPayment(client, payment({ token: null, amount: all }), [])).toMatchObject({
      state: 'short',
      of: 'fee',
    })
  })
  test.each([0n, -1n])('an amount of %s is no payment', async (amount) => {
    expect(await checkPayment(client, payment({ amount }), [])).toEqual({ state: 'no-amount' })
  })
  test('if Ink does not answer, the check says so', async () => {
    expect(await checkPayment(dead, payment(), [])).toEqual({ state: 'unchecked' })
  })
})
