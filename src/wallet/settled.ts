import type { Hex, PublicClient, TransactionReceipt } from 'viem'

const LONGEST_LAG = 10_000

/**
 * Waits for a transaction, and then until the node also shows its effects. Nodes on Ink confirm a
 * transaction about a second before balances and rights follow. Returns null if no receipt came in time.
 * If the user cancelled or replaced it in the wallet, what we asked for did not happen, so it counts as reverted.
 */
export async function settled(
  client: PublicClient,
  hash: Hex,
  waitMs = 60_000,
): Promise<TransactionReceipt | null> {
  let gone = false
  const receipt = await client
    .waitForTransactionReceipt({
      hash,
      timeout: waitMs,
      onReplaced: ({ reason }) => {
        gone = reason !== 'repriced'
      },
    })
    .catch(() => null)
  if (!receipt) return null
  // The transaction is final for us now, so a node that stays behind must not hide that.
  const end = Date.now() + Math.min(waitMs, LONGEST_LAG)
  while (Date.now() < end) {
    const head = await client.getBlockNumber({ cacheTime: 0 }).catch(() => 0n)
    if (head >= receipt.blockNumber) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return gone ? { ...receipt, status: 'reverted' } : receipt
}
