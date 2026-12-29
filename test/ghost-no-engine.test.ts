import { BroadcasterTransaction } from '@railgun-community/waku-broadcaster-client-web'

/** The engine runs in a worker, so the page writes to broadcasters without one. Nothing is sent here. */
test('a message to a broadcaster is written and sealed without an engine on the page', async () => {
  const theirs =
    '0zk1qyk9nn28x0u3rwn5pknglda68wrn7gw6anjw8gg94mcj6eq5u48tlrv7j6fe3z53lama02nutwtcqc979wnce0qwly4y7w4rls5cq040g7z8eagshxrw5ajy990'
  const message: any = await BroadcasterTransaction.create(
    'V2_PoseidonMerkle' as never,
    '0x4025ee6512DBbda97049Bcf5AA5D38C54aF6bE8a',
    '0x1234',
    theirs,
    'fees',
    { type: 0, id: 1 } as never,
    ['0x01'],
    1n,
    true,
    {} as never,
  )
  expect(message.messageData.method).toBe('transact')
  expect(message.messageData.params.encryptedData).toHaveLength(2)
  // It also looks for the finished transaction in the engine. Without one it must go on waiting for the broadcaster.
  expect(await message.findMatchingNullifierTxid()).toBeUndefined()
})
