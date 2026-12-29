import { createPublicClient, custom, http, type PublicClient } from 'viem'
import { codeOf } from './wallet/provider.ts'

export const INK_NODES = ['https://rpc-gel.inkonchain.com', 'https://rpc-qnd.inkonchain.com']

/** These answers are about the question, so another node would say the same: reverted, no such method, bad question. */
const FINAL = new Set([3, -32601, -32602])
const ATTEMPTS = 6

type Options = { atOnce?: number; pauseMs?: number; timeoutMs?: number }

/**
 * Reads Ink through free public nodes. They refuse work when they are busy, and one can be some
 * blocks behind the other. So questions wait their turn, and a failed one goes to the next node.
 */
export function inkClient(
  urls: string[] = INK_NODES,
  { atOnce = 6, pauseMs = 250, timeoutMs = 15_000 }: Options = {},
): PublicClient {
  const nodes = urls.map((url) => http(url, { retryCount: 0, timeout: timeoutMs })({}))
  const waiting: (() => void)[] = []
  let running = 0
  let preferred = 0

  async function ask(args: { method: string; params?: unknown }): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const chosen = preferred
      try {
        return await nodes[chosen]!.request(args as never)
      } catch (error) {
        if (FINAL.has(codeOf(error)!) || attempt + 1 >= ATTEMPTS) throw error
        // Another question may have moved on already.
        if (preferred === chosen) preferred = (chosen + 1) % nodes.length
        // The other node is asked at once. After that, both get time to recover.
        if (attempt >= nodes.length - 1)
          await new Promise((resolve) => setTimeout(resolve, pauseMs * 2 ** (attempt - nodes.length + 1)))
      }
    }
  }

  return createPublicClient({
    transport: custom(
      {
        async request(args: { method: string; params?: unknown }) {
          if (running >= atOnce) await new Promise<void>((resolve) => waiting.push(resolve))
          else running++
          try {
            return await ask(args)
          } finally {
            // The place goes straight to the next question, so the count stays the same.
            const next = waiting.shift()
            if (next) next()
            else running--
          }
        },
      },
      { retryCount: 0 },
    ),
  })
}
