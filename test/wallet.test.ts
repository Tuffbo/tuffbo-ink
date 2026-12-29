import { createPublicClient, getAddress, http, type Address, type PublicClient } from 'viem'
import { readKind } from '../src/wallet/address.ts'
import { compareWithContacts, loadContacts, removeContact, saveContact } from '../src/wallet/contacts.ts'
import { startChain, type Chain } from './anvil.ts'

const CONTACT = getAddress('0xab12111111111111111111111111111111119f3c')
const contact = { name: 'Mara', address: CONTACT }
test.each([
  ['0xAb12000000000000000000000000000000009F3c', 'lookalike'], // the first 4 and the last 4 are the same
  ['0xab12000000000000000000000000000000009f3c', 'lookalike'], // small letters
  ['0xAb10000000000000000000000000000000008F3c', 'lookalike'], // 3 and 3 are cheap to make and easy to miss
  ['0xAb12110000000000000000000000000000000000', 'lookalike'], // some wallets show mostly the start
  [CONTACT, 'same'],
  [CONTACT.toLowerCase(), 'same'],
  ['0x9999999999999999999999999999999999999999', 'new'],
  ['0xAb90000000000000000000000000000000000F3c', 'new'], // 2 and 3
])('%s is %s', (address, result) =>
  expect(compareWithContacts(address as Address, [contact]).result).toBe(result),
)
test('an exact contact wins over a lookalike that was saved too', () => {
  const twin = { name: 'Fake', address: '0xAb12000000000000000000000000000000009F3c' as Address }
  expect(compareWithContacts(CONTACT, [twin, contact])).toEqual({ result: 'same', contact })
})
test('no contacts is its own answer', () =>
  expect(compareWithContacts(CONTACT, []).result).toBe('no-contacts'))

const memory = (start: Record<string, string> = {}) => {
  const data = new Map(Object.entries(start))
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}
test('contacts are saved, replaced, and removed', () => {
  const store = memory()
  saveContact(contact, store)
  saveContact({ name: 'Mara new', address: CONTACT.toLowerCase() as Address }, store)
  expect(loadContacts(store)).toEqual([{ name: 'Mara new', address: CONTACT }])
  removeContact(CONTACT, store)
  expect(loadContacts(store)).toEqual([])
})
test.each(['{', 'null', '[{"name":1}]', '[{"name":"x","address":"0x12"}]'])(
  'damaged storage %s gives an empty list',
  (contacts) => {
    expect(loadContacts(memory({ contacts }))).toEqual([])
  },
)
test('a blocked storage does not throw', () => {
  const blocked = {
    getItem: () => {
      throw new Error('denied')
    },
    setItem: () => {
      throw new Error('denied')
    },
  }
  expect(loadContacts(blocked)).toEqual([])
  expect(saveContact(contact, blocked)).toBe(false)
})

const A = '0x1234567890123456789012345678901234567890' as Address
const fake = (o: { code: string; sent: number; balance: bigint }) =>
  ({
    getCode: async () => o.code,
    getTransactionCount: async () => o.sent,
    getBalance: async () => o.balance,
  }) as unknown as PublicClient
test.each([
  ['0x', 0, 0n, { kind: 'unused' }],
  ['0x', 3, 0n, { kind: 'wallet', sent: 3 }],
  ['0x', 0, 5n, { kind: 'wallet', sent: 0 }],
  [
    '0xef0100' + '11'.repeat(20),
    9,
    0n,
    { kind: 'delegated', to: '0x1111111111111111111111111111111111111111', sent: 9 },
  ],
  ['0x6080', 1, 0n, { kind: 'contract' }],
])('code %s with %d sent', async (code, sent, balance, kind) =>
  expect(await readKind(fake({ code, sent, balance }), A)).toEqual(kind),
)

describe('on a chain', () => {
  let chain: Chain
  beforeAll(async () => {
    chain = await startChain()
  })
  afterAll(async () => {
    await chain?.stop()
  })
  test('a wallet that was used is told apart from an unused one', async () => {
    const client = createPublicClient({ transport: http(chain.rpcUrl) })
    expect(await readKind(client, chain.deployer)).toMatchObject({ kind: 'wallet' })
    expect(await readKind(client, A)).toMatchObject({ kind: 'unused' })
  })
  test('a dead connection throws, so nobody calls the address unused', async () => {
    const dead = createPublicClient({ transport: http('http://127.0.0.1:1', { retryCount: 0 }) })
    await expect(readKind(dead, A)).rejects.toThrow()
  })
})
