import { createPublicClient, custom, numberToHex, type PublicClient } from 'viem'

/** Real nodes on Ink confirm a transaction up to a second before balances and rights follow. */
export function lateNode(client: PublicClient, lagMs: number): PublicClient {
  let old = 0n,
    until = 0
  const seen = new Set<string>()
  return createPublicClient({
    pollingInterval: 20,
    transport: custom(
      {
        async request({ method, params }: { method: string; params?: unknown[] }) {
          const late = Date.now() < until
          if (late && method === 'eth_blockNumber') return numberToHex(old)
          const asked =
            late && params
              ? params.map((x) => (x === 'latest' || x === 'pending' ? numberToHex(old) : x))
              : params
          const tagged =
            late && method === 'eth_call' && asked!.length === 1 ? [...asked!, numberToHex(old)] : asked
          const answer = (await client.request({ method, params: tagged } as never)) as {
            blockNumber: string
          } | null
          if (method === 'eth_getTransactionReceipt' && answer && !seen.has(String(params![0]))) {
            seen.add(String(params![0]))
            old = BigInt(answer.blockNumber) - 1n
            until = Date.now() + lagMs
          }
          // This question may have been on its way before the receipt came. A node that is behind still names its old block.
          if (method === 'eth_blockNumber' && Date.now() < until) return numberToHex(old)
          return answer
        },
      },
      { retryCount: 0 },
    ),
  })
}
