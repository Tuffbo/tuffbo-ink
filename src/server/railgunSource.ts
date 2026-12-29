import { plainHash } from './railgunCrowd.ts'
import { RAILGUN } from '../ghost/places.ts'
import engine from '@railgun-community/engine'
import {
  createPublicClient,
  decodeEventLog,
  http,
  parseAbi,
  type Abi,
  type Hex,
  type PublicClient,
  type RpcLog,
} from 'viem'
import { FULL } from '../ghost/edge.ts'
import type { Entry, Events } from '../ghost/railgunFile.ts'
import type { Source } from './railgunHistory.ts'
import type { Listed, ListSource } from './railgunList.ts'

export { RAILGUN }
/** The public list of the Railgun community. Only hashes and places are taken from it, and they are compared with the contract. */
const LIST_SERVICE = 'https://rail-squid.squids.live/squid-railgun-ethereum-v2/graphql'
/** Confirms which private transactions are in the list, and approves deposits. */
const APPROVAL_SERVICE = 'https://ppoi.fdi.network'
const PAGE = 10_000,
  PART = 8_000
/** One of the two nodes that keep blocks of last week refuses longer ranges. */
const RANGE = 1_500
/** The first two have blocks of last week. The others help with new ones. */
const NODES = [
  'https://rpc.mevblocker.io/fast',
  'https://gateway.tenderly.co/public/mainnet',
  'https://rpc.flashbots.net',
  'https://ethereum-rpc.publicnode.com',
]
const rootAbi = parseAbi(['function rootHistory(uint256 tree, bytes32 root) view returns (bool)'])
const contractAbi = engine.ABIRailgunSmartWallet as Abi

async function ask<T>(query: string, fetchFn: typeof fetch): Promise<T[]> {
  const res = await fetchFn(LIST_SERVICE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(40_000),
  })
  const list = res.ok
    ? Object.values(((await res.json()) as { data?: Record<string, T | T[]> }).data ?? {})[0]
    : undefined
  if (list === undefined || list === null) throw new Error('the public list did not answer')
  return Array.isArray(list) ? list : [list]
}

type Row = { treeNumber: number; treePosition: number; blockNumber: string; hash: string }
const entryOf = (r: Row): Entry => ({
  tree: r.treeNumber,
  place: r.treePosition,
  block: Number(r.blockNumber),
  hash: BigInt(r.hash),
})
const FIELDS = '{treeNumber treePosition blockNumber hash}'

/** Turns the contract's own events into the form of the kit, with the kit's own functions. */
function eventsFrom(logs: RpcLog[]): Events {
  const events: Events = { commitmentEvents: [], nullifierEvents: [], unshieldEvents: [] },
    { V2Events } = engine
  for (const log of logs) {
    const { eventName, args } = decodeEventLog({ abi: contractAbi, data: log.data, topics: log.topics }) as {
      eventName: string
      args: any
    }
    const block = Number(log.blockNumber),
      hash = log.transactionHash!,
      stamp = (log as { blockTimestamp?: Hex }).blockTimestamp,
      time = stamp ? Number(stamp) : undefined
    if (eventName === 'Shield')
      events.commitmentEvents.push(V2Events.formatShieldEvent(args, hash, block, args.fees, time) as never)
    else if (eventName === 'Transact')
      events.commitmentEvents.push(V2Events.formatTransactEvent(args, hash, block, time) as never)
    else if (eventName === 'Unshield')
      events.unshieldEvents.push(
        V2Events.formatUnshieldEvent(args, hash, block, Number(log.logIndex), time) as never,
      )
    else if (eventName === 'Nullified')
      events.nullifierEvents.push(
        ...(args.nullifier as Hex[]).map((nullifier) => ({
          txid: hash.slice(2),
          nullifier: nullifier.slice(2),
          treeNumber: Number(args.treeNumber),
          blockNumber: block,
        })),
      )
  }
  return events
}

