import type { PublicClient } from 'viem'
import { settled } from '../src/wallet/settled.ts'

/** Wallets on Ethereum let people replace a waiting transaction. */
const node = (reason?: 'repriced' | 'cancelled' | 'replaced') =>
  ({
    waitForTransactionReceipt: async ({ onReplaced }: { onReplaced?: (r: unknown) => void }) => {
      if (reason) onReplaced?.({ reason })
      return { status: 'success', blockNumber: 5n, transactionHash: '0x02' }
    },
    getBlockNumber: async () => 5n,
  }) as unknown as PublicClient
test.each([
  [undefined, 'success'],
  ['repriced', 'success'],
  ['cancelled', 'reverted'],
  ['replaced', 'reverted'],
] as const)('a transaction that was %s counts as %s', async (reason, status) => {
  expect((await settled(node(reason), '0x01', 50))?.status).toBe(status)
})
test('after a higher fee, the number of the new transaction is given', async () => {
  expect((await settled(node('repriced'), '0x01', 50))?.transactionHash).toBe('0x02')
})
