import { createPublicClient, fallback, http, keccak256, slice, type PublicClient } from 'viem'
import { pickOffers, type Announced } from '../src/ghost/broadcaster.ts'
import { WETH, type Kit, type Offer, type Proven } from '../src/ghost/kit.ts'
import { tell } from '../src/ghost/reason.ts'
import type { GhostFile } from '../src/ghost/railgunFile.ts'
import { metaOf, type Keys } from '../src/shadow/oneTime.ts'
import { caller } from './beside.ts'

const NODE = 'https://ethereum-rpc.publicnode.com',
  CHAIN = { type: 0, id: 1 },
  VERSION = 'V2_PoseidonMerkle'
export const ethereum: PublicClient = createPublicClient({
  transport: fallback([http(NODE), http('https://rpc.mevblocker.io')]),
})
/** The history itself is large and stays in the worker. */
export type Ghost = { kit: Kit; file: Pick<GhostFile, 'tree' | 'from' | 'head' | 'crowd'> }

type Engine = ReturnType<typeof caller> & { at: number; file: Promise<Ghost['file']> }
/** The history grows, and a page can stay open for hours. */
const FRESH_MS = 10 * 60_000
let warm: Engine | undefined

/** Every balance gets a worker of its own. Ending the worker ends everything in it, the keys too. */
function startEngine(): Engine {
  const line = caller(new Worker(new URL('./ghost.worker.ts', import.meta.url), { type: 'module' })),
    file = line.ask<Ghost['file']>('start', [NODE])
  file.catch(line.end)
  return { ...line, file, at: Date.now() }
}

/** Loads the private part and reads the history, which needs no keys. It is 3 MB of code and 2 MB of history, so it waits for a connected wallet. While the user signs, most of the work is done. */
export function warmUp(): void {
  if (warm && Date.now() - warm.at < FRESH_MS) return
  warm?.end()
  warm = startEngine()
}

/** Opens the private balance of these keys. */
export async function openGhost(keys: Keys): Promise<Ghost> {
  warmUp()
  const { file, ask, end } = warm!
  warm = undefined
  try {
    const known = await file,
      { address, adapt } = await ask<Pick<Kit, 'address' | 'adapt'>>('open', [keys])
    const kit: Kit = {
      address,
      adapt,
      balance: (news) => ask('balance', [], news),
      putIn: (...given) => ask('putIn', given),
      quote: (...given) => ask('quote', given),
      prove: (...given) => ask('prove', given),
      takeBack: (...given) => ask('takeBack', given),
      lastDeposit: () => ask('lastDeposit'),
      close: async () => end(),
    }
    return { file: known, kit }
  } catch (error) {
    end()
    throw error
  }
}

const radio = () => import('@railgun-community/waku-broadcaster-client-web')
/** Broadcasters announce their price in an open message network. The first answers need some seconds. Empty if none came. */
export async function findOffers(
  adapt: Kit['adapt'],
  { waitMs = 75_000, enough = 4, soonMs = 20_000 } = {},
): Promise<Offer[]> {
  const { WakuBroadcasterClient: network } = await radio(),
    started = Date.now()
  if (!network.isStarted())
    void network
      .start(CHAIN as never, { trustedFeeSigner: '', peerDiscoveryTimeout: 60_000 }, () => {})
      .catch(() => {})
  for (; Date.now() - started < waitMs; await new Promise((r) => setTimeout(r, 1_000))) {
    let all: Announced[] = []
    try {
      all = (network.findBroadcastersForToken(CHAIN as never, WETH, true) ?? []) as unknown as Announced[]
    } catch {
      /* Not connected yet. */
    }
    const offers = pickOffers(all, adapt)
    if (offers.length && (offers.length >= enough || Date.now() - started > soonMs)) return offers
  }
  return []
}
export async function carry(p: Proven): Promise<string> {
  const { BroadcasterTransaction } = await radio()
  const message = await BroadcasterTransaction.create(
    VERSION as never,
    p.to,
    p.data,
    p.offer.railgunAddress,
    p.offer.feesID,
    CHAIN as never,
    p.nullifiers,
    p.lowestGasPrice,
    true,
    p.approvals as never,
  )
  // Only the chain decides what the page says, but the reason helps whoever has to find out why it stayed silent.
  return message.send().catch((error) => {
    tell('the broadcaster did not send it', error)
    throw error
  })
}

/** How many new addresses this browser gave to take-outs. The name is a hash, so it does not show whose they are. */
const nameOf = (keys: Keys) => `octopus.ghosts.${slice(keccak256(metaOf(keys)), 0, 8)}`
const thisVisit = new Map<string, number>()
export function ghostsGiven(keys: Keys): number {
  let stored = 0
  try {
    const n = Number(localStorage.getItem(nameOf(keys)) ?? 0)
    if (Number.isInteger(n) && n > 0) stored = n
  } catch {
    /* Then only this visit counts. */
  }
  return Math.max(stored, thisVisit.get(nameOf(keys)) ?? 0)
}
/** False if the browser did not keep it. Then nothing may be sent, because the same address could be given to two take-outs. */
export function rememberGhosts(keys: Keys, count: number): boolean {
  const name = nameOf(keys),
    most = Math.max(count, ghostsGiven(keys))
  thisVisit.set(name, most)
  try {
    localStorage.setItem(name, String(most))
    return localStorage.getItem(name) === String(most)
  } catch {
    return false
  }
}
