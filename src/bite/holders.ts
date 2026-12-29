import { erc20Abi, getAbiItem, isAddressEqual, zeroAddress, type Address, type PublicClient } from 'viem'
import type { Pool } from './trade.ts'

/** Public nodes refuse longer searches. One block takes one second. */
const BLOCKS = 900n
/** Two hours, because a trap is often quiet after its first rush. */
const PARTS = 8
const MOST = 8

/** Wallets that moved the token lately, the newest first. */
export async function recentHolders(client: PublicClient, pool: Pool): Promise<Address[]> {
  const now = await client.getBlockNumber({ cacheTime: 0 })
  const parts = await Promise.all(
    Array.from({ length: PARTS }, async (_, i) => {
      const toBlock = now - BigInt(i) * BLOCKS
      if (toBlock < 0n) return []
      const fromBlock = toBlock >= BLOCKS ? toBlock - BLOCKS + 1n : 0n
      return (
        await client
          .getLogs({
            address: pool.token,
            event: getAbiItem({ abi: erc20Abi, name: 'Transfer' }),
            fromBlock,
            toBlock,
          })
          .catch(() => [])
      ).reverse()
    }),
  )
  const notPeople = [
    zeroAddress,
    pool.token,
    ...(pool.kind === 'v4' ? [pool.manager, pool.key.hooks] : [pool.address]),
  ]
  const wallets = parts
    .flat()
    .flatMap(({ args }) => [args.to, args.from])
    .filter((a): a is Address => a !== undefined && !notPeople.some((x) => isAddressEqual(x, a)))
  return [...new Set(wallets)].slice(0, MOST)
}
