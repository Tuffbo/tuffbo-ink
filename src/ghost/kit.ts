import {
  concatHex,
  encodeFunctionData,
  keccak256,
  parseAbi,
  parseEther,
  stringToHex,
  type Address,
  type Hex,
} from 'viem'
import { entropyToMnemonic } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english'
import type { Keys } from '../shadow/oneTime.ts'
import { DEPTH } from './edge.ts'
import type { GhostFile } from './railgunFile.ts'
import { limitWaits, within } from './within.ts'

/** The Railgun packages. They are 2.8 MB, so the page loads them only when Ghost Trade opens, and tests load them in another way. */
export type Modules = { wallet: any; shared: any; engine: any; snarkjs: any; memdown: any }
/** Where the kit keeps the proof files, 9 MB, so that they are loaded only once. */
/** Some proof files are text and some are bytes. Each must come back in the form in which it was given. */
export type Files = {
  get(path: string): Promise<Uint8Array | string | null>
  set(path: string, data: Uint8Array | string): Promise<void>
  has(path: string): Promise<boolean>
}
/** `spendable` can leave now. `waiting` was put in and is held for about an hour. `change` came back from a take-out and waits for its approval. `checked` is false if the approvals could not be read, and then money can look held although it is free. */
export type Balance = { spendable: bigint; waiting: bigint; change: bigint; checked: boolean }
export type Offer = { railgunAddress: string; feesID: string; feePerUnitGas: bigint }
export type Call = { to: Address; data: Hex; value: bigint; gas?: bigint }
export type Quote = {
  fee: bigint
  arrives: bigint
  gasPrice: bigint
  /** Who may send it, in this order. */
  offers: Offer[]
  amount: bigint
  to: Address
}
export type Proven = Call & { nullifiers: string[]; approvals: unknown; lowestGasPrice: bigint; offer: Offer }

export const WETH: Address = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'
/** The official bridge from Ethereum to Ink. */
export const BRIDGE: Address = '0x88FF1e5b602916615391F55854588EFcBB7663f0'
/** Both runs, with a working and with a failing bridge, used 1.8 million with one deposit as the source. */
export const LEAST_GAS = 2_200_000n
/** A wallet would guess too little, because the contract asks for more gas than it uses. */
const BACK_GAS = 2_600_000n
/** Railgun keeps 0.25% of what goes in and of what comes out. */
export const afterRailgun = (amount: bigint): bigint => amount - (amount * 25n) / 10_000n
/** Nobody should pay more than this to the broadcaster by accident. */
export const MOST_FEE = parseEther('0.01')
const steps = parseAbi([
  'function withdraw(uint256)',
  'function depositETHTo(address,uint32,bytes) payable',
  'function multicall(bool,(address to,bytes data,uint256 value)[])',
])

/** NEVER change this text after launch: people could not find their money any more. */
export const phraseFrom = (keys: Keys): string =>
  entropyToMnemonic(
    hexBytes(keccak256(concatHex([keys.spend, stringToHex('guardian-octopus/railgun/v1')]))).slice(0, 16),
    wordlist,
  )
const hexBytes = (hex: Hex) => Uint8Array.from(hex.slice(2).match(/../g)!, (x) => parseInt(x, 16))

/**
 * The steps of a take-out. Taking the ETH out of WETH and sending it to Ink are one step, so they fail together. Otherwise the
 * ETH could stay in a public contract, where anybody can take it. If they fail, the WETH goes back into the private balance.
 */
function takeOutCalls(adapt: Address, amount: bigint, to: Address): Call[] {
  const value = afterRailgun(amount),
    inner = [
      {
        to: WETH,
        data: encodeFunctionData({ abi: steps, functionName: 'withdraw', args: [value] }),
        value: 0n,
      },
      {
        to: BRIDGE,
        data: encodeFunctionData({ abi: steps, functionName: 'depositETHTo', args: [to, 200_000, '0x'] }),
        value,
      },
    ]
  return [
    {
      to: adapt,
      data: encodeFunctionData({ abi: steps, functionName: 'multicall', args: [true, inner] }),
      value: 0n,
    },
  ]
}
/** The same in public: the ETH goes to the user's own wallet on Ethereum. */
function takeBackCalls(adapt: Address, amount: bigint, to: Address): Call[] {
  const value = afterRailgun(amount),
    inner = [
      {
        to: WETH,
        data: encodeFunctionData({ abi: steps, functionName: 'withdraw', args: [value] }),
        value: 0n,
      },
      { to, data: '0x' as const, value },
    ]
  return [
    {
      to: adapt,
      data: encodeFunctionData({ abi: steps, functionName: 'multicall', args: [true, inner] }),
      value: 0n,
    },
  ]
}

