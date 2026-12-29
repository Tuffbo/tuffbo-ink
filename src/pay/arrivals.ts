import { parseAbiItem, type Address, type Hex, type PublicClient } from 'viem'
import type { Dollar } from './dollars.ts'

const moved = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
/** The nodes answer about 900 blocks at once. Ink makes one block each second, so this is a day. */
const STEP = 900n,
  MOST = 86_400n,
  AT_ONCE = 6

export type Arrival = { from: Address; amount: bigint; hash: Hex; block: bigint }

/** Dollars that reached this address since a block, the newest first. `complete` is false if a part could not be read or is older than a day. */
export async function arrivals(
  client: PublicClient,
  dollar: Dollar,
  to: Address,
  since: bigint,
): Promise<{ list: Arrival[]; complete: boolean }> {
  const now = await client.getBlockNumber({ cacheTime: 0 }),
    oldest = now - MOST + 1n,
    start = since > oldest ? since : oldest
  const starts: bigint[] = []
  for (let block = start; block <= now; block += STEP) starts.push(block)
  let complete = start === since
  const list: Arrival[] = []
  for (let i = 0; i < starts.length; i += AT_ONCE) {
    await Promise.all(
      starts.slice(i, i + AT_ONCE).map(async (fromBlock) => {
        const last = fromBlock + STEP - 1n
        try {
          for (const { args, transactionHash, blockNumber } of await client.getLogs({
            address: dollar.address,
            event: moved,
            args: { to },
            fromBlock,
            toBlock: last < now ? last : now,
            strict: true,
          }))
            list.push({ from: args.from, amount: args.value, hash: transactionHash, block: blockNumber })
        } catch {
          complete = false
        }
      }),
    )
  }
  return { list: list.sort((a, b) => Number(b.block - a.block)), complete }
}
