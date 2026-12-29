import { hexToBigInt } from 'viem'
import type { Pool } from './trade.ts'

/** What can happen when someone takes their liquidity out of a pool. It says nothing about buying or selling. */
export type Exit = 'no-extra-code' | 'code-runs' | 'keeps-a-part'

const [BEFORE_REMOVAL, AFTER_REMOVAL, CHANGES_AMOUNTS] = [1n << 9n, 1n << 8n, 1n]

/** Uniswap v4 stores the rights of a hook in the lowest bits of its address, so they can not change later. */
export function readExit(pool: Pool): Exit {
  if (pool.kind !== 'v4') return 'no-extra-code'
  const rights = hexToBigInt(pool.key.hooks)
  if (rights & CHANGES_AMOUNTS) return 'keeps-a-part'
  return rights & (BEFORE_REMOVAL | AFTER_REMOVAL) ? 'code-runs' : 'no-extra-code'
}