/** The first scan took 12 seconds on a slow phone. */
const SCAN_MS = 90_000,
  /** The approvals come from servers of others. They must not hold back a balance that is already known. */
  APPROVALS_MS = 25_000,
  /** The kit itself waits forever for these servers, and its whole scan with it. */
  ANSWER_MS = 12_000

type Setup = {
  file: GhostFile
  node: string
  files: Files
  /** Off only on a private copy of Ethereum, which the approval server does not know. */
  approvals?: boolean
  /** Says which entries can belong to this viewing key. Without it the kit tries them all by itself, on the page. */
  find?: Find
}
type Find = (viewingKey: Uint8Array, leaves: unknown[]) => Promise<boolean[]>
export type Started = Awaited<ReturnType<typeof startKit>>
export type Kit = Awaited<ReturnType<Started['open']>>

/** Starts and opens in one go. */
export const openKit = async (m: Modules, { keys, ...setup }: Setup & { keys: Keys }): Promise<Kit> =>
  (await startKit(m, setup)).open(keys)

/** Everything that needs no keys, which is most of the waiting. The page does it while the user still signs. There is only one engine, so the last one must be closed first. */
export async function startKit(m: Modules, { file, node, files, approvals = true, find }: Setup) {
  const { wallet: W, shared: S, engine: E } = m,
    V = S.TXIDVersion.V2_PoseidonMerkle,
    NET = S.NetworkName.Ethereum,
    chain = { type: 0, id: 1 },
    config = S.NETWORK_CONFIG[NET]
  const adapt = config.relayAdaptContract as Address
  let trouble: string | undefined,
    scan = '',
    listScan = approvals ? '' : 'Complete'
  W.setLoggers(
    () => {},
    (e: any) => {
      trouble = String(e?.message ?? e).slice(0, 200)
    },
  )
  if (!approvals) delete config.poi
  const store = new W.ArtifactStore(
    files.get,
    async (_: string, path: string, data: Uint8Array | string) => files.set(path, data),
    files.has,
  )
  await W.startRailgunEngine(
    'ghosttrade',
    m.memdown(),
    false,
    store,
    false,
    false,
    approvals ? ['https://ppoi.fdi.network'] : undefined,
  )
  if (!approvals) E.POI.init([], { isActive: () => false, isRequired: async () => false })
  else E.POI.nodeInterface = limitWaits(E.POI.nodeInterface, ANSWER_MS)
  W.getProver().setSnarkJSGroth16(m.snarkjs.groth16)
  sortOut(E.AbstractWallet, find)
  prepare(W.getEngine(), E.AbstractWallet, V, chain, file, approvals)

  W.setOnUTXOMerkletreeScanCallback((s: any) => {
    if (s.scanStatus !== 'Updated') scan = s.scanStatus
  })
  W.setOnTXIDMerkletreeScanCallback((s: any) => {
    if (s.scanStatus !== 'Updated') listScan = s.scanStatus
  })
  try {
    await W.loadProvider(
      { chainId: 1, providers: [{ provider: node, priority: 1, weight: 2, maxLogsPerBatch: 2 }] },
      NET,
      60_000,
    )
  } catch (error) {
    await W.stopRailgunEngine()
    throw error
  }
  askOnce(E.RailgunEngine, V, chain, file.roots)

  const until = async (done: () => boolean, ms: number) => {
    for (const end = Date.now() + ms; !done() && Date.now() < end;) await sleep(50)
  }
  let lastScan: Promise<unknown> = Promise.resolve()
  /** Reads what is new on the chain and sorts the money of these wallets. The kit ignores a second scan during the first, so they take turns. */
  const scanFor = (wallets: string[]): Promise<void> => {
    const next = lastScan.then(async () => {
      await until(() => !W.getEngine().getUTXOMerkletree(V, chain).isScanning, SCAN_MS)
      scan = ''
      // The kit's own call for this also follows the list of all private transactions, and that blocks the page for seconds.
      W.getEngine()
        .scanUTXOHistory(V, chain, wallets)
        .catch((e: unknown) => {
          trouble ??= String(e).slice(0, 200)
          scan ||= 'Incomplete'
        })
      // The kit reports the end after it has sorted the money.
      await until(() => !!scan, SCAN_MS)
      if (scan !== 'Complete')
        throw new Error(`the history could not be read${trouble ? `: ${trouble}` : ''}`)
    })
    lastScan = next.catch(() => {})
    return next
  }
  // If this one fails, the first reading of a balance tries again and reports it.
  void scanFor([]).catch(() => {})
  const close = async (): Promise<void> => {
    await W.stopRailgunEngine()
  }
  return { open, close }

  /** Opens the private balance of these keys on this device. */
  async function open(keys: Keys) {
    const dbKey = keccak256(concatHex([keys.view, stringToHex('guardian-octopus/railgun-store')])).slice(2),
      buckets = new Map<string, bigint>(),
      of = (name: string) => buckets.get(name) ?? 0n,
      { id, railgunAddress } = await W.createRailgunWallet(dbKey, phraseFrom(keys), { [NET]: file.from })
    let told = 0,
      found: ((total: bigint) => void) | undefined,
      soon: ReturnType<typeof setTimeout> | undefined,
      background: Promise<unknown> = Promise.resolve()
    /** All the money inside. The kit also reports what was spent. */
    const total = () =>
        [...buckets].reduce((sum, [name, amount]) => (name === 'Spent' ? sum : sum + amount), 0n),
      change = () => of('ProofSubmitted') + of('MissingInternalPOI') + of('MissingExternalPOI')
    W.setOnBalanceUpdateCallback((b: any) => {
      if (b.railgunWalletID !== id) return
      told++
      buckets.set(
        b.balanceBucket,
        b.erc20Amounts.find((x: any) => x.tokenAddress.toLowerCase() === WETH)?.amount ?? 0n,
      )
      // One change comes as one call for each part, so the sum is right only after the last one.
      clearTimeout(soon)
      soon = setTimeout(() => {
        if (total()) found?.(total())
      }, 50)
    })

    const sort = () => W.onBalancesUpdate(V, W.walletForID(id), chain)
    const ask = (question: () => Promise<unknown>) =>
      question().then(
        () => true,
        () => false,
      )
    /** The long way, for money that came back from a take-out. Its approval has to be made here first, and only this needs the list of all private transactions. */
    const approveChange = async (): Promise<boolean> => {
      await ask(() => W.getEngine().scanTXIDHistoryV2(chain))
      const made = await ask(() => W.generatePOIsForWallet(NET, id)),
        received = await ask(() => W.refreshReceivePOIsForWallet(V, NET, id)),
        spent = await ask(() => W.refreshSpentPOIsForWallet(V, NET, id))
      await sort()
      return made && received && spent && listScan !== 'Incomplete'
    }
    /** False if the approvals could not be read. */
    const settle = async (): Promise<boolean> => {
      if (!approvals || !total()) return true
      if (!(await ask(() => W.refreshReceivePOIsForWallet(V, NET, id)))) return false
      await sort()
      if (!change()) return true
      const work = background.then(approveChange).catch(() => false)
      background = work
      return work
    }
    /** Throws if the history can not be read, so that it never looks like an empty balance. `onFound` gets all the money inside as soon as it is known, before anybody was asked for an approval. */
    const read = async (onFound?: (total: bigint) => void): Promise<Balance> => {
      found = onFound
      const before = told
      await scanFor([id])
      if (told === before) throw new Error('the history could not be read: the balance was not reported')
      // After a late answer the work goes on, and its result shows up in the next reading.
      const checked = await Promise.race([settle().catch(() => false), sleep(APPROVALS_MS).then(() => false)])
      found = undefined
      return { spendable: of('Spendable'), waiting: of('ShieldPending'), change: change(), checked }
    }
    /** A proof and an approval must not be made at the same time. */
    const quiet = () => Promise.race([background, sleep(APPROVALS_MS)])
    const erc20 = (amount: bigint) => [{ tokenAddress: WETH, amount }],
      back = [{ tokenAddress: WETH, recipientAddress: railgunAddress }]
    const plain = ({ to, data, value }: any): Call => ({ to, data, value: BigInt(value ?? 0) })
    return {
      address: railgunAddress as string,
      adapt,
      balance: read,
      /** The transaction that puts ETH in. The user's own wallet sends it, so this step is public. */
      async putIn(amount: bigint): Promise<Call> {
        const secret = keccak256(concatHex([keys.view, stringToHex('guardian-octopus/shield')])),
          gas = { evmGasType: 2, gasEstimate: 2_000_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n }
        return plain(
          (await W.populateShieldBaseToken(V, NET, railgunAddress, secret, erc20(amount)[0], gas))
            .transaction,
        )
      },
      /** What the broadcaster gets and what arrives on Ink, before anything is proven or sent. */
      async quote(amount: bigint, to: Address, offers: Offer[], gasPrice: bigint): Promise<Quote> {
        // Everybody gets the fee of the dearest one, so that the price the user agreed to also holds for the next in turn.
        const feePerUnitGas = offers.reduce(
          (most, o) => (o.feePerUnitGas > most ? o.feePerUnitGas : most),
          0n,
        )
        const paid = W.calculateBroadcasterFeeERC20Amount(
          { tokenAddress: WETH, feePerUnitGas },
          { evmGasType: 1, gasEstimate: LEAST_GAS, gasPrice },
        )
        return { fee: paid.amount, arrives: afterRailgun(amount), gasPrice, offers, amount, to }
      },
      /** Makes the proof on this device. Nothing is sent. */
      async prove({ amount, to, gasPrice, fee }: Quote, offer: Offer): Promise<Proven> {
        await quiet()
        if (fee > MOST_FEE) throw new Error('the fee is above our limit')
        const details = { evmGasType: 1, gasEstimate: LEAST_GAS, gasPrice },
          lowest = S.calculateGasPrice(details),
          calls = takeOutCalls(adapt, amount, to)
        const paid = { tokenAddress: WETH, amount: fee, recipientAddress: offer.railgunAddress }
        await W.generateCrossContractCallsProof(
          V,
          NET,
          id,
          dbKey,
          erc20(amount),
          [],
          back,
          [],
          calls,
          paid,
          false,
          lowest,
          LEAST_GAS,
          () => {},
        )
        const tx = await W.populateProvedCrossContractCalls(
          V,
          NET,
          id,
          erc20(amount),
          [],
          back,
          [],
          calls,
          paid,
          false,
          lowest,
          details,
        )
        if (tx.transaction.to?.toLowerCase() !== adapt.toLowerCase())
          throw new Error('the kit built another transaction than we expect')
        return {
          ...plain(tx.transaction),
          nullifiers: tx.nullifiers ?? [],
          approvals: tx.preTransactionPOIsPerTxidLeafPerList,
          lowestGasPrice: lowest,
          offer,
        }
      },
      /** The transaction that brings ETH back in public. The user's own wallet sends it, so no broadcaster is needed. */
      async takeBack(amount: bigint, to: Address, gasPrice: bigint): Promise<Call> {
        await quiet()
        // The kit has its own way for this, but it builds a transaction of type 4, which browser wallets can not send. As an ordinary
        // transaction it would succeed and do nothing. So this uses the same contract as a take-out.
        const details = {
            evmGasType: 2,
            gasEstimate: LEAST_GAS,
            maxFeePerGas: gasPrice,
            maxPriorityFeePerGas: 1n,
          },
          calls = takeBackCalls(adapt, amount, to)
        await W.generateCrossContractCallsProof(
          V,
          NET,
          id,
          dbKey,
          erc20(amount),
          [],
          back,
          [],
          calls,
          undefined,
          true,
          undefined,
          LEAST_GAS,
          () => {},
        )
        const { transaction } = await W.populateProvedCrossContractCalls(
          V,
          NET,
          id,
          erc20(amount),
          [],
          back,
          [],
          calls,
          undefined,
          true,
          undefined,
          details,
        )
        if (transaction.to?.toLowerCase() !== adapt.toLowerCase())
          throw new Error('the kit built another transaction than we expect')
        return { ...plain(transaction), gas: BACK_GAS }
      },
      /** The block of our newest deposit in this history, or null. Money that came back from a failed take-out counts as a new deposit, because everybody can see it. */
      async lastDeposit(): Promise<number | null> {
        const all = (await W.walletForID(id).TXOs(V, chain)) as {
            blockNumber: number
            commitmentType: string
          }[],
          blocks = all
            .filter((t) => /^(Legacy)?(ShieldCommitment|GeneratedCommitment)$/.test(t.commitmentType))
            .map((t) => t.blockNumber)
        return blocks.length ? Math.max(...blocks) : null
      },
      close,
    }
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** So few are tried at once that the page can answer in between. */
const PART = 20
const scans = new WeakMap<object, (...given: any[]) => Promise<void>>()
/** The kit tries the key on every entry of a week in one go, and the page stands still meanwhile. Here it gets only what can be ours. It still checks each of those itself. */
export function sortOut(Wallet: any, find?: Find): void {
  const kind = Wallet.prototype,
    scan = scans.get(kind) ?? kind.scanLeaves
  scans.set(kind, scan)
  kind.scanLeaves = async function (v: unknown, leaves: unknown[], tree: number, chain: unknown, at: number) {
    if (find && leaves.filter(Boolean).length > PART) {
      const ours = await find(this.getViewingKeyPair().privateKey, leaves).catch(() => undefined)
      if (ours)
        return scan.call(
          this,
          v,
          leaves.map((leaf, i) => (ours[i] ? leaf : undefined)),
          tree,
          chain,
          at,
        )
    }
    for (let i = 0; i < leaves.length; i += PART) {
      await scan.call(this, v, leaves.slice(i, i + PART), tree, chain, at + i)
      await sleep(0)
    }
  }
}

/** The contract never forgets the root of a full tree, so one yes is enough. The kit asks again at every scan, one tree after the other. The newest tree still grows and is asked every time. */
function askOnce(Engine: any, V: unknown, chain: unknown, roots: GhostFile['roots']): void {
  const asked = new Map<string, Promise<boolean>>(),
    ask = Engine.validateMerkleroot.bind(Engine)
  Engine.validateMerkleroot = (v: unknown, c: unknown, tree: number, index: number, root: string) => {
    if (tree >= roots.length) return ask(v, c, tree, index, root)
    const name = `${tree}:${root}`,
      known = asked.get(name)
    if (known) return known
    const answer: Promise<boolean> = ask(v, c, tree, index, root)
    asked.set(name, answer)
    const forget = () => void asked.delete(name)
    answer.then((yes) => yes || forget(), forget)
    return answer
  }
  for (const [tree, [length, root]] of roots.entries())
    void Engine.validateMerkleroot(V, chain, tree, length - 1, root).catch(() => {})
}

/** Gives the kit our short history in place of eight megabytes. The kit compares the root with the contract and refuses a wrong one. */
function prepare(
  engine: any,
  Wallet: any,
  V: unknown,
  chain: unknown,
  file: GhostFile,
  approvals: boolean,
): void {
  const edgeInto = async (tree: any, number: number, edge: GhostFile['edge']) => {
    for (const [level, index, hash] of edge)
      await tree.db.put(tree.getNodeHashDBPath(number, level, index), hash)
  }
  const lengths = async (tree: any, trees: [number, number][]) => {
    await tree.storeMerkletreesMetadata({
      trees: Object.fromEntries(
        trees.map(([number, scannedHeight]) => [number, { scannedHeight, invalidMerklerootDetails: null }]),
      ),
    })
    for (const [number, length] of trees) tree.treeLengths[number] = length
  }
  // A wallet looks for its money from here on. By itself the kit would go through all earlier trees, which are empty in our history.
  Wallet.getCreationTreeAndPosition = async () => ({ tree: file.tree, position: file.length })
  let given = false
  engine.quickSyncEvents = async () => {
    if (given) return { commitmentEvents: [], unshieldEvents: [], nullifierEvents: [] }
    given = true
    const tree = engine.getUTXOMerkletree(V, chain)
    for (const [i, [, root]] of file.roots.entries())
      await tree.db.put(tree.getNodeHashDBPath(i, DEPTH, 0), root)
    await edgeInto(tree, file.tree, file.edge)
    // The kit counts entries by their place in the answer. Our short history has holes, so each hole must stay in the answer.
    tree.getCommitmentRange = (t: number, from: number, to: number) =>
      Promise.all(
        Array.from({ length: Math.max(0, to - from + 1) }, (_, i) =>
          t > file.tree || (t === file.tree && from + i >= file.length)
            ? tree.getCommitmentSafe(t, from + i)
            : undefined,
        ),
      )
    await lengths(tree, [
      ...file.roots.map(([length], i): [number, number] => [i, length]),
      [file.tree, file.length],
    ])
    return file.events
  }
  if (!approvals) {
    engine.quickSyncRailgunTransactionsV2 = async () => []
    return
  }
  const { list } = file,
    read = engine.quickSyncRailgunTransactionsV2,
    follow = engine.handleNewRailgunTransactionsV2.bind(engine)
  // Every entry is chained to the one before it. Our list starts in the middle, so the kit needs the hash of that one too.
  engine.handleNewRailgunTransactionsV2 = (
    v: unknown,
    c: unknown,
    rows: unknown,
    last: string | undefined,
    ...more: unknown[]
  ) => follow(v, c, rows, last ?? list.hash, ...more)
  let listGiven = false
  engine.quickSyncRailgunTransactionsV2 = async (c: unknown, after?: string) => {
    if (!listGiven) {
      listGiven = true
      const tree = engine.getTXIDMerkletree(V, chain)
      await edgeInto(tree, list.tree, list.edge)
      await lengths(tree, [
        ...Array.from({ length: list.tree }, (_, i): [number, number] => [i, 2 ** DEPTH]),
        [list.tree, list.length],
      ])
    }
    return within(ANSWER_MS, read(c, after ?? list.after))
  }
}
