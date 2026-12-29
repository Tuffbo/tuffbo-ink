import { isAddressEqual, parseAbi, parseEther, type Address, type Hash, type PublicClient } from 'viem'
import { BRIDGE, type Offer, type Proven } from './kit.ts'
import { RAILGUN } from './places.ts'
import { tell } from './reason.ts'

/** What a broadcaster announces about itself. Everything here is its own claim. */
export type Announced = {
  railgunAddress: string
  tokenFee: {
    feePerUnitGas: string
    feesID: string
    relayAdapt?: string
    reliability: number
    availableWallets: number
  }
}

/** A price below one means less than the network fee itself. Such an offer is a mistake or bait, and it is mostly refused later. */
const FAIR = parseEther('1')
/** One operator runs many addresses that begin alike. If one of them is silent, the others often are too. */
const operatorOf = (offer: Offer) => offer.railgunAddress.slice(0, 12)
/** The cheapest reliable offers that can carry our kind of transaction, one from each operator. */
export function pickOffers(all: Announced[], adapt: Address, most = 4): Offer[] {
  const good = all.flatMap(({ railgunAddress, tokenFee: f }) => {
    if (
      f.relayAdapt?.toLowerCase() !== adapt.toLowerCase() ||
      !(f.reliability >= 0.9) ||
      !(f.availableWallets > 0) ||
      !/^(0x[0-9a-f]+|\d+)$/i.test(f.feePerUnitGas)
    )
      return []
    const feePerUnitGas = BigInt(f.feePerUnitGas)
    return feePerUnitGas >= FAIR ? [{ railgunAddress, feesID: f.feesID, feePerUnitGas }] : []
  })
  good.sort((a, b) => (a.feePerUnitGas < b.feePerUnitGas ? -1 : 1))
  return good
    .filter((offer, i) => good.findIndex((o) => operatorOf(o) === operatorOf(offer)) === i)
    .filter((offer) => offer.feePerUnitGas * 2n <= good[0]!.feePerUnitGas * 3n)
    .slice(0, most)
}

export type Sent =
  /** The bridge has the ETH for the new address. It arrives on Ink some minutes later. */
  | { state: 'done'; hash: Hash }
  /** The transaction ran, but the bridge step failed. The ETH is in the private balance again, without the fee. */
  | { state: 'returned'; hash: Hash }
  /** Nobody knows yet. The money did not leave the private balance so far. */
  | { state: 'unknown' }
  /** The chain could not be read, so nothing was sent. */
  | { state: 'failed' }

const events = parseAbi([
  'event Nullified(uint16 treeNumber, bytes32[] nullifier)',
  'event ETHDepositInitiated(address indexed from, address indexed to, uint256 amount, bytes extraData)',
])
/**
 * Looks for our take-out. It asks for everything that Railgun and the bridge wrote since then, like any other visitor would, and
 * compares on this device. A question about our own marks or our own transaction would tell the node which take-out is ours.
 */
export async function findTakeOut(
  eth: PublicClient,
  { nullifiers, to, amount, since }: { nullifiers: string[]; to: Address; amount: bigint; since: bigint },
): Promise<Sent | null> {
  const logs = await eth.getLogs({ address: [RAILGUN, BRIDGE], events, fromBlock: since, strict: true }),
    ours = new Set(nullifiers.map((n) => n.toLowerCase()))
  const spent = logs.find(
    (l) =>
      l.eventName === 'Nullified' &&
      isAddressEqual(l.address, RAILGUN) &&
      l.args.nullifier.some((n) => ours.has(n.toLowerCase())),
  )
  if (!spent) return null
  const bridged = logs.some(
    (l) =>
      l.eventName === 'ETHDepositInitiated' &&
      isAddressEqual(l.address, BRIDGE) &&
      l.transactionHash === spent.transactionHash &&
      isAddressEqual(l.args.to, to) &&
      l.args.amount === amount,
  )
  return { state: bridged ? 'done' : 'returned', hash: spent.transactionHash }
}

/**
 * Hands the take-out to one broadcaster after another until the chain shows it. A broadcaster can stay silent and still have sent
 * it, or name a wrong transaction, so its answer is ignored. Two of them can not both succeed: every proof spends the same part of
 * the balance, and a proof that does not is never handed over.
 */
export async function sendInTurn(
  eth: PublicClient,
  {
    proven,
    others = [],
    prove,
    to,
    amount,
    carry,
    turnMs = 35_000,
    waitMs = 90_000,
    stepMs = 4_000,
  }: {
    proven: Proven
    /** Who is asked after the first one, and how to make the proof for them. */
    others?: Offer[]
    prove?(offer: Offer): Promise<Proven>
    to: Address
    /** What the bridge must get. */ amount: bigint
    carry(proven: Proven): Promise<unknown>
    /** How long one broadcaster has before the next one is asked. */
    turnMs?: number
    /** How long to look after the last one was asked. */
    waitMs?: number
    stepMs?: number
  },
): Promise<Sent> {
  const since = await eth.getBlockNumber({ cacheTime: 0 }).catch(() => null),
    [mark] = proven.nullifiers
  if (since === null) return { state: 'failed' }
  const look = async (ms: number) => {
    for (const until = Date.now() + ms; Date.now() < until;) {
      await new Promise((r) => setTimeout(r, stepMs))
      const found = await findTakeOut(eth, { nullifiers: proven.nullifiers, to, amount, since }).catch(
        () => null,
      )
      if (found) return found
    }
    return null
  }
  void carry(proven).catch(() => {})
  for (const offer of mark && prove ? others : []) {
    const found = await look(turnMs)
    if (found) return found
    const again = await prove!(offer).catch((error) =>
      tell('the proof for another broadcaster was not made', error),
    )
    if (!again) continue
    if (!again.nullifiers.includes(mark!)) break
    void carry(again).catch(() => {})
  }
  return (await look(waitMs)) ?? { state: 'unknown' }
}
