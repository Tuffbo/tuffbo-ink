import { getAddress, isAddressEqual, numberToHex, type Address, type Hex, type PublicClient } from 'viem'

type Receipt = { from: Address; contractAddress?: Address | null; logs: { address: Address }[] }

async function lookUp(client: PublicClient, token: Address): Promise<Address | null> {
  const hasCode = async (blockNumber: bigint) =>
    (await client.getCode({ address: token, blockNumber })) !== undefined
  let first = await client.getBlockNumber({ cacheTime: 0 })
  if (!(await hasCode(first))) return null
  for (let low = 0n; low < first;) {
    const middle = (low + first) / 2n
    if (await hasCode(middle)) first = middle
    else low = middle + 1n
  }
  const request = client.request as (args: { method: string; params: [Hex] }) => Promise<unknown>
  const receipts = (await request({
    method: 'eth_getBlockReceipts',
    params: [numberToHex(first)],
  })) as Receipt[]
  const made =
    receipts.find((r) => r.contractAddress && isAddressEqual(r.contractAddress, token)) ??
    // A factory made it, so the receipt names no contract, but the token emitted its first mint.
    receipts.find((r) => r.logs.some((log) => isAddressEqual(log.address, token)))
  return made ? getAddress(made.from) : null
}

/**
 * Finds the account whose transaction deployed the token. Needs a node with archive state.
 * Null means that it is not known. The caller must not treat such a token as clean.
 */
export async function findCreator(client: PublicClient, token: Address): Promise<Address | null> {
  // Many requests in a row often meet a short refusal by the node.
  for (const pause of [500, 1500, null]) {
    try {
      return await lookUp(client, token)
    } catch {
      if (pause !== null) await new Promise((r) => setTimeout(r, pause))
    }
  }
  return null
}
