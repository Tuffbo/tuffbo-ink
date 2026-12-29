// Sells a real token check to the official x402 client, in the real USDC contract, on a copy of Ink. Spends nothing.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { x402Client, x402HTTPClient } from '@x402/core/client'
import { ExactEvmScheme } from '@x402/evm'
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  erc20Abi,
  formatEther,
  http,
  keccak256,
  toHex,
  type Address,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { ink } from 'viem/chains'
import { INK_NODES, inkClient } from '../src/ink.ts'
import { DOLLARS } from '../src/pay/dollars.ts'
import { openCarrier } from '../src/server/carrier.ts'
import { openTill } from '../src/server/paid.ts'
import { tokenSale } from '../src/server/shop.ts'
import { startNode } from '../test/localNode.ts'

const USDC = DOLLARS[0]!.address,
  port = 8900 + Math.floor(Math.random() * 90),
  url = `http://127.0.0.1:${port}`,
  fork = startNode(['--port', String(port), '--fork-url', INK_NODES[0]!, '--no-storage-caching'])
const say = (ok: boolean, what: string, more: unknown = '') => {
  console.log(ok ? 'ok  ' : 'FAIL', what, more)
  if (!ok) process.exitCode = 1
}
try {
  const client = createPublicClient({
    transport: http(url, { retryCount: 0, timeout: 30_000 }),
    pollingInterval: 50,
  })
  for (let i = 0; i < 100; i++) {
    try {
      await client.getChainId()
      break
    } catch {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  const [buyer, relayer, seller] = [1, 2, 3].map(() => privateKeyToAccount(generatePrivateKey())) as [
    ReturnType<typeof privateKeyToAccount>,
    ReturnType<typeof privateKeyToAccount>,
    ReturnType<typeof privateKeyToAccount>,
  ]
  const set = (method: string, params: unknown[]) => client.request({ method, params } as never),
    held = (who: Address) =>
      client.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [who] })
  await set('anvil_setBalance', [relayer.address, toHex(10n ** 16n)])
  // The balances of this contract are in its ninth storage place.
  await set('anvil_setStorageAt', [
    USDC,
    keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [buyer.address, 9n])),
    toHex(1_000_000n, { size: 32 }),
  ])
  say((await held(buyer.address)) === 1_000_000n, 'the buyer has 1 USDC on the copy')

  const carrier = openCarrier({
    client,
    wallet: createWalletClient({ account: relayer, chain: ink, transport: http(url) }),
    mostGasPrice: 100_000_000_000n /* The simulator asks for far more than Ink. */,
  })
  const till = openTill({
    client,
    carrier,
    dollar: DOLLARS[0]!,
    payTo: seller.address,
    origin: 'https://tuffbo.example',
    sales: { '/api/token': tokenSale(inkClient()) },
  })
  const server = createServer((req, res) => {
    void till(req, res)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  // No spending rule is changed here, so the client accepts our offer as it is.
  const his = new x402HTTPClient(new x402Client().register('eip155:57073', new ExactEvmScheme(buyer)))
  const shop = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/token?address=`
  for (const [name, token] of [
    ['a normal token', '0xcf010BA185Fd6ee6027b141e2C32614D673f8258'],
    ['no token at all', '0x000000000000000000000000000000000000dEaD'],
  ] as const) {
    const before = await held(seller.address),
      gas = await client.getBalance({ address: relayer.address }),
      first = await fetch(shop + token),
      started = Date.now()
    const payment = await his.createPaymentPayload(
      his.getPaymentRequiredResponse((h) => first.headers.get(h), await first.json()),
    )
    const answer = await fetch(shop + token, { headers: his.encodePaymentSignatureHeader(payment) }),
      body = (await answer.json()) as { verdict?: string; error?: string }
    const earned = (await held(seller.address)) - before,
      wanted = name === 'a normal token' ? 10_000n : 0n
    say(
      earned === wanted && (answer.status === 200) === wanted > 0n,
      `${name}: status ${answer.status}, ${body.verdict ?? body.error}, earned $${Number(earned) / 1e6}, network fee ${formatEther(gas - (await client.getBalance({ address: relayer.address })))} ETH,`,
      `${Date.now() - started} ms`,
    )
  }
  server.close()
  server.closeAllConnections()
} finally {
  await fork.stop()
}
process.exit()
