import { EventEmitter } from 'node:events'
import { crowdOf } from '../src/server/railgunCrowd.ts'
import { keepRailgun } from '../src/server/railgunKeeper.ts'

const shield = (n: number, tokenAddress: string, commitmentType = 'ShieldCommitment') => ({
  txid: String(n).repeat(64),
  treeNumber: 5,
  startPosition: n,
  blockNumber: 100 + n,
  commitments: [
    { hash: '1', commitmentType, preImage: { token: { tokenAddress }, value: '0000000000000010' } },
  ],
})
test('only deposits of ETH make the crowd, without blocked ones and without wallets that took money out themselves', async () => {
  const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    events = {
      commitmentEvents: [
        shield(1, WETH),
        shield(2, '0x01'),
        shield(3, WETH, 'TransactCommitmentV2'),
        shield(4, WETH),
        { ...shield(5, WETH), commitments: [{ ...shield(5, WETH).commitments[0]!, hash: '0x0b' }] },
        shield(6, WETH),
      ],
      nullifierEvents: [],
      unshieldEvents: [{ txid: '7'.repeat(64), blockNumber: 109 }],
    }
  expect(
    await crowdOf(
      events,
      async (hash) => (hash[2] === '7' ? '0xfrom6' : `0xfrom${hash[2]}`),
      new Set(['b'.padStart(64, '0')]),
    ),
  ).toEqual([
    ['0xfrom1', '16', 101],
    ['0xfrom4', '16', 104],
  ])
})
test('the thread is started again after it ended, and the last good file stays', async () => {
  const made: any[] = [],
    kept = keepRailgun(() => {
      const w = Object.assign(new EventEmitter(), { unref: () => {}, terminate: async () => 0 })
      made.push(w)
      return w as never
    }, 5)
  expect(kept.file('day')).toBeNull()
  made[0].emit('message', { name: 'day', text: 'A' })
  made[0].emit('message', { problem: 'x' })
  made[0].emit('error', new Error('x'))
  made[0].emit('exit', 1)
  await vi.waitFor(() => expect(made).toHaveLength(2))
  expect(kept.file('day')).toBe('A')
  expect(kept.file('week')).toBeNull()
  await kept.stop()
  made[1].emit('exit', 1)
  await new Promise((r) => setTimeout(r, 20))
  expect(made).toHaveLength(2)
})
