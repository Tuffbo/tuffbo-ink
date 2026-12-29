import type { Hex } from 'viem'
import type { CrowdRow, Events } from '../ghost/railgunFile.ts'

const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'
/** The two sources write the same number with and without 0x and leading zeros. */
export const plainHash = (hash: string): string => hash.toLowerCase().replace(/^0x/, '').padStart(64, '0')
/** The node client puts questions of the same moment into one request. */
const AT_ONCE = 100
async function manyAtOnce<T, R>(list: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, list.length) }, async (_, k) => {
      for (let i = k; i < list.length; i += AT_ONCE) results[i] = await work(list[i]!)
    }),
  )
  return results
}
type Shield = { commitmentType?: string; preImage?: { token: { tokenAddress: string }; value: string } }

/**
 * Who put ETH into Railgun, and how much. The deposits name no sender, so it is read from the transaction. Two kinds do not count,
 * because an observer can rule them out: deposits that the approval server blocked, and wallets that sent a take-out themselves.
 */
export async function crowdOf(
  events: Events,
  senderOf: (hash: Hex) => Promise<string>,
  blocked: ReadonlySet<string>,
): Promise<CrowdRow[]> {
  const found = events.commitmentEvents.flatMap((e) =>
    (e.commitments as (Shield & { hash: string })[]).flatMap((c) =>
      c.commitmentType === 'ShieldCommitment' &&
      c.preImage?.token.tokenAddress.toLowerCase() === WETH &&
      !blocked.has(plainHash(c.hash))
        ? [
            {
              hash: `0x${e.txid.replace(/^0x/, '')}` as Hex,
              value: BigInt(`0x${c.preImage.value.replace(/^0x/, '')}`),
              block: e.blockNumber,
            },
          ]
        : [],
    ),
  )
  const outs = [...new Set(events.unshieldEvents.map((e) => `0x${e.txid.replace(/^0x/, '')}` as Hex))]
  const who = await manyAtOnce(
      found.map((f) => f.hash),
      senderOf,
    ),
    left = await manyAtOnce(outs, senderOf),
    visible = new Set(left)
  return found.flatMap((f, i): CrowdRow[] =>
    visible.has(who[i]!) ? [] : [[who[i]!, String(f.value), f.block]],
  )
}
