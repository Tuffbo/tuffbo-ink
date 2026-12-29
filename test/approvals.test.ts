import {
  createPublicClient,
  custom,
  decodeFunctionData,
  erc20Abi,
  http,
  maxUint256,
  numberToHex,
  type Address,
  type PublicClient,
} from 'viem'
import { PERMIT2, permit2Abi, readApprovals, type Approval, type Spender } from '../src/wallet/approvals.ts'
import { revoke, revokeCall, type Provider } from '../src/wallet/revoke.ts'
import { startChain, type Chain } from './anvil.ts'
import { lateNode } from './lateNode.ts'

const SPENDER = '0x1111111111111111111111111111111111111111',
  OTHER = '0x2222222222222222222222222222222222222222',
  T = '0x3333333333333333333333333333333333333333'
const spenders: Spender[] = [
  { address: SPENDER, name: 'Old Swap', status: 'hacked' },
  { address: PERMIT2, name: 'Permit2', status: 'active' },
]
const year = 365 * 86_400,
  now = Math.floor(Date.now() / 1000)
let chain: Chain, client: PublicClient, token: Address, owner: Address
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl), pollingInterval: 20 })
  token = await chain.deploy('NormalToken', ['A', 'A'])
  owner = chain.deployer
  const code = await client.getCode({ address: await chain.deploy('MiniPermit2') })
  await client.request({ method: 'anvil_setCode', params: [PERMIT2, code] } as never)
})
afterAll(async () => {
  await chain?.stop()
})
const approve = (spender: Address, amount: bigint) =>
  chain.send(token, 'NormalToken', 'approve', [spender, amount])
const read = (tokens = [token]) => readApprovals(client, owner, tokens, spenders)

/** A wallet in the browser. The local node owns the accounts, so it can sign for them. */
function walletWith(answers: Record<string, unknown> = {}) {
  const asked: string[] = []
  const provider: Provider = {
    request: async ({ method, params }) => {
      asked.push(method)
      const answer = answers[method]
      if (answer instanceof Error) throw answer
      if (answer !== undefined) return answer
      if (method === 'eth_requestAccounts') return [owner]
      if (method === 'eth_chainId') return '0xdef1'
      return client.request({ method, params } as never)
    },
  }
  return { provider, asked }
}
const coded = (code: number) => Object.assign(new Error('wallet says no'), { code })
const viaToken: Approval = {
  token: T,
  spender: SPENDER,
  name: 'Old Swap',
  amount: 5n,
  unlimited: false,
  via: 'token',
  status: 'hacked',
}

