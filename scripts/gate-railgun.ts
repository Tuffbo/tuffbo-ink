// Ghost Trade on a private copy of Ethereum, with the real contracts and toy money. Nothing is sent to the real chain.
// Usage: node scripts/gate-railgun.ts <history file> <ok|broken>   ("broken" replaces the bridge by a contract that always fails)
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  createPublicClient,
  erc20Abi,
  formatEther,
  http,
  keccak256,
  numberToHex,
  parseEther,
  toHex,
  type Address,
  type Hex,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { findTakeOut } from '../src/ghost/broadcaster.ts'
import { BRIDGE, LEAST_GAS, openKit, WETH, type Call } from '../src/ghost/kit.ts'
import { readGhostFile } from '../src/ghost/railgunFile.ts'
import { startNode } from '../test/localNode.ts'

const [path, mode = 'ok'] = process.argv.slice(2),
  require = createRequire(import.meta.url),
  port = 18_700 + Math.floor(Math.random() * 200),
  url = `http://127.0.0.1:${port}`,
  t0 = Date.now()
let bad = 0
const check = (name: string, good: boolean, more: unknown = '') => {
  if (!good) bad++
  console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', good ? 'ok  ' : 'FAIL', name, String(more))
}
const fork = startNode([
  '--port',
  String(port),
  '--fork-url',
  'https://gateway.tenderly.co/public/mainnet',
  '--chain-id',
  '1',
])
try {
  const eth = createPublicClient({
      transport: http(url, { retryCount: 0, timeout: 60_000 }),
      pollingInterval: 100,
    }),
    raw = (method: string, params: unknown[]) => eth.request({ method, params } as never) as Promise<Hex>
  for (let i = 0; i < 100; i++) {
    try {
      await eth.getChainId()
      break
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  const person = () => privateKeyToAccount(generatePrivateKey()).address,
    me = person(),
    carrier = person(),
    clean = person()
  for (const who of [me, carrier]) {
    await raw('anvil_setBalance', [who, toHex(parseEther('1'))])
    await raw('anvil_impersonateAccount', [who])
  }
  const send = async (from: Address, call: Call, gas?: bigint, gasPrice?: bigint) =>
    eth.waitForTransactionReceipt({
      hash: await raw('eth_sendTransaction', [
        {
          from,
          to: call.to,
          data: call.data,
          value: toHex(call.value),
          ...(gas && { gas: toHex(gas) }),
          ...(gasPrice && { gasPrice: toHex(gasPrice) }),
        },
      ]),
    })

  const cache = join(import.meta.dirname, '..', '.scratch', 'railgun', 'sdk', 'artifacts'),
    memory = new Map<string, Uint8Array>(),
    keys = { spend: keccak256(generatePrivateKey()), view: keccak256(generatePrivateKey()) }
  const files = {
    get: async (p: string) =>
      memory.get(p) ?? (existsSync(join(cache, p)) ? readFileSync(join(cache, p)) : null),
    has: async (p: string) => memory.has(p) || existsSync(join(cache, p)),
    set: async (p: string, d: Uint8Array) => {
      memory.set(p, d)
      mkdirSync(dirname(join(cache, p)), { recursive: true })
      writeFileSync(join(cache, p), d)
    },
  }
  const memdown = require('memdown'),
    modules = {
      wallet: require('@railgun-community/wallet'),
      shared: require('@railgun-community/shared-models'),
      engine: require('@railgun-community/engine'),
      snarkjs: await import('snarkjs'),
      memdown: memdown.default ?? memdown,
    }
  const file = readGhostFile(JSON.parse(readFileSync(path!, 'utf8'))),
    kit = await openKit(modules, { keys, file, node: url, files, approvals: false })
  const empty = await kit.balance()
  check('a new wallet is empty after the history was read', empty.spendable === 0n)
  const put = await send(me, await kit.putIn(parseEther('0.02')))
  check('ETH went in', put.status === 'success', `gas ${put.gasUsed}`)
  const inside = (await kit.balance()).spendable
  check('the deposit is found, minus 0.25%', inside === parseEther('0.01995'), formatEther(inside))

  check(
    'the block of the deposit is known',
    (await kit.lastDeposit()) === Number(put.blockNumber),
    await kit.lastDeposit(),
  )
  const other = await modules.wallet.createRailgunWallet(
    keccak256(generatePrivateKey()).slice(2),
    require('ethers').Mnemonic.fromEntropy(numberToHex(5n, { size: 16 })).phrase,
    undefined,
  )
  const offer = { railgunAddress: other.railgunAddress, feesID: 'none', feePerUnitGas: 10n ** 18n },
    gasPrice = ((await eth.getGasPrice()) * 13n) / 10n + 1n,
    quote = await kit.quote(parseEther('0.01'), clean, [offer], gasPrice)
  if (mode === 'broken') await raw('anvil_setCode', [BRIDGE, '0x60006000fd'])
  const s = Date.now(),
    proven = await kit.prove(quote, offer)
  check(
    'the proof is made here',
    proven.to.length === 42,
    `${Date.now() - s} ms, fee ${formatEther(quote.fee)}`,
  )
  check(
    'the proof names neither our wallet nor our private address',
    !proven.data.toLowerCase().includes(me.slice(2).toLowerCase()) && !proven.data.includes(kit.address),
  )
  const out = await send(carrier, proven, LEAST_GAS, proven.lowestGasPrice)
  check('a stranger can send it', out.status === 'success', `gas ${out.gasUsed}`)
  const sent =
    out.logs.filter(
      (l) =>
        l.address.toLowerCase() === BRIDGE.toLowerCase() &&
        (l.topics.join('') + l.data).toLowerCase().includes(clean.slice(2).toLowerCase()),
    ).length > 0
  check(
    mode === 'ok' ? 'the bridge to Ink got the new address' : 'the broken bridge got nothing',
    sent === (mode === 'ok'),
  )
  const seen = await findTakeOut(eth, {
    nullifiers: proven.nullifiers,
    to: clean,
    amount: quote.arrives,
    since: out.blockNumber,
  })
  check(
    'the events of the contract tell the same',
    seen?.state === (mode === 'ok' ? 'done' : 'returned') && seen.hash === out.transactionHash,
    seen?.state,
  )
  const stuckEth = await eth.getBalance({ address: kit.adapt }),
    stuckWeth = await eth.readContract({
      address: WETH,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [kit.adapt],
    })
  check(
    'nothing stays in the public contract',
    stuckEth === 0n && stuckWeth === 0n,
    `${stuckEth} ${stuckWeth}`,
  )
  const rest = (await kit.balance()).spendable,
    least = inside - quote.fee - (mode === 'ok' ? parseEther('0.01') : parseEther('0.0001'))
  check(
    mode === 'ok' ? 'the change is ours' : 'the money came back into the private balance',
    rest >= least && rest < inside,
    formatEther(rest),
  )
  const before = await eth.getBalance({ address: me }),
    backCall = await kit.takeBack(rest, me, gasPrice),
    why = await eth.call({ account: me, ...backCall }).then(
      () => '',
      (e) => String(e.message).slice(0, 300),
    ),
    back = await send(me, backCall, backCall.gas)
  check(
    'the rest can be taken back in public',
    back.status === 'success' &&
      (await eth.getBalance({ address: me })) > before &&
      (await kit.balance()).spendable === 0n,
    `gas ${back.gasUsed} ${why}`,
  )
} catch (error) {
  const chainOf = (e: any): string =>
    e ? `${String(e.message ?? e).slice(0, 300)} <- ${chainOf(e.cause)}` : ''
  check('no error', false, chainOf(error) + String((error as Error).stack).slice(0, 500))
} finally {
  await fork.stop()
}
console.log(bad ? `${bad} FAILED` : 'ALL OK')
process.exit(bad ? 1 : 0)
