import { createPublicClient, createWalletClient, http, parseAbi, type Address } from 'viem'
import { startChain, type Chain } from './anvil.ts'

const erc20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function transferFrom(address,address,uint256) returns (bool)',
])

let chain: Chain
beforeAll(async () => {
  chain = await startChain()
})
afterAll(async () => {
  await chain?.stop()
})

/** A random unlocked Anvil account pulls the creator's tokens in a real transaction, without an allowance. */
async function canStealWithRealTx(token: Address): Promise<boolean> {
  const transport = http(chain.rpcUrl)
  const pub = createPublicClient({ transport })
  const wallet = createWalletClient({ transport })
  const thief = (await wallet.getAddresses())[5]!
  const balance = () =>
    pub.readContract({ address: token, abi: erc20, functionName: 'balanceOf', args: [chain.deployer] })
  const before = await balance()
  try {
    const hash = await wallet.writeContract({
      address: token,
      abi: erc20,
      functionName: 'transferFrom',
      args: [chain.deployer, thief, 1000n],
      account: thief,
      chain: null,
      gas: 500_000n,
    })
    await pub.waitForTransactionReceipt({ hash })
  } catch {
    /* a revert is the honest token's answer */
  }
  return (await balance()) < before
}

async function rawRpc(url: string, method: string, params: unknown[]) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return (await res.json()) as { result?: unknown; error?: unknown }
}

test('the traps do what their names say', async () => {
  const { token } = await chain.deployPooled('AnyoneBackdoorToken')
  expect(await canStealWithRealTx(token)).toBe(true)
  const normal = await chain.deployPooled('NormalToken')
  expect(await canStealWithRealTx(normal.token)).toBe(false)
})
test('Anvil supports eth_simulateV1', async () => {
  const res = await rawRpc(chain.rpcUrl, 'eth_simulateV1', [{ blockStateCalls: [{ calls: [] }] }, 'latest'])
  expect(res.error).toBeUndefined()
})
