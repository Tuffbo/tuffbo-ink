// Searches one-time addresses on real Ink. Reads only, with new random keys.
import { encodeFunctionData, parseAbi, type Address } from 'viem'
import { generatePrivateKey } from 'viem/accounts'
import tokenFile from '../data/ink-tokens.json' with { type: 'json' }
import { inkClient } from '../src/ink.ts'
import { findOneTime, nextIndex } from '../src/shadow/find.ts'
import { keysFrom } from '../src/shadow/oneTime.ts'
import { askMany, numberIn } from '../src/wallet/calls.ts'

const client = inkClient(),
  keys = keysFrom(`${generatePrivateKey()}${generatePrivateKey().slice(2)}1b`)
for (const tokens of [[], tokenFile.tokens.slice(0, 20).map((t) => t.address as Address)]) {
  const start = Date.now(),
    { used, unread } = await findOneTime(client, keys, tokens)
  console.log(
    `${tokens.length} tokens: ${used.length} used, ${unread} answers missing, next number ${nextIndex(used, 0)}, ${Date.now() - start} ms`,
  )
}
const [fee] = await askMany(client, [
  {
    to: '0x420000000000000000000000000000000000000F',
    data: encodeFunctionData({
      abi: parseAbi(['function getL1FeeUpperBound(uint256) view returns (uint256)']),
      functionName: 'getL1FeeUpperBound',
      args: [150n],
    }),
  },
])
const { maxFeePerGas } = await client.estimateFeesPerGas()
console.log(
  `moving ETH out costs about ${Number((numberIn(fee) ?? -1n) + 21_000n * maxFeePerGas) / 1e18} ETH, of which Ethereum storage ${Number(numberIn(fee) ?? -1n) / 1e18}`,
)