async function first<T>(nodes: PublicClient[], work: (node: PublicClient) => Promise<T>): Promise<T> {
  let problem: unknown
  // Twice around, because a public node that is busy answers a moment later.
  for (const node of [...nodes, ...nodes])
    try {
      return await work(node)
    } catch (error) {
      problem = error
    }
  throw problem
}

/** What two different nodes agree on. One node alone could hide or make up events, or name another sender. */
export async function agreed<T>(
  nodes: PublicClient[],
  work: (node: PublicClient) => Promise<T>,
  same: (answer: T) => string,
  pauseMs = 2_000,
): Promise<T> {
  const seen = new Map<string, PublicClient>()
  // Free nodes refuse for some seconds when they are asked too much, so each round waits longer than the one before.
  for (let round = 0; round < 6; round++) {
    if (round) await new Promise((r) => setTimeout(r, round * pauseMs))
    for (const node of nodes) {
      const answer = await work(node).catch(() => null)
      if (answer === null) continue
      const key = same(answer),
        before = seen.get(key)
      if (before && before !== node) return answer
      seen.set(key, node)
    }
  }
  throw new Error('no two nodes gave the same answer')
}

const openNodes = (urls = NODES): PublicClient[] =>
  urls.map((url) => createPublicClient({ transport: http(url, { retryCount: 0, timeout: 12_000 }) }))

export function openSource(nodes = openNodes(), fetchFn: typeof fetch = fetch): Source {
  // Pages by place are answered much faster than sorted ones. The order is made later.
  const tree = async (number: number, last: number): Promise<Entry[]> => {
    const all: Entry[] = []
    for (let from = 0; from <= last; from += PART)
      all.push(
        ...(
          await ask<Row>(
            `{commitments(limit:${PART},where:{treeNumber_eq:${number},treePosition_gte:${from},treePosition_lt:${from + PART}})${FIELDS}}`,
            fetchFn,
          )
        ).map(entryOf),
      )
    return all
  }
  return {
    head: async () => {
      const [chain, [status]] = await Promise.all([
        first(nodes, (n) => n.getBlockNumber({ cacheTime: 0 })),
        ask<{ height: number }>('{squidStatus{height}}', fetchFn),
      ])
      return { chain: Number(chain), indexed: status!.height }
    },
    newest: async (since) => {
      const [last] = await ask<Row>(
        `{commitments(orderBy:[treeNumber_DESC,treePosition_DESC],limit:1)${FIELDS}}`,
        fetchFn,
      )
      if (!last) throw new Error('the public list is empty')
      const newest = await tree(last.treeNumber, last.treePosition),
        reaches = newest.some((e) => e.block < since)
      return reaches || !last.treeNumber
        ? newest
        : [...(await tree(last.treeNumber - 1, FULL - 1)), ...newest]
    },
    entries: async (from) => {
      const rows = await ask<Row>(
        `{commitments(limit:${PAGE},where:{blockNumber_gte:"${from}"})${FIELDS}}`,
        fetchFn,
      )
      if (rows.length === PAGE) throw new Error('more new entries than one answer can hold')
      return rows.map(entryOf)
    },
    events: async (from, to) => {
      const starts = Array.from({ length: Math.ceil((to - from + 1) / RANGE) }, (_, i) => from + i * RANGE),
        parts: RpcLog[][] = []
      // A few at a time, each beginning with another node, so that the public nodes do not refuse us. Some have no old blocks.
      await Promise.all(
        [0, 1].map(async (k) => {
          for (let i = k; i < starts.length; i += 2)
            parts[i] = await agreed(
              k % 2 && nodes.length > 1 ? [nodes[1]!, nodes[0]!, ...nodes.slice(2)] : nodes,
              (n) =>
                n.request({
                  method: 'eth_getLogs',
                  params: [
                    {
                      address: RAILGUN,
                      fromBlock: `0x${starts[i]!.toString(16)}`,
                      toBlock: `0x${Math.min(starts[i]! + RANGE - 1, to).toString(16)}`,
                    },
                  ],
                }),
              (logs) =>
                logs
                  .map((l) => `${l.transactionHash}/${Number(l.logIndex)}/${l.topics.join()}/${l.data}`)
                  .join('\n'),
            )
        }),
      )
      return eventsFrom(parts.flat())
    },
    knows: (tree, root) =>
      first(nodes, (n) =>
        n.readContract({
          address: RAILGUN,
          abi: rootAbi,
          functionName: 'rootHistory',
          args: [BigInt(tree), `0x${root.toString(16).padStart(64, '0')}`],
        }),
      ),
  }
}