test('an approval is found, revoked, and gone', async () => {
  await approve(SPENDER, 5n)
  const { approvals, unread } = await read()
  expect(approvals).toEqual([{ ...viaToken, token }])
  expect(unread).toBe(0)
  expect(await revoke(walletWith().provider, client, owner, approvals[0]!)).toBe('revoked')
  expect((await read()).approvals).toEqual([])
})
test.each([
  [maxUint256, true],
  [2n ** 95n, true],
  [2n ** 95n - 1n, false],
])('an amount of %d is unlimited: %s', async (amount, unlimited) => {
  await approve(SPENDER, amount)
  expect((await read()).approvals[0]).toMatchObject({ amount, unlimited })
  await approve(SPENDER, 0n)
})
test('a right given through Permit2 is found and taken away', async () => {
  await chain.send(PERMIT2, 'MiniPermit2', 'approve', [token, SPENDER, 7n, now + year])
  const { approvals } = await read()
  expect(approvals).toEqual([{ ...viaToken, token, amount: 7n, via: 'permit2' }])
  expect(await revoke(walletWith().provider, client, owner, approvals[0]!)).toBe('revoked')
  expect((await read()).approvals).toEqual([])
})
test('an expired right through Permit2 is not shown', async () => {
  await chain.send(PERMIT2, 'MiniPermit2', 'approve', [token, SPENDER, 7n, now - year])
  expect((await read()).approvals).toEqual([])
})
test('a right that the token gives to everyone is not called an approval of this wallet', async () => {
  const builtIn = await chain.deploy('BuiltInRightToken')
  await chain.send(builtIn, 'BuiltInRightToken', 'approve', [SPENDER, 7n])
  const found = await read([builtIn])
  expect(found.approvals.map((a) => [a.spender, a.amount])).toEqual([[SPENDER, 7n]])
  expect(found.builtIn.map((a) => [a.spender, a.unlimited])).toEqual([[PERMIT2, true]])
})
test('an approval stays visible if the comparison gets no answer', async () => {
  await approve(PERMIT2, 9n)
  let asked = 0
  const once = createPublicClient({
    transport: custom(
      {
        request: (args) =>
          args.method === 'eth_simulateV1' && asked++
            ? Promise.reject(new Error('down'))
            : client.request(args as never),
      },
      { retryCount: 0 },
    ),
  })
  expect((await readApprovals(once, owner, [token], spenders)).approvals.some((a) => a.amount === 9n)).toBe(
    true,
  )
  await approve(PERMIT2, 0n)
})
test('answers that are missing are counted, not hidden', async () => {
  expect((await read([await chain.deploy('MiniPermit2')])).unread).toBeGreaterThan(0)
})
test('a dead connection throws, so nobody sees an empty list', async () => {
  await expect(
    readApprovals(
      createPublicClient({ transport: http('http://127.0.0.1:1', { retryCount: 0 }) }),
      owner,
      [token],
      spenders,
    ),
  ).rejects.toThrow()
})
test('a revoke call can only take rights away', () => {
  expect(revokeCall(viaToken).to).toBe(T)
  expect(decodeFunctionData({ abi: erc20Abi, data: revokeCall(viaToken).data })).toEqual({
    functionName: 'approve',
    args: [SPENDER, 0n],
  })
  const second = revokeCall({ ...viaToken, via: 'permit2' })
  expect(second.to).toBe(PERMIT2)
  expect(decodeFunctionData({ abi: permit2Abi, data: second.data })).toEqual({
    functionName: 'lockdown',
    args: [[{ token: T, spender: SPENDER }]],
  })
})
test('a right that is gone is not called failed because the node is slow', async () => {
  await approve(SPENDER, 5n)
  const approval = (await read()).approvals.find((a) => a.via === 'token')!
  expect(await revoke(walletWith().provider, lateNode(client, 900), owner, approval)).toBe('revoked')
})
test('a refusal is a refusal', async () =>
  expect(
    await revoke(walletWith({ eth_sendTransaction: coded(4001) }).provider, client, owner, viaToken),
  ).toBe('refused'))
test('a transaction that fails on the chain is not called revoked', async () => {
  const pair = await chain.deploy('MiniPermit2') // has no approve function
  const hash = await client.request({
    method: 'eth_sendTransaction',
    params: [{ from: owner, to: pair, data: revokeCall(viaToken).data, gas: numberToHex(100_000) }],
  } as never)
  expect(
    await revoke(walletWith({ eth_sendTransaction: hash }).provider, client, owner, {
      ...viaToken,
      token: pair,
    }),
  ).toBe('failed')
})
test('a transaction that changed nothing is not called revoked', async () => {
  await approve(SPENDER, 5n)
  const hash = await client.request({
    method: 'eth_sendTransaction',
    params: [{ from: owner, to: OTHER }],
  } as never)
  expect(
    await revoke(walletWith({ eth_sendTransaction: hash }).provider, client, owner, { ...viaToken, token }),
  ).toBe('failed')
})
test('another account in the wallet sends nothing', async () => {
  const { provider, asked } = walletWith({ eth_requestAccounts: [OTHER] })
  expect(await revoke(provider, client, owner, viaToken)).toBe('wrong-wallet')
  expect(asked).toEqual(['eth_requestAccounts'])
})
test('a wallet on another network is asked to switch first', async () => {
  const { provider, asked } = walletWith({
    eth_chainId: '0x1',
    wallet_switchEthereumChain: null,
    eth_sendTransaction: coded(4001),
  })
  await revoke(provider, client, owner, viaToken)
  expect(asked).toEqual(['eth_requestAccounts', 'eth_chainId', 'wallet_switchEthereumChain', 'eth_chainId'])
})
test('a wallet that does not know Ink is offered the network', async () => {
  const { provider, asked } = walletWith({
    eth_chainId: '0x1',
    wallet_switchEthereumChain: coded(4902),
    wallet_addEthereumChain: null,
  })
  expect(await revoke(provider, client, owner, viaToken)).toBe('failed') // it is still on the other network
  expect(asked).toContain('wallet_addEthereumChain')
  expect(asked).not.toContain('eth_sendTransaction')
})
