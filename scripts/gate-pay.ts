// Pays a link in the real USDC and USDT0 contracts on a copy of Ink, with a wallet that holds no ETH. Spends nothing.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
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
import { checkPayment } from '../src/account/send.ts'
import { INK_NODES } from '../src/ink.ts'
import { arrivals } from '../src/pay/arrivals.ts'
import { DOLLARS } from '../src/pay/dollars.ts'
import { newId, readRequest, writeLink } from '../src/pay/link.ts'
import { payRequest } from '../src/pay/pay.ts'
import { openCarrier } from '../src/server/carrier.ts'
import { openCourier } from '../src/server/courier.ts'
import type { Provider } from '../src/wallet/provider.ts'
import { startNode } from '../test/localNode.ts'

/** Where each contract keeps its balances. */
const PLACE: Record<string, bigint> = { USDC: 9n, USDT0: 51n }
const port = 8900 + Math.floor(Math.random() * 90),
  url = `http://127.0.0.1:${port}`,
  fork = startNode(['--port', String(port), '--fork-url', INK_NODES[0]!, '--no-storage-caching'])
const say = (ok: boolean, what: string, more: unknown = '') => {
  console.log(ok ? 'ok  ' : 'FAIL', what, more)
  if (!ok) process.exitCode = 1
}
const person = () => privateKeyToAccount(generatePrivateKey())
try {
  const client = createPublicClient({
      transport: http(url, { retryCount: 0, timeout: 30_000 }),
      pollingInterval: 50,
    }),
    relayer = person()
  for (let i = 0; i < 100; i++) {
    try {
      await client.getChainId()
      break
    } catch {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  const set = (method: string, params: unknown[]) => client.request({ method, params } as never)
  await set('anvil_setBalance', [relayer.address, toHex(10n ** 16n)])
  const courier = openCourier({
    carrier: openCarrier({
      client,
      wallet: createWalletClient({ account: relayer, chain: ink, transport: http(url) }),
      mostGasPrice: 100_000_000_000n /* The simulator asks for far more than Ink. */,
    }),
    origin: 'https://tuffbo.example',
  })
  const server = createServer((req, res) => {
    void courier(req, res)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  for (const dollar of DOLLARS) {
    const payer = person(),
      receiver = person().address,
      held = (who: Address) =>
        client.readContract({
          address: dollar.address,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [who],
        })
    await set('anvil_setStorageAt', [
      dollar.address,
      keccak256(
        encodeAbiParameters(
          [{ type: 'address' }, { type: 'uint256' }],
          [payer.address, PLACE[dollar.symbol]!],
        ),
      ),
      toHex(3_000_000n, { size: 32 }),
    ])
    const link = writeLink(site, { to: receiver, amount: 1_250_000n, dollar, id: newId() }, 'Trial'),
      request = readRequest(new URL(link).searchParams)!,
      since = await client.getBlockNumber({ cacheTime: 0 })
    const wallet: Provider = {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts') return [payer.address]
        if (method === 'eth_chainId') return '0xdef1'
        const {
          domain,
          types: { EIP712Domain: _, ...types },
          primaryType,
          message,
        } = JSON.parse((params as string[])[1]!)
        return payer.signTypedData({ domain, types, primaryType, message })
      },
    }
    const check = await checkPayment(
      client,
      { owner: payer.address, to: receiver, token: dollar.address, amount: request.amount },
      [],
      { feeIsPaid: true },
    )
    say(check.state === 'clear', `${dollar.symbol}: the check is clear`, check.state)
    const before = await client.getBalance({ address: relayer.address }),
      started = Date.now(),
      end = await payRequest(wallet, client, payer.address, request, { site })
    say(end.state === 'paid', `${dollar.symbol}: paid in ${Date.now() - started} ms`, end.state)
    say(
      (await held(receiver)) === 1_250_000n && (await held(payer.address)) === 1_750_000n,
      `${dollar.symbol}: the full amount arrived`,
    )
    say(
      (await client.getBalance({ address: payer.address })) === 0n,
      `${dollar.symbol}: the payer holds no ETH; we paid`,
      formatEther(before - (await client.getBalance({ address: relayer.address }))),
    )
    if (end.state === 'paid')
      say(
        true,
        `${dollar.symbol}: gas used`,
        String((await client.getTransactionReceipt({ hash: end.hash })).gasUsed),
      )
    await set('evm_increaseTime', [2])
    await set('evm_mine', [])
    say(
      (await payRequest(wallet, client, payer.address, request, { site })).state === 'already',
      `${dollar.symbol}: the same link can not be paid twice`,
    )
    const found = await arrivals(client, dollar, receiver, since)
    say(
      found.complete && found.list.length === 1 && found.list[0]!.amount === 1_250_000n,
      `${dollar.symbol}: the receiver sees one payment`,
    )
  }
  server.close()
  server.closeAllConnections()
} finally {
  await fork.stop()
}
process.exit()
