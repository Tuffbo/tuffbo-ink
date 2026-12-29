import { createPublicClient, custom, encodeAbiParameters } from 'viem'
import { detect } from '../../web/detect.ts'

const A = '0x4200000000000000000000000000000000000006'
const number = (n: bigint) => encodeAbiParameters([{ type: 'uint256' }], [n])
const node = (code: string, call: (data: string) => string) =>
  createPublicClient({
    transport: custom(
      {
        request: async ({ method, params }) => {
          if (method === 'eth_getCode') return code
          if (method === 'eth_call') return call(params[0].data)
          throw new Error(`unexpected ${method}`)
        },
      },
      { retryCount: 0 },
    ),
  })
const dead = createPublicClient({
  transport: custom(
    {
      request: async () => {
        throw new Error('the node is down')
      },
    },
    { retryCount: 0 },
  ),
})
const reverts = () => {
  throw Object.assign(new Error('execution reverted'), { code: 3, data: '0x' })
}

test('a token goes to Bite First', async () =>
  expect(
    await detect(
      node('0x60', () => number(18n)),
      ` ${A}\n`,
    ),
  ).toBe('bite'))
test('a wallet goes to Smell the Address', async () =>
  expect(
    await detect(
      node('0x', () => '0x'),
      A,
    ),
  ).toBe('smell'))
test('a contract that is not a token goes to Smell the Address', async () => {
  expect(await detect(node('0x60', reverts), A)).toBe('smell')
  expect(
    await detect(
      node('0x60', () => '0x'),
      A,
    ),
  ).toBe('smell')
})
test('an address that can’t be read is never guessed', async () => {
  expect(await detect(dead, A)).toBe('unread')
  expect(
    await detect(
      node('0x60', () => {
        throw new Error('the node is down')
      }),
      A,
    ),
  ).toBe('unread')
})
test('a secret is recognised, and no node hears of it', async () => {
  expect(await detect(dead, 'test test test test test test test test test test test junk')).toBe(
    'recovery-phrase',
  )
  expect(await detect(dead, `0x${'1'.repeat(64)}`)).toBe('private-key')
})
test('everything else is refused and asks no node', async () => {
  for (const text of ['hello', `Send it to ${A} now`, 'https://kraken.example'])
    expect(await detect(dead, text)).toBe('nothing')
})
