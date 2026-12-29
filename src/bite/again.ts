import { createPublicClient, custom, isAddress, numberToHex, type PublicClient } from 'viem'
import { bite } from './bite.ts'
import { logsClient } from './pools.ts'
import type { BiteReport } from './types.ts'

/** A client that lives at an old block: every question about the present is answered for that block. */
export function pinned(client: PublicClient, block: bigint): PublicClient {
  const then = numberToHex(block)
  const move = (value: unknown): unknown => {
    if (value === 'latest' || value === 'pending') return then
    if (Array.isArray(value)) return value.map(move)
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, move(v)]))
    return value
  }
  const ask = client.request as (args: { method: string; params?: unknown }) => Promise<unknown>
  return createPublicClient({
    transport: custom(
      {
        request: async ({ method, params }: { method: string; params?: unknown }) =>
          method === 'eth_blockNumber'
            ? then
            : ask({ method, ...(params !== undefined && { params: move(params) }) }),
      },
      { retryCount: 0 },
    ),
  })
}

export type Change = 'worse' | 'better' | 'same' | 'unclear' | 'not-born'
type Deps = NonNullable<Parameters<typeof bite>[2]>

/** Runs the same check at an old block and now. The list of pools always comes from the present. */
export async function tasteAgain(
  client: PublicClient,
  token: string,
  block: bigint,
  deps: Deps = {},
): Promise<{ then: BiteReport; now: BiteReport; changed: Change }> {
  const [then, now, code] = await Promise.all([
    bite(pinned(client, block), token, { ...deps, logs: pinned(deps.logs ?? logsClient(), block) }),
    bite(client, token, deps),
    isAddress(token)
      ? client.getCode({ address: token, blockNumber: block }).then(
          (c) => c ?? 'none',
          () => null,
        )
      : null,
  ])
  const changed =
    code === 'none'
      ? 'not-born'
      : then.verdict === 'cannot-check' || now.verdict === 'cannot-check'
        ? 'unclear'
        : then.verdict === now.verdict
          ? 'same'
          : now.verdict === 'danger'
            ? 'worse'
            : 'better'
  return { then, now, changed }
}
