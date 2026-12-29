import { readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  parseEther,
  type Abi,
  type Address,
  type Hex,
} from 'viem'

import type { Pool } from '../src/bite/trade.ts'
import { WETH as weth } from '../src/trade/plan.ts'
import { startNode } from './localNode.ts'

export type Pooled = { token: Address; pair: Address; weth: Address }
export type Chain = {
  rpcUrl: string
  /** Holds the files of the node until it stops. */
  folder: string
  deployer: Address
  deployPooled(name: string, args?: [string, string]): Promise<Pooled>
  /** The pool has 10 WETH and the given number of tokens. */
  deployPooledV3(
    name: string,
    tokens: string,
    exchange?: 'MiniPoolV3' | 'MiniPoolSlipstream',
  ): Promise<Pooled>
  deploy(name: string, args?: unknown[]): Promise<Address>
  send(address: Address, name: string, functionName: string, args?: unknown[]): Promise<unknown>
  /** Gives a pool 10 WETH. */
  fund(pool: Address): Promise<void>
  stop(): Promise<void>
}

function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const path = new URL(`../contracts/out/Traps.sol/${name}.json`, import.meta.url)
  const json = JSON.parse(readFileSync(path, 'utf8')) as { abi: Abi; bytecode: { object: Hex } }
  return { abi: json.abi, bytecode: json.bytecode.object }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })
}

/** Starts a private Anvil node. Uses its unlocked accounts, so no private key is needed. */
export async function startChain(): Promise<Chain> {
  const port = await freePort()
  const rpcUrl = `http://127.0.0.1:${port}`
  const { child, folder, stop } = startNode(['--port', String(port), '--chain-id', '57073'])
  let spawnError: Error | undefined
  child.once('error', (e) => {
    spawnError = e
  })

  const transport = http(rpcUrl, { retryCount: 0 })
  const pub = createPublicClient({ transport, pollingInterval: 20 })
  const wallet = createWalletClient({ transport })
  for (let i = 0; ; i++) {
    if (spawnError) {
      await stop()
      throw spawnError
    }
    try {
      await pub.getChainId()
      break
    } catch (e) {
      if (i > 100) {
        await stop()
        throw e
      }
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  const deployer = (await wallet.getAddresses())[0]!
  const base = { account: deployer, chain: null } as const

  const mined = async (hash: Hex) => {
    const receipt = await pub.waitForTransactionReceipt({ hash })
    if (receipt.status !== 'success') throw new Error(`setup transaction failed: ${hash}`)
    return receipt
  }
  const deploy = async (name: string, args: unknown[]): Promise<Address> =>
    getAddress(
      (await mined(await wallet.deployContract({ ...base, ...artifact(name), args }))).contractAddress!,
    )
  const send = async (
    address: Address,
    name: string,
    functionName: string,
    args: unknown[],
    value?: bigint,
  ) =>
    mined(
      await wallet.writeContract({ ...base, address, abi: artifact(name).abi, functionName, args, value }),
    )

  // Wrapped ETH has its real address, because the checks trust only the money that they know.
  const code = await pub.getCode({ address: await deploy('MiniWETH', []) })
  await pub.request({ method: 'anvil_setCode', params: [weth, code] } as never)

  const fund = async (pool: Address) => {
    await send(weth, 'MiniWETH', 'deposit', [], parseEther('10'))
    await send(weth, 'MiniWETH', 'transfer', [pool, parseEther('10')])
  }

  return {
    rpcUrl,
    folder,
    fund,
    deployer,
    deploy: (name, args = []) => deploy(name, args),
    send: (address, name, functionName, args = []) => send(address, name, functionName, args),
    async deployPooled(name, args = [name, 'TEST']) {
      const token = await deploy(name, args)
      const sorted = token.toLowerCase() < weth.toLowerCase() ? [token, weth] : [weth, token]
      const pair = await deploy('MiniPair', sorted)
      await send(token, name, 'transfer', [pair, parseEther('100000')])
      await fund(pair)
      await send(pair, 'MiniPair', 'sync', [])
      // Set last, so that a sell tax does not touch the first deposit.
      if (artifact(name).abi.some((x) => x.type === 'function' && x.name === 'setPool')) {
        await send(token, name, 'setPool', [pair])
      }
      return { token, pair, weth }
    },
    async deployPooledV3(name, tokens, exchange = 'MiniPoolV3') {
      const token = await deploy(name, [name, 'TEST'])
      const sorted = token.toLowerCase() < weth.toLowerCase() ? [token, weth] : [weth, token]
      const pair = await deploy(exchange, [...sorted, weth])
      await send(token, name, 'transfer', [pair, parseEther(tokens)])
      await fund(pair)
      if (artifact(name).abi.some((x) => x.type === 'function' && x.name === 'setPool'))
        await send(token, name, 'setPool', [pair])
      return { token, pair, weth }
    },
    stop,
  }
}

/** The pool `deployPooled` creates, in the shape the checks take. */
export const asV2Pool = ({ token, pair, weth }: Pooled): Pool => ({
  kind: 'v2',
  token,
  quote: weth,
  quoteReserve: parseEther('10'),
  address: pair,
})

export const asV3Pool = ({ token, pair, weth }: Pooled): Pool => ({
  kind: 'v3',
  token,
  quote: weth,
  quoteReserve: parseEther('10'),
  address: pair,
  fee: 3000,
})