/** Reads who sent a transaction, and remembers it. */
/** These answer 50 questions in one request. A week has about 2,000 transactions, and one by one they would take many minutes. */
const openSenderNodes = (): PublicClient[] =>
  [
    'https://ethereum-rpc.publicnode.com',
    'https://rpc.mevblocker.io/fast',
    'https://gateway.tenderly.co/public/mainnet',
  ].map((url) =>
    createPublicClient({
      transport: http(url, {
        retryCount: 0,
        timeout: 12_000,
        batch: { batchSize: url.includes('tenderly') ? 20 : 50, wait: 20 },
      }),
    }),
  )
export function openSenders(nodes = openSenderNodes()): (hash: Hex) => Promise<string> {
  const seen = new Map<Hex, string>()
  return async (hash) => {
    const known = seen.get(hash)
    if (known) return known
    const { from } = await agreed(
      nodes,
      (n) => n.getTransaction({ hash }),
      (t) => t.from.toLowerCase(),
    )
    if (seen.size > 20_000) seen.clear()
    seen.set(hash, from)
    return from
  }
}

const BLOCKED_PAGE = 500
/** Deposits that the approval server refuses. They can only go back to where they came from. Throws if it does not answer, so that they are never counted by mistake. */
export function openBlocked(
  listKey: string,
  fetchFn: typeof fetch = fetch,
): () => Promise<ReadonlySet<string>> {
  const known: string[] = []
  return async () => {
    for (;;) {
      const params = {
        chainType: '0',
        chainID: '1',
        txidVersion: 'V2_PoseidonMerkle',
        listKey,
        startIndex: known.length,
        endIndex: known.length + BLOCKED_PAGE,
      }
      const res = await fetchFn(APPROVAL_SERVICE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ppoi_blocked_shields', params }),
      })
      const { result } = (await res.json()) as { result?: { commitmentHash?: string }[] }
      if (
        !Array.isArray(result) ||
        result.some((r) => !/^(0x)?[0-9a-f]{1,64}$/i.test(r?.commitmentHash ?? ''))
      )
        throw new Error('the list of blocked deposits did not come')
      known.push(...result.map((r) => plainHash(r.commitmentHash!)))
      if (!result.length) return new Set(known)
    }
  }
}

export const openList = (fetchFn: typeof fetch = fetch): ListSource => ({
  after: async (id) => {
    const all: Listed[] = []
    for (let from = id; ;) {
      const rows = await ask<Listed>(
        `{transactions(orderBy:id_ASC,limit:${PAGE},where:{id_gt:"${from}"}){id nullifiers commitments boundParamsHash blockNumber utxoTreeIn utxoTreeOut utxoBatchStartPositionOut verificationHash}}`,
        fetchFn,
      )
      all.push(...rows)
      if (rows.length < PAGE) return all
      from = rows.at(-1)!.id
    }
  },
  validated: async () => {
    const res = await fetchFn(APPROVAL_SERVICE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'ppoi_validated_txid',
        params: { chainType: '0', chainID: '1', txidVersion: 'V2_PoseidonMerkle' },
      }),
    })
    const { result } = (await res.json()) as {
        result?: { validatedTxidIndex?: number; validatedTxidMerkleroot?: string }
      },
      root = result?.validatedTxidMerkleroot
    if (!Number.isInteger(result?.validatedTxidIndex) || !/^(0x)?[0-9a-f]{64}$/.test(root ?? ''))
      throw new Error('the approval server did not answer')
    return { index: result!.validatedTxidIndex!, root: BigInt(root!.startsWith('0x') ? root! : `0x${root}`) }
  },
})
