import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  keccak256,
  numberToHex,
  pad,
  parseAbi,
  parseAbiParameters,
  parseEther,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { CALAMARI_MANAGER, type Pool } from '../src/bite/trade.ts'
import type { Provider } from '../src/wallet/provider.ts'
import { startChain, type Chain } from './anvil.ts'
import real from './fixtures/uniswap-ink.json' with { type: 'json' }

const abi = parseAbi([
  'function createPair(address,address) returns (address)',
  'function getPair(address,address) view returns (address)',
  'function mint(address) returns (uint256)',
  'function deposit() payable',
  'function createPool(address,address,uint24) returns (address)',
  'function getPool(address,address,uint24) view returns (address)',
  'function initialize(uint160)',
  'function addV3(address,int24,int24,uint128)',
  'struct Key { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'function addV4(address,Key key,int24,int24,int256)',
  'function initialize(Key key,uint160) returns (int24)',
  'function transfer(address,uint256) returns (bool)',
  'function setPool(address)',
])
export type Market = {
  chain: Chain
  client: PublicClient
  user: Address
  other: Address
  list(name: string, quote?: Address): Promise<Pool & { kind: 'v2' }>
  /** A pool that holds tokens worth about 0.3 ETH, all close to one price. */ shallow(
    kind: 'v3' | 'v4' | 'v4-weth' | 'calamari',
    emptyBlocks?: number,
  ): Promise<Pool>
  wallet(from: Address, asked?: string[]): Provider
  stop(): Promise<void>
}

/** A local chain with the real code of Uniswap on Ink. */
export async function startMarket(): Promise<Market> {
  const chain = await startChain(),
    transport = http(chain.rpcUrl, { retryCount: 0 })
  const client = createPublicClient({ transport, pollingInterval: 20 }),
    signer = createWalletClient({ transport })
  for (const { address, code } of Object.values(real))
    await client.request({ method: 'anvil_setCode', params: [address, code] } as never)
  // Calamari has its own manager with the same functions as Uniswap's. The code refuses to run at another address than its own, so that address is replaced.
  const copy = real.poolManager.code
    .toLowerCase()
    .replaceAll(real.poolManager.address.slice(2).toLowerCase(), CALAMARI_MANAGER.slice(2).toLowerCase())
  await client.request({ method: 'anvil_setCode', params: [CALAMARI_MANAGER, copy] } as never)
  const [, user, other] = (await signer.getAddresses()) as [Address, Address, Address]
  const weth = real.weth.address as Address,
    factory = real.v2Factory.address as Address
  const send = async (address: Address, functionName: string, args: unknown[] = [], value = 0n) => {
    // Uniswap v3 needs more gas in a new second, so an estimate from the second before can be too low.
    const hash = await signer.writeContract({
      address,
      abi,
      functionName,
      args,
      value,
      gas: 8_000_000n,
      account: chain.deployer,
      chain: null,
    } as never)
    if ((await client.waitForTransactionReceipt({ hash })).status !== 'success')
      throw new Error(`${functionName} failed`)
  }
  return {
    chain,
    client,
    user,
    other,
    stop: chain.stop,
    async list(name, quote = weth) {
      const token = await chain.deploy(name, ['A', 'A']),
        quoteReserve = parseEther('10')
      await send(factory, 'createPair', [token, quote])
      const address = await client.readContract({
        address: factory,
        abi,
        functionName: 'getPair',
        args: [token, quote],
      })
      if (quote === weth) await send(weth, 'deposit', [], quoteReserve)
      await send(quote, 'transfer', [address, quoteReserve])
      await send(token, 'transfer', [address, parseEther('500000')])
      await send(address, 'mint', [chain.deployer])
      await send(token, 'setPool', [address]).catch(() => undefined)
      return { kind: 'v2', address, token, quote, quoteReserve }
    },
    async shallow(kind, emptyBlocks = 0) {
      const token = await chain.deploy('NormalToken', ['A', 'A']),
        adder = await chain.deploy('LiquidityAdder'),
        quote = kind === 'v4' || kind === 'calamari' ? zeroAddress : weth
      const [currency0, currency1] = BigInt(token) < BigInt(quote) ? [token, quote] : [quote, token],
        liquidity = parseEther('100'),
        quoteReserve = parseEther('0.3')
      await send(token, 'transfer', [adder, parseEther('100')])
      await send(weth, 'deposit', [], parseEther('1'))
      await send(weth, 'transfer', [adder, parseEther('1')])
      await signer.sendTransaction({
        to: adder,
        value: parseEther('1'),
        account: chain.deployer,
        chain: null,
      })
      if (kind !== 'v3') {
        const manager = kind === 'calamari' ? CALAMARI_MANAGER : (real.poolManager.address as Address)
        const key = { currency0, currency1, fee: 3000, tickSpacing: 60, hooks: zeroAddress }
        await send(manager, 'initialize', [key, 2n ** 96n])
        const createdBlock = await client.getBlockNumber({ cacheTime: 0 })
        if (emptyBlocks)
          await client.request({ method: 'anvil_mine', params: [numberToHex(emptyBlocks)] } as never)
        await send(adder, 'addV4', [manager, key, -60, 60, liquidity])
        return { kind: 'v4', manager, key, createdBlock, token, quote, quoteReserve }
      }
      const v3 = real.v3Factory.address as Address
      // The local copy has no storage, so the fee of 0.3% with its spacing of 60 is written into slot 4.
      const slot = keccak256(encodeAbiParameters(parseAbiParameters('uint24, uint256'), [3000, 4n]))
      await client.request({
        method: 'anvil_setStorageAt',
        params: [v3, slot, pad(numberToHex(60))],
      } as never)
      await send(v3, 'createPool', [currency0, currency1, 3000])
      const address = await client.readContract({
        address: v3,
        abi,
        functionName: 'getPool',
        args: [currency0, currency1, 3000],
      })
      await send(address, 'initialize', [2n ** 96n])
      await send(adder, 'addV3', [address, -60, 60, liquidity])
      return { kind: 'v3', address, fee: 3000, token, quote, quoteReserve }
    },
    wallet: (from, asked = []) => ({
      async request({ method, params }) {
        asked.push(method)
        if (method === 'eth_requestAccounts') return [from]
        return client.request({ method, params } as never) as Promise<Hex>
      },
    }),
  }
}
